/**
 * Motion tracking: the user draws a box around something in a video clip, picks a clip to pin to it (text, a
 * sticker, a picture or another video), and the box is followed through the frames where both are on screen.
 * The result is written as position keyframes (and size keyframes with follow size) on the pinned clip, in one undo
 * step, so the preview and export show it the same way and it can be fine-tuned like any keyframes.
 */
import {
  boxToSource,
  clipById,
  clipEnd,
  grayFromRgba,
  hasArea,
  isLayerKind,
  simplifyPath,
  sourceTime,
  sourceToCanvas,
  startTrack,
  trackable,
  trackNext,
  visualStackAt,
  valueAt,
  type Clip,
  type Gray,
  type Keyframe,
  type Project,
} from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, getPlayhead, setPlayhead, toast } from './editor';
import { getMedia } from '../media/library';
import { closeVideo, openVideo } from '../media/derive';
import { FrameGrab } from '../media/frames';
import type { Picture } from '../engine/compositor';
import { clipBox } from '../engine/compositor';

/** The box drawn on the tracked clip, in shares of the clip's own box: centre (-0.5 to 0.5) and size (0 to 1). */
export interface DrawnBox {
  u: number;
  v: number;
  w: number;
  h: number;
}

interface TrackUi {
  /** The video clip the box is drawn on. */
  clipId: string | null;
  box: DrawnBox;
  /** The clip chosen to follow it. */
  followerId: string | null;
  scale: boolean;
}

export const DEFAULT_BOX: DrawnBox = { u: 0, v: 0, w: 0.3, h: 0.3 };
export const trackUi = createStore<TrackUi>({ clipId: null, box: { ...DEFAULT_BOX }, followerId: null, scale: false });
export const useTrackUi = <T,>(sel: (s: TrackUi) => T) => useStore(trackUi, sel);

interface Job {
  phase: 'idle' | 'working';
  progress: number;
  clipId: string | null;
}
export const trackJob = createStore<Job>({ phase: 'idle', progress: 0, clipId: null });
export const useTrackJob = <T,>(sel: (s: Job) => T) => useStore(trackJob, sel);
let stop = false;
export function stopTracking(): void {
  stop = true;
}

/** Puts the box back in the middle when the user starts on another clip. */
export function boxFor(clipId: string): DrawnBox {
  const s = trackUi.get();
  if (s.clipId !== clipId) trackUi.set({ clipId, box: { ...DEFAULT_BOX }, followerId: null });
  return trackUi.get().box;
}

export function setBox(b: DrawnBox): void {
  const w = Math.max(0.03, Math.min(1, b.w));
  const h = Math.max(0.03, Math.min(1, b.h));
  trackUi.set({ box: { w, h, u: Math.max(-0.5 + w / 2, Math.min(0.5 - w / 2, b.u)), v: Math.max(-0.5 + h / 2, Math.min(0.5 - h / 2, b.v)) } });
}

const VISUAL = new Set(['video', 'image', 'text', 'sticker', 'compound', 'color', 'visualizer']);

/** Clips that can be pinned to something in `c`: on screen at some time with it, and not on its track. */
export function followers(p: Project, c: Clip): Clip[] {
  const a = c.start, b = clipEnd(c);
  const out: Clip[] = [];
  for (const x of p.clips) {
    if (x.id === c.id || x.trackId === c.trackId || ((!VISUAL.has(x.kind) || isLayerKind(x.kind)) && !hasArea(x))) continue;
    if (x.start < b - 1e-3 && clipEnd(x) > a + 1e-3) out.push(x);
  }
  return out;
}

/** The top video clip under an effect clip at time t (or at its nearest moment), on another track. */
export function videoUnder(p: Project, fx: Clip, t: number): Clip | null {
  const tt = Math.max(fx.start, Math.min(clipEnd(fx) - 1e-3, t));
  const stack = visualStackAt(p, tt);
  for (let i = stack.length - 1; i >= 0; i--) {
    const c = stack[i]!;
    if (c.kind === 'video' && c.trackId !== fx.trackId && c.mediaId) return c;
  }
  return null;
}

/** Opens tracking on the video under an effect's area, with the area as the box to follow and the effect as the follower. */
export function trackAreaUnder(effectId: string): void {
  const p = editor.get().project;
  const fx = clipById(p, effectId);
  if (!fx?.effect?.area) return;
  const t = Math.max(fx.start, Math.min(clipEnd(fx) - 1e-3, getPlayhead()));
  const v = videoUnder(p, fx, t);
  if (!v) return;
  const fb = clipBox(p, fx, t, null);
  const vb = clipBox(p, v, t, picSize(v));
  if (vb.w <= 0 || vb.h <= 0) return;
  if (Math.abs(getPlayhead() - t) > 1e-6) setPlayhead(t);
  boxFor(v.id);
  setBox({ u: (fb.cx - vb.cx) / vb.w, v: (fb.cy - vb.cy) / vb.h, w: fb.w / vb.w, h: fb.h / vb.h });
  trackUi.set({ followerId: fx.id });
  editor.set({ selection: [v.id], transitionSel: null, inspectorTab: 'track' });
}

