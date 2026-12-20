/**
 * Processed copies of a video: smooth slow motion (in-between frames) and motion blur, rendered once into a new
 * file that the clip then plays like any other. The copy covers the same stretch of time as the original part, so
 * the clip's timing, sound, keyframes and everything else stay as they were.
 */
import { applyGain, blockFlow, deflickerGains, eraseBox, eraseMotionAt, eraseOf, moveMask, type ClipErase, denoiseFrame, enhanceFrame, frameLuma, framePair, grayFromRgba, qualityOn, type ClipMotionBlur, type ClipQuality, type FlowField, type Gray, type SmoothMode } from '@clipora/core';
import { canExport, Cancelled, encodeMp4, seekExact } from '../export/encode';
import { getMedia, SAMPLE_RATE } from './library';
import { closeVideo, openVideo } from './derive';
import { FrameGrab } from './frames';
import { blurFrame, motionOnGpu, tweenFrames } from '../engine/flowGl';
import { eraseMaskAt, erasePicture, type EraseReuse } from '../engine/erase';

/** Long side of the grey pictures motion is measured on. */
const FLOW_SIDE = 480;

const RATES = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 90, 100, 119.88, 120];

/** The video's own frame rate, measured from the frames it shows while it plays. 30 if it can't be told. */
export async function measureFps(v: HTMLVideoElement): Promise<number> {
  type RVFC = (cb: (now: number, meta: { mediaTime: number }) => void) => number;
  const rvfc = (v as unknown as { requestVideoFrameCallback?: RVFC }).requestVideoFrameCallback?.bind(v);
  if (!rvfc) return 30;
  const times: number[] = [];
  await seekExact(v, 0);
  const done = new Promise<void>((resolve) => {
    const stop = setTimeout(resolve, 1500);
    const tick = (_: number, meta: { mediaTime: number }) => {
      times.push(meta.mediaTime);
      if (times.length >= 14) {
        clearTimeout(stop);
        resolve();
      } else rvfc(tick);
    };
    rvfc(tick);
  });
  v.muted = true;
  await v.play().catch(() => {});
  await done;
  v.pause();
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) {
    const g = times[i]! - times[i - 1]!;
    if (g > 1e-4) gaps.push(g);
  }
  if (gaps.length < 3) return 30;
  gaps.sort((a, b) => a - b);
  // Missed frames make longer gaps, never shorter ones, so the short end is the frame time.
  const g = gaps[Math.floor(gaps.length * 0.25)]!;
  const raw = 1 / g;
  let best = 30;
  for (const r of RATES) if (Math.abs(r - raw) < Math.abs(best - raw)) best = r;
  return Math.abs(best - raw) / raw < 0.08 ? best : Math.max(10, Math.min(120, Math.round(raw)));
}

/** Size to render at: the source's own size, at most 1920 on the long side, even numbers. */
function outSize(w: number, h: number): [number, number] {
  const k = Math.min(1, 1920 / Math.max(w, h));
  return [Math.max(2, Math.round((w * k) / 2) * 2), Math.max(2, Math.round((h * k) / 2) * 2)];
}

/** A slice of a sound, forwards. */
function sliceSound(buf: AudioBuffer, from: number, to: number): AudioBuffer {
  const a = Math.max(0, Math.floor(from * buf.sampleRate));
  const b = Math.min(buf.length, Math.ceil(to * buf.sampleRate));
  const n = Math.max(1, b - a);
  const out = new AudioBuffer({ length: n, numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate });
  for (let ch = 0; ch < buf.numberOfChannels; ch++) out.copyToChannel(buf.getChannelData(ch).subarray(a, a + n), ch);
  return out;
}

