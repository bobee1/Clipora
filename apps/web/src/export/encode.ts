import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { projectDuration, sourceTime, visibleAt, type Clip, type Project } from '@clipora/core';
import { renderFrame, type FrameSource, type Picture } from '../engine/compositor';
import { scheduleAudio } from '../engine/audio';
import { getMedia, SAMPLE_RATE } from '../media/library';

export interface VideoChoice {
  config: VideoEncoderConfig;
  mux: 'avc' | 'vp9' | 'av1';
  label: string;
}
export interface AudioChoice {
  config: AudioEncoderConfig;
  mux: 'aac' | 'opus';
  label: string;
}

export function canExport(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

/** Picks the best codec this browser can encode at this size. H.264 first, for the widest playback support. */
export async function pickVideo(width: number, height: number, fps: number, bitrate?: number): Promise<VideoChoice | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  const br = bitrate ?? Math.round(Math.min(40e6, Math.max(2e6, width * height * fps * 0.12)));
  const big = width * height > 1920 * 1088;
  const options: [string, VideoChoice['mux'], string][] = [
    [big ? 'avc1.640033' : 'avc1.640028', 'avc', 'H.264'],
    [big ? 'avc1.4d0033' : 'avc1.4d0028', 'avc', 'H.264'],
    [big ? 'avc1.420033' : 'avc1.42e028', 'avc', 'H.264'],
    ['avc1.42e01f', 'avc', 'H.264'],
    ['vp09.00.41.08', 'vp9', 'VP9'],
    ['av01.0.08M.08', 'av1', 'AV1'],
  ];
  for (const [codec, mux, label] of options) {
    const config: VideoEncoderConfig = { codec, width, height, bitrate: br, framerate: fps, latencyMode: 'quality' };
    if (mux === 'avc') (config as VideoEncoderConfig & { avc?: { format: 'avc' } }).avc = { format: 'avc' };
    try {
      const s = await VideoEncoder.isConfigSupported(config);
      if (s.supported) return { config, mux, label };
    } catch {
      /* try the next */
    }
  }
  return null;
}

export async function pickAudio(): Promise<AudioChoice | null> {
  if (typeof AudioEncoder === 'undefined') return null;
  for (const [codec, mux, label] of [
    ['mp4a.40.2', 'aac', 'AAC'],
    ['opus', 'opus', 'Opus'],
  ] as const) {
    const config: AudioEncoderConfig = { codec, sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: 192000 };
    try {
      const s = await AudioEncoder.isConfigSupported(config);
      if (s.supported) return { config, mux, label };
    } catch {
      /* try the next */
    }
  }
  return null;
}

export class Cancelled extends Error {
  constructor() {
    super('cancelled');
  }
}

export interface EncodeJob {
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  /** Draws frame i into the context. */
  draw: (ctx: OffscreenCanvasRenderingContext2D, i: number, t: number) => Promise<void> | void;
  audio?: AudioBuffer | null;
  bitrate?: number;
  onProgress?: (fraction: number) => void;
  isCancelled?: () => boolean;
}

export interface EncodeResult {
  blob: Blob;
  video: string;
  audio: string | null;
  /** True if the timeline had sound but this browser could not encode it. */
  silent: boolean;
}

/** Renders frames one by one and encodes them to an MP4 file with WebCodecs. */
export async function encodeMp4(job: EncodeJob): Promise<EncodeResult> {
  const { width, height, fps, frameCount } = job;
  const vc = await pickVideo(width, height, fps, job.bitrate);
  if (!vc) throw new Error('This browser cannot encode video. Use a recent Chrome or Edge.');
  const ac = job.audio ? await pickAudio() : null;
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: vc.mux, width, height, frameRate: fps },
    audio: ac ? { codec: ac.mux, numberOfChannels: 2, sampleRate: SAMPLE_RATE } : undefined,
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });
  let failure: Error | null = null;
  const venc = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => (failure = e as Error),
  });
  venc.configure(vc.config);
  let aenc: AudioEncoder | null = null;
  if (ac) {
    aenc = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => (failure = e as Error),
    });
    aenc.configure(ac.config);
  }
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const audio = job.audio ?? null;
  const total = audio ? audio.length : 0;
  let aPos = 0;
  const pushAudioUntil = (sec: number) => {
    if (!aenc || !audio) return;
    const until = Math.min(total, Math.round(sec * SAMPLE_RATE));
    while (aPos < until) {
      const n = Math.min(4800, until - aPos);
      const data = new Float32Array(n * 2);
      data.set(audio.getChannelData(0).subarray(aPos, aPos + n), 0);
      data.set(audio.getChannelData(Math.min(1, audio.numberOfChannels - 1)).subarray(aPos, aPos + n), n);
      const ad = new AudioData({
        format: 'f32-planar',
        sampleRate: SAMPLE_RATE,
        numberOfFrames: n,
        numberOfChannels: 2,
        timestamp: Math.round((aPos / SAMPLE_RATE) * 1e6),
        data,
      });
      aenc.encode(ad);
      ad.close();
      aPos += n;
    }
  };
  const close = () => {
    try {
      if (venc.state !== 'closed') venc.close();
      if (aenc && aenc.state !== 'closed') aenc.close();
    } catch {
      /* ignore */
    }
  };
  try {
    const keyEvery = Math.round(fps * 2);
    for (let i = 0; i < frameCount; i++) {
      if (job.isCancelled?.()) throw new Cancelled();
      if (failure) throw failure;
      const t = i / fps;
      await job.draw(ctx, i, t);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(t * 1e6), duration: Math.round(1e6 / fps) });
      venc.encode(frame, { keyFrame: i % keyEvery === 0 });
      frame.close();
      pushAudioUntil((i + 1) / fps);
      while (venc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 2));
      if (i % 3 === 0) {
        job.onProgress?.((i + 1) / frameCount);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    pushAudioUntil(total / SAMPLE_RATE);
    await venc.flush();
    if (aenc) await aenc.flush();
    if (failure) throw failure;
    close();
    muxer.finalize();
    job.onProgress?.(1);
    return {
      blob: new Blob([target.buffer], { type: 'video/mp4' }),
      video: vc.label,
      audio: ac ? ac.label : null,
      silent: !!audio && !ac,
    };
  } catch (e) {
    close();
    throw e;
  }
}