/** Clips pinned to `c` by an earlier tracking. */
export function trackedTo(p: Project, c: Clip): Clip[] {
  const out: Clip[] = [];
  for (const x of p.clips) if (x.track?.to === c.id) out.push(x);
  return out;
}

function picSize(c: Clip): { w: number; h: number } | null {
  const a = getMedia(c.mediaId)?.asset;
  return a && a.width && a.height ? { w: a.width, h: a.height } : null;
}

const SIDE = 384;
export function grayFrame(pic: Picture, ctx: OffscreenCanvasRenderingContext2D): Gray {
  const k = SIDE / Math.max(pic.w, pic.h);
  const w = Math.max(16, Math.round(pic.w * k)), h = Math.max(16, Math.round(pic.h * k));
  if (ctx.canvas.width !== w || ctx.canvas.height !== h) {
    ctx.canvas.width = w;
    ctx.canvas.height = h;
  }
  ctx.drawImage(pic.el, 0, 0, w, h);
  return grayFromRgba(ctx.getImageData(0, 0, w, h).data, w, h);
}

interface Sample {
  /** Timeline time. */
  t: number;
  /** Centre in shares of the source frame. */
  x: number;
  y: number;
  s: number;
  ok: boolean;
}

/** Follows the drawn box through the frames where both clips show, and pins the follower to it. */
export async function runTracking(): Promise<void> {
  const ui = trackUi.get();
  const p0 = editor.get().project;
  const src = ui.clipId ? clipById(p0, ui.clipId) : undefined;
  const fol = ui.followerId ? clipById(p0, ui.followerId) : undefined;
  if (!src || src.kind !== 'video' || !src.mediaId) return;
  if (!fol) {
    toast('Pick a clip to follow the box first');
    return;
  }
  if (trackJob.get().phase === 'working') return;
  const m = getMedia(src.mediaId);
  const pic = picSize(src);
  if (!m || !pic) {
    toast('The video is still loading');
    return;
  }
  const from = Math.max(src.start, fol.start);
  const until = Math.min(clipEnd(src), clipEnd(fol));
  if (until - from < 1 / 30) {
    toast('The two clips must be on screen at the same time');
    return;
  }
  const fps = Math.min(30, p0.fps);
  const dt = 1 / fps;
  const eps = 1e-4;
  // Start where the box was drawn: the playhead, kept inside the time both clips show.
  const t0 = Math.max(from, Math.min(until - eps, getPlayhead()));
  const box = ui.box;
  const centre = boxToSource(src, box.u, box.v);
  const cr = src.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const bw = box.w * cr.w, bh = box.h * cr.h;
  stop = false;
  trackJob.set({ phase: 'working', progress: 0, clipId: src.id });
  const v = await openVideo(m.url).catch((e: Error) => {
    toast('Could not open the video: ' + (e as Error).message, 5000);
    return null;
  });
  if (!v) {
    trackJob.set({ phase: 'idle', progress: 0, clipId: null });
    return;
  }
  const samples: Sample[] = [];
  let lost = 0;
  let grab: FrameGrab | null = null;
  try {
    const ctx = new OffscreenCanvas(16, 16).getContext('2d', { willReadFrequently: true })!;
    const at = (t: number) => Math.max(0, Math.min(sourceTime(src, t), v.duration - 0.001));
    grab = await FrameGrab.open(m.blob, v);
    const g0 = grayFrame(await grab.at(at(t0)), ctx);
    const first = { cx: centre.x * g0.w, cy: centre.y * g0.h, w: bw * g0.w, h: bh * g0.h };
    const fwd = [] as number[], back = [] as number[];
    for (let t = t0 + dt; t < until - eps; t += dt) fwd.push(t);
    if (fwd.length === 0 || fwd[fwd.length - 1]! < until - eps - dt / 2) fwd.push(until - eps);
    for (let t = t0 - dt; t > from + eps; t -= dt) back.push(t);
    if (t0 - from > 2 * eps) back.push(from + eps);
    const total = fwd.length + back.length;
    let done = 0;
    const st = startTrack(g0, first);
    if (!trackable(st)) {
      toast('The box has nothing to hold on to: draw it around something with detail', 5000);
      return;
    }
    samples.push({ t: t0, x: centre.x, y: centre.y, s: 1, ok: true });
    for (const dir of [fwd, back]) {
      const tr = dir === fwd ? st : startTrack(g0, first);
      for (const t of dir) {
        if (stop) break;
        const g = grayFrame(await grab.at(at(t)), ctx);
        const r = trackNext(tr, g);
        if (r.score < 0.4) lost++;
        samples.push({ t, x: r.cx / g.w, y: r.cy / g.h, s: r.s, ok: r.score >= 0.4 });
        trackJob.set({ progress: ++done / total });
      }
      if (stop) break;
    }
  } catch (e) {
    toast('Tracking stopped: ' + (e as Error).message, 5000);
    return;
  } finally {
    grab?.close();
    closeVideo(v);
    trackJob.set({ phase: 'idle', progress: 0, clipId: null });
  }
  if (stop) {
    toast('Tracking stopped; nothing was changed');
    return;
  }
  samples.sort((a, b) => a.t - b.t);
  const n = pinClip(src.id, fol.id, samples, t0, ui.scale, from, until);
  if (n) toast(lost > samples.length * 0.2 ? `Tracked, but the object was hard to see in ${lost} frames: check the result` : `Tracked over ${samples.length} frames`, 4000);
}

