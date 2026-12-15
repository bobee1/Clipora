/**
 * Stabilize: how the camera moved between frames of a video, measured once on the device and kept with the media,
 * and the correction that holds the shot steady at each moment. The correction is applied when the clip is drawn, so
 * changing the level is instant and the preview and export agree.
 */
import { analysisFps, blockFlow, correctionAt, fitSimilarity, grayFromRgba, stabilizeCorrections, stepFromSimilarity, type Correction, type FrameStep, type Gray, type StabilizeLevel } from '@clipora/core';
import { bumpMedia } from '../state/editor';
import { deleteMotionRecord, getMotionRecord, putMotionRecord } from '../storage/db';

const SIDE = 256;

interface Motion {
  fps: number;
  aspect: number;
  /** Measured at the video's own frame rate, so each shown frame has its own correction. */
  exact: boolean;
  /** Step i: how the picture moved from frame i to frame i+1. */
  steps: Map<number, FrameStep>;
  version: number;
}

const store = new Map<string, Motion>();
const loading = new Map<string, Promise<void>>();

export function motionFps(mediaId: string): number | undefined {
  return store.get(mediaId)?.fps;
}

/** Steps a to b-1 that haven't been measured yet. */
export function missingSteps(mediaId: string, a: number, b: number): number[] {
  const m = store.get(mediaId);
  const out: number[] = [];
  for (let i = Math.max(0, a); i < b; i++) if (!m?.steps.has(i)) out.push(i);
  return out;
}

export function startMotion(mediaId: string, fps: number, aspect: number, exact: boolean): void {
  const m = store.get(mediaId);
  if (m && m.fps === fps) return;
  store.set(mediaId, { fps, aspect, exact, steps: new Map(), version: 0 });
}

export function putStep(mediaId: string, i: number, s: FrameStep): void {
  const m = store.get(mediaId);
  if (!m) return;
  m.steps.set(i, s);
  m.version++;
}

export function stepCount(mediaId: string | undefined): number {
  return mediaId ? (store.get(mediaId)?.steps.size ?? 0) : 0;
}

export function dropMotion(mediaId: string): void {
  store.delete(mediaId);
  cache.clear();
}

/** A small grey copy of a frame, for measuring. */
export function grayOf(src: CanvasImageSource, w: number, h: number, ctx: OffscreenCanvasRenderingContext2D): Gray {
  const k = SIDE / Math.max(w, h);
  const gw = Math.max(16, Math.round(w * k)), gh = Math.max(16, Math.round(h * k));
  if (ctx.canvas.width !== gw || ctx.canvas.height !== gh) {
    ctx.canvas.width = gw;
    ctx.canvas.height = gh;
  }
  ctx.drawImage(src, 0, 0, gw, gh);
  return grayFromRgba(ctx.getImageData(0, 0, gw, gh).data, gw, gh);
}

/** The camera's move between two grey frames. */
export function measureStep(a: Gray, b: Gray): FrameStep {
  return stepFromSimilarity(fitSimilarity(blockFlow(a, b, { step: 8, radius: 3, levels: 3 })), a.w, a.h);
}

export { analysisFps };

export async function saveMotion(mediaId: string): Promise<void> {
  const m = store.get(mediaId);
  if (!m) return;
  const steps = [...m.steps.entries()].sort((a, b) => a[0] - b[0]).map(([i, s]) => [i, [s.dx, s.dy, s.rot, s.zoom]] as [number, number[]]);
  try {
    await putMotionRecord({ id: mediaId, fps: m.fps, aspect: m.aspect, exact: m.exact, steps });
  } catch (e) {
    console.warn('Could not save the motion', e);
  }
}

export function loadMotion(mediaId: string): Promise<void> {
  if (store.has(mediaId)) return Promise.resolve();
  let p = loading.get(mediaId);
  if (p) return p;
  p = (async () => {
    try {
      const rec = await getMotionRecord(mediaId);
      if (!rec || store.has(mediaId)) return;
      store.set(mediaId, {
        fps: rec.fps,
        aspect: rec.aspect,
        exact: rec.exact !== false,
        steps: new Map(rec.steps.map(([i, s]) => [i, { dx: s[0]!, dy: s[1]!, rot: s[2]!, zoom: s[3]! }])),
        version: 1,
      });
      bumpMedia();
    } catch (e) {
      console.warn('Could not read the motion', e);
    } finally {
      loading.delete(mediaId);
    }
  })();
  loading.set(mediaId, p);
  return p;
}

export function isMotionLoading(mediaId: string): boolean {
  return loading.has(mediaId);
}

export async function forgetMotion(mediaId: string): Promise<void> {
  dropMotion(mediaId);
  try {
    await deleteMotionRecord(mediaId);
  } catch {
    /* nothing kept */
  }
}

const cache = new Map<string, { lo: number; cs: Correction[] }>();

/**
 * The stabilizing correction at a source time, or null where the motion there isn't measured.
 * The path is smoothed over the whole measured stretch the time falls in.
 */
export function stabilizeAt(mediaId: string | undefined, level: StabilizeLevel, t: number): Correction | null {
  const m = mediaId ? store.get(mediaId) : undefined;
  if (!m) return null;
  const i = Math.max(0, Math.floor(t * m.fps));
  if (!m.steps.has(i) && !m.steps.has(i - 1)) return null;
  let lo = m.steps.has(i) ? i : i - 1;
  while (m.steps.has(lo - 1)) lo--;
  let hi = lo;
  while (m.steps.has(hi + 1)) hi++;
  const key = `${mediaId}|${level}|${lo}|${hi}|${m.version}`;
  let c = cache.get(key);
  if (!c) {
    const steps: FrameStep[] = [];
    for (let k = lo; k <= hi; k++) steps.push(m.steps.get(k)!);
    c = { lo, cs: stabilizeCorrections(steps, m.fps, level, m.aspect) };
    if (cache.size > 32) cache.clear();
    cache.set(key, c);
  }
  // Each shown frame takes its own correction; a faster video falls between measured frames and blends them.
  const at = m.exact ? Math.floor(t * m.fps + 0.01) / m.fps : t - 0.5 / m.fps;
  return correctionAt(c.cs, m.fps, at - c.lo / m.fps);
}