/** Mixes every audible clip into one stereo buffer, exactly as preview plays it. */
export async function mixProjectAudio(p: Project, from = 0, to = projectDuration(p)): Promise<AudioBuffer | null> {
  const len = Math.max(1, Math.ceil((to - from) * SAMPLE_RATE));
  const octx = new OfflineAudioContext(2, len, SAMPLE_RATE);
  const s = scheduleAudio(octx, octx.destination, p, from, 0, (c) => getMedia(c.mediaId)?.audio);
  const any = p.clips.some((c) => (c.kind === 'audio' || c.kind === 'video') && getMedia(c.mediaId)?.audio);
  if (!any) {
    s.stop();
    return null;
  }
  return octx.startRendering();
}

export function seekExact(v: HTMLVideoElement, t: number): Promise<void> {
  if (v.readyState >= 2 && !v.seeking && Math.abs(v.currentTime - t) < 1e-4) return Promise.resolve();
  return new Promise((resolve) => {
    const fin = () => {
      v.removeEventListener('seeked', fin);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(fin, 5000);
    v.addEventListener('seeked', fin);
    v.currentTime = t;
  });
}

/** Picture source for export: its own video elements, each seeked exactly before a frame is drawn. */
class ExportSource implements FrameSource {
  private videos = new Map<string, HTMLVideoElement>();

  async prepare(p: Project, t: number): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (const c of p.clips) {
      if (c.kind !== 'video' || !visibleAt(p, c, t)) continue;
      const v = await this.video(c);
      // Outside the clip (during a transition) the source may run out: hold its first or last frame.
      if (v) jobs.push(seekExact(v, Math.max(0, Math.min(sourceTime(c, t), Math.max(0, v.duration - 0.001)))));
    }
    await Promise.all(jobs);
  }

  private async video(c: Clip): Promise<HTMLVideoElement | null> {
    const m = getMedia(c.mediaId);
    if (!m) return null;
    let v = this.videos.get(c.id);
    if (!v) {
      v = document.createElement('video');
      v.muted = true;
      v.preload = 'auto';
      v.playsInline = true;
      v.src = m.url;
      this.videos.set(c.id, v);
      if (v.readyState < 1)
        await new Promise<void>((r) => {
          const done = () => r();
          v!.addEventListener('loadedmetadata', done, { once: true });
          v!.addEventListener('error', done, { once: true });
        });
    }
    return v;
  }

  picture(clip: Clip): Picture | null {
    const m = getMedia(clip.mediaId);
    if (!m) return null;
    if (clip.kind === 'image') return m.image ? { el: m.image, w: m.image.width, h: m.image.height } : null;
    const v = this.videos.get(clip.id);
    if (!v || v.readyState < 2) return null;
    return { el: v, w: v.videoWidth, h: v.videoHeight };
  }

  dispose(): void {
    for (const v of this.videos.values()) {
      v.removeAttribute('src');
      v.load();
    }
    this.videos.clear();
  }
}

export interface ExportOptions {
  width: number;
  height: number;
  fps: number;
  onStage?: (stage: string) => void;
  onProgress?: (fraction: number) => void;
  isCancelled?: () => boolean;
}

/** Exports the whole project to an MP4 file. */
export async function exportProject(p: Project, o: ExportOptions): Promise<EncodeResult> {
  const duration = projectDuration(p);
  if (duration <= 0) throw new Error('The timeline is empty');
  await document.fonts?.ready;
  o.onStage?.('Mixing sound');
  const audio = await mixProjectAudio(p);
  o.onStage?.('Rendering video');
  const src = new ExportSource();
  try {
    return await encodeMp4({
      width: o.width,
      height: o.height,
      fps: o.fps,
      frameCount: Math.max(1, Math.round(duration * o.fps)),
      audio,
      onProgress: o.onProgress,
      isCancelled: o.isCancelled,
      draw: async (ctx, _i, t) => {
        await src.prepare(p, t);
        renderFrame(ctx, p, t, o.width, o.height, src);
      },
    });
  } finally {
    src.dispose();
  }
}

/** Output size for a target short side, keeping the project's shape. Sizes are even, as encoders need. */
export function exportSize(p: Project, shortSide: number): [number, number] {
  const k = shortSide / Math.min(p.width, p.height);
  let w = Math.round((p.width * k) / 2) * 2;
  let h = Math.round((p.height * k) / 2) * 2;
  const max = 4096;
  if (Math.max(w, h) > max) {
    const s = max / Math.max(w, h);
    w = Math.round((w * s) / 2) * 2;
    h = Math.round((h * s) / 2) * 2;
  }
  return [w, h];
}