/** Writes the tracked path as keys on the follower, keeping where it sat relative to the object at the start. */
function pinClip(srcId: string, folId: string, samples: Sample[], t0: number, scale: boolean, from: number, until: number): number {
  let wrote = 0;
  edit((d) => {
    const src = clipById(d, srcId);
    const fol = clipById(d, folId);
    if (!src || !fol) return false;
    const pic = picSize(src);
    const W = d.width, H = d.height;
    const place = (t: number) => clipBox(d, src, t, pic);
    const b0 = place(t0);
    const s0 = samples.find((s) => Math.abs(s.t - t0) < 1e-6) ?? samples[0]!;
    const p0 = sourceToCanvas(src, b0, s0.x, s0.y);
    const lt0 = t0 - fol.start;
    const fx0 = W / 2 + valueAt(fol.transform.x, lt0) * W;
    const fy0 = H / 2 + valueAt(fol.transform.y, lt0) * H;
    const ox = fx0 - p0.x, oy = fy0 - p0.y;
    const sc0 = valueAt(fol.transform.scale, lt0);
    const ts: number[] = [], xs: number[] = [], ys: number[] = [], ss: number[] = [];
    for (const s of samples) {
      const b = place(s.t);
      const pt = sourceToCanvas(src, b, s.x, s.y);
      const grow = scale ? (s.s / s0.s) * (b.w / Math.max(1e-6, b0.w)) : 1;
      ts.push(s.t - fol.start);
      xs.push((pt.x + ox * grow - W / 2) / W);
      ys.push((pt.y + oy * grow - H / 2) / H);
      ss.push(sc0 * grow);
    }
    // Keep keys outside the tracked stretch; replace those inside it.
    const outside = (keys: Keyframe[] | undefined) => (keys ?? []).filter((k) => k.t < ts[0]! - 1e-4 || k.t > ts[ts.length - 1]! + 1e-4);
    const put = (a: typeof fol.transform.x, vs: number[], tol: number) => {
      const keys = [...outside(a.keys), ...simplifyPath(ts, vs, tol)].sort((p, q) => p.t - q.t);
      a.keys = keys;
      a.value = vs[0]!;
      wrote += keys.length;
    };
    // Within a quarter of a pixel at the project's size.
    put(fol.transform.x, xs, 0.25 / W);
    put(fol.transform.y, ys, 0.25 / H);
    if (scale) put(fol.transform.scale, ss, 0.002);
    fol.track = { to: src.id, scale, from, until };
  });
  return wrote;
}

/** Takes a clip off what it followed: its position (and size) keys over the tracked stretch go, keeping where it is now. */
export function removeTracking(folId: string): void {
  edit((d) => {
    const c = clipById(d, folId);
    if (!c?.track) return false;
    const tr = c.track;
    const lt = Math.max(0, Math.min(c.duration, getPlayhead() - c.start));
    const a = tr.from - c.start - 1e-4, b = tr.until - c.start + 1e-4;
    const props = tr.scale ? (['x', 'y', 'scale'] as const) : (['x', 'y'] as const);
    for (const k of props) {
      const an = c.transform[k];
      an.value = valueAt(an, lt);
      const keep = (an.keys ?? []).filter((x) => x.t < a || x.t > b);
      if (keep.length) an.keys = keep;
      else delete an.keys;
    }
    delete c.track;
  });
}