async function soundOf(mediaId: string): Promise<AudioBuffer | null> {
  for (let i = 0; i < 300; i++) {
    const m = getMedia(mediaId);
    if (!m || m.audioState === 'none' || m.audioState === 'failed') return null;
    if (m.audioState === 'ready') return m.audio ?? null;
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
}

interface Frame {
  pic: OffscreenCanvas;
  gray: Gray;
}

/** Reads source frames by number, keeping the last few, and measures motion between them. */
class SourceFrames {
  private frames = new Map<number, Frame>();
  private flows = new Map<string, FlowField>();
  readonly last: number;
  private gw: number;
  private gh: number;
  private grayCtx: OffscreenCanvasRenderingContext2D;

  constructor(
    private v: HTMLVideoElement,
    private grab: FrameGrab,
    readonly fps: number,
    readonly w: number,
    readonly h: number,
  ) {
    this.last = Math.max(0, Math.floor((v.duration - 1e-3) * fps));
    const k = FLOW_SIDE / Math.max(w, h);
    this.gw = Math.max(16, Math.round(w * k));
    this.gh = Math.max(16, Math.round(h * k));
    this.grayCtx = new OffscreenCanvas(this.gw, this.gh).getContext('2d', { willReadFrequently: true })!;
  }

  async frame(k: number): Promise<Frame> {
    k = Math.max(0, Math.min(this.last, k));
    const have = this.frames.get(k);
    if (have) return have;
    const src = await this.grab.at(Math.min((k + 0.5) / this.fps, Math.max(0, this.v.duration - 0.001)));
    const pic = new OffscreenCanvas(this.w, this.h);
    pic.getContext('2d')!.drawImage(src.el, 0, 0, this.w, this.h);
    this.grayCtx.drawImage(pic, 0, 0, this.gw, this.gh);
    const gray = grayFromRgba(this.grayCtx.getImageData(0, 0, this.gw, this.gh).data, this.gw, this.gh);
    const f = { pic, gray };
    this.frames.set(k, f);
    // Keep a handful: work moves forward, needing the frame before, this one and the next two.
    for (const key of this.frames.keys()) if (key < k - 2 || key > k + 3) this.frames.delete(key);
    return f;
  }

  async flow(a: number, b: number): Promise<FlowField> {
    a = Math.max(0, Math.min(this.last, a));
    b = Math.max(0, Math.min(this.last, b));
    const key = a + ':' + b;
    const have = this.flows.get(key);
    if (have) return have;
    const f = blockFlow((await this.frame(a)).gray, (await this.frame(b)).gray, { step: 8, radius: 3, levels: 3 });
    this.flows.set(key, f);
    if (this.flows.size > 8) this.flows.delete(this.flows.keys().next().value!);
    return f;
  }
}

export interface ProcessOptions {
  smooth?: SmoothMode;
  /** Frame rate of the copy when smoothing. */
  fps?: number;
  blur?: ClipMotionBlur;
  quality?: ClipQuality;
  /** AI remove: the marks whose contents are taken out of every frame. */
  erase?: ClipErase;
  onEraseLabel?: (label: string, progress: number) => void;
}

export interface ProcessResult {
  file: File;
  fps: number;
}

/**
 * Renders `from` to `to` seconds of a video into a new MP4 with the asked-for processing. The copy's time 0 is the
 * original's `from`.
 */
export async function processVideo(
  mediaId: string,
  from: number,
  to: number,
  o: ProcessOptions,
  name: string,
  onProgress?: (f: number) => void,
  isCancelled?: () => boolean,
): Promise<ProcessResult> {
  const m = getMedia(mediaId);
  if (!m) throw new Error('The video is not loaded');
  if (!canExport()) throw new Error('This browser cannot make video files. Use a recent Chrome or Edge.');
  if ((o.smooth === 'flow' || o.blur) && !motionOnGpu()) throw new Error('This needs WebGL2, which this browser has turned off');
  const sound = await soundOf(mediaId);
  const v = await openVideo(m.url);
  const closers: (() => void)[] = [];
  try {
    const srcFps = await measureFps(v);
    to = Math.min(to, v.duration);
    from = Math.max(0, Math.min(from, to - 1 / srcFps));
    const fps = o.smooth ? Math.max(srcFps, Math.min(120, o.fps ?? srcFps)) : srcFps;
    const len = Math.max(1 / fps, to - from);
    const [w, h] = outSize(v.videoWidth, v.videoHeight);
    const grab = await FrameGrab.open(m.blob, v);
    closers.push(() => grab.close());
    const rd = new SourceFrames(v, grab, srcFps, w, h);
    const audio = sound && sound.sampleRate === SAMPLE_RATE ? sliceSound(sound, from, to) : null;
    const blur = o.blur;
    const q = qualityOn(o.quality) ? o.quality : null;
    // Flicker removal: the brightness of every source frame in the part, measured small, then a gain for each.
    const kFrom = Math.max(0, Math.floor(from * srcFps) - 1);
    const kTo = Math.min(rd.last, Math.ceil(to * srcFps) + 1);
    let gains: Map<number, number> | null = null;
    if (q?.deflicker) {
      const small = new OffscreenCanvas(64, 36).getContext('2d', { willReadFrequently: true })!;
      const lumas: number[] = [];
      for (let k = kFrom; k <= kTo; k++) {
        if (isCancelled?.()) throw new Cancelled();
        small.drawImage((await grab.at(Math.min((k + 0.5) / srcFps, Math.max(0, v.duration - 0.001)))).el, 0, 0, 64, 36);
        lumas.push(frameLuma(small.getImageData(0, 0, 64, 36).data));
        if ((k - kFrom) % 10 === 0) onProgress?.(((k - kFrom) / Math.max(1, kTo - kFrom)) * 0.15);
      }
      const g = deflickerGains(lumas, srcFps);
      gains = new Map(g.map((x, i) => [kFrom + i, x]));
    }
    const pre = gains ? 0.15 : 0;
    // A source frame with the quality work done, made once and kept while nearby frames need it.
    const cleaned = new Map<number, OffscreenCanvas>();
    const pixels = async (k: number) => (await rd.frame(k)).pic.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
    // AI remove: the marks drawn once at the copy's size, then filled on every source frame.
    const erase = o.erase && eraseOf({ erase: o.erase }) ? o.erase : null;
    // A followed object: the drawn marks, grown a little more for the object's changing outline, moved to where the
    // object is in each frame.
    const following = !!erase?.follow && !!erase.path?.length;
    const eraseMask = erase ? eraseMaskAt(erase, w, h, following ? 0.035 : 0) : null;
    const eraseMid = erase ? eraseBox(erase) : null;
    const maskFor = (k: number): Uint8Array =>
      following && eraseMid ? moveMask(eraseMask!, w, h, { x: eraseMid.cx * w, y: eraseMid.cy * h }, eraseMotionAt(erase, k / srcFps)) : eraseMask!;
    const reuse: EraseReuse = { reused: 0 };
    const clean = async (k: number): Promise<OffscreenCanvas> => {
      const f = await rd.frame(k);
      if (!q && !erase) return f.pic;
      const have = cleaned.get(k);
      if (have) return have;
      let c: OffscreenCanvas = f.pic;
      if (q) {
        const cur = await pixels(k);
        const img = new ImageData(w, h);
        if (q.denoise > 0) denoiseFrame(await pixels(Math.max(0, k - 1)), cur, await pixels(Math.min(rd.last, k + 1)), w, h, q.denoise, img.data);
        else img.data.set(cur);
        if (gains) applyGain(img.data, gains.get(k) ?? 1);
        if (q.enhance) enhanceFrame(img.data, w, h);
        c = new OffscreenCanvas(w, h);
        c.getContext('2d')!.putImageData(img, 0, 0);
      }
      if (erase) {
        if (isCancelled?.()) throw new Cancelled();
        c = await erasePicture(c, w, h, erase, maskFor(k), o.onEraseLabel, reuse);
      }
      cleaned.set(k, c);
      for (const key of cleaned.keys()) if (key < k - 1) cleaned.delete(key);
      return c;
    };
    // Blur a source frame once, even when the copy shows it several times between in-between frames.
    const blurred = new Map<number, OffscreenCanvas>();
    const sharpOrBlurred = async (k: number): Promise<CanvasImageSource> => {
      const pic = await clean(k);
      if (!blur) return pic;
      const have = blurred.get(k);
      if (have) return have;
      const out = blurFrame(pic, await rd.flow(k, k + 1), await rd.flow(k, k - 1), (blur.amount / 100) * 4, blur.blend / 100, blur.direction, w, h);
      const c = new OffscreenCanvas(w, h);
      c.getContext('2d')!.drawImage(out ?? pic, 0, 0);
      blurred.set(k, c);
      for (const key of blurred.keys()) if (key < k - 1) blurred.delete(key);
      return c;
    };
    const r = await encodeMp4({
      width: w,
      height: h,
      fps,
      frameCount: Math.max(1, Math.round(len * fps)),
      audio,
      onProgress: onProgress && ((f) => onProgress(pre + f * (1 - pre))),
      isCancelled,
      draw: async (ctx, i) => {
        const { k, f } = framePair(from + i / fps, srcFps);
        const kk = Math.min(rd.last, k);
        if (!o.smooth || f < 0.02 || kk >= rd.last) {
          ctx.drawImage(await sharpOrBlurred(kk), 0, 0, w, h);
          return;
        }
        const a = await sharpOrBlurred(kk);
        const b = await sharpOrBlurred(kk + 1);
        const flow = o.smooth === 'flow' ? await rd.flow(kk, kk + 1) : null;
        const out = tweenFrames(a as TexImageSource, b as TexImageSource, flow, f, o.smooth, w, h);
        if (out) ctx.drawImage(out, 0, 0, w, h);
        else {
          // Without WebGL2: a plain fade between the two frames.
          ctx.globalAlpha = 1;
          ctx.drawImage(a, 0, 0, w, h);
          ctx.globalAlpha = f;
          ctx.drawImage(b, 0, 0, w, h);
          ctx.globalAlpha = 1;
        }
      },
    });
    return { file: new File([r.blob], name + '.mp4', { type: 'video/mp4' }), fps };
  } finally {
    closers.forEach((f) => f());
    closeVideo(v);
  }
}
