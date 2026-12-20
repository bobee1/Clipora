/**
 * Stabilize, smooth slow motion and motion blur for video clips.
 * Stabilize measures the camera's motion over the part of the source the clip uses (kept with the media) and is
 * applied as the clip is drawn. Smooth slow motion and motion blur render a processed copy that the clip plays.
 */
import {
  analysisFps,
  canSmooth,
  clipById,
  clipEnd,
  DEFAULT_MOTION_BLUR,
  processedUpToDate,
  qualityOn,
  sameBlur,
  sameQuality,
  smoothFps,
  eraseKey,
  eraseOf,
  sameErase,
  type ClipErase,
  sourceTime,
  type Clip,
  type ClipMotionBlur,
  type ClipQuality,
  type SmoothMode,
  type StabilizeLevel,
} from '@clipora/core';
import { createStore, useStore } from './createStore';
import { bumpMedia, edit, editor, toast } from './editor';
import { addDerivedMedia } from './actions';
import { getMedia } from '../media/library';
import { closeVideo, openVideo } from '../media/derive';
import { measureFps, processVideo } from '../media/process';
import { Cancelled, seekExact } from '../export/encode';
import { eraseJob } from '../engine/erase';
import { grayOf, isMotionLoading, measureStep, missingSteps, motionFps, putStep, saveMotion, startMotion } from '../engine/stabilize';

// ---------------- stabilize ----------------

interface Job {
  phase: 'idle' | 'working';
  progress: number;
  clipId: string | null;
}
export const stabilizeJob = createStore<Job>({ phase: 'idle', progress: 0, clipId: null });
export const useStabilizeJob = <T,>(sel: (s: Job) => T) => useStore(stabilizeJob, sel);

let stopStab = false;
const held = new Set<string>();
const waiting: string[] = [];

export function stopStabilize(): void {
  stopStab = true;
  waiting.length = 0;
  const id = stabilizeJob.get().clipId;
  if (id) held.add(id);
}

/** The analysed frames a clip's stabilizing needs: a little either side of the part it uses. */
function stepRange(c: Clip, fps: number): [number, number] {
  const m = c.mediaId ? getMedia(c.mediaId) : undefined;
  const dur = m?.asset.duration ?? 0;
  const a = Math.max(0, Math.floor((c.inPoint - 0.3) * fps));
  const b = Math.min(Math.max(0, Math.floor((dur - 1e-3) * fps)), Math.ceil((sourceTime(c, clipEnd(c)) + 0.3) * fps));
  return [a, b];
}

/** Steps still to measure for the clip; null while the frame rate isn't known yet (nothing measured so far). */
export function stabilizeMissing(c: Clip): number[] | null {
  if (!c.mediaId) return null;
  const fps = motionFps(c.mediaId);
  if (!fps) return null;
  const [a, b] = stepRange(c, fps);
  return missingSteps(c.mediaId, a, b);
}

export function shouldMeasure(c: Clip): boolean {
  if (!c.stabilize || !c.mediaId || held.has(c.id) || isMotionLoading(c.mediaId)) return false;
  const miss = stabilizeMissing(c);
  return miss === null || miss.length > 0;
}

export function setStabilize(clipId: string, level: StabilizeLevel | null): void {
  edit((d) => {
    const c = clipById(d, clipId);
    if (!c || c.kind !== 'video') return false;
    if ((c.stabilize ?? null) === level) return false;
    if (level) c.stabilize = level;
    else delete c.stabilize;
  });
  if (level) void measureMotion(clipId);
}

export async function measureMotion(clipId: string): Promise<void> {
  held.delete(clipId);
  const c = clipById(editor.get().project, clipId);
  // Nothing to do when every frame it needs is already measured (a level change, or a reload).
  if (c && stabilizeMissing(c)?.length === 0) return;
  if (stabilizeJob.get().phase === 'working') {
    if (stabilizeJob.get().clipId !== clipId && !waiting.includes(clipId)) waiting.push(clipId);
    return;
  }
  stopStab = false;
  try {
    await measureOne(clipId);
  } finally {
    stabilizeJob.set({ phase: 'idle', progress: 0, clipId: null });
  }
  const next = waiting.shift();
  if (next) await measureMotion(next);
}

async function measureOne(clipId: string): Promise<void> {
  const c = clipById(editor.get().project, clipId);
  if (!c?.mediaId || c.kind !== 'video') return;
  const mediaId = c.mediaId;
  const m = getMedia(mediaId);
  if (!m) return;
  stabilizeJob.set({ phase: 'working', progress: 0, clipId });
  const v = await openVideo(m.url).catch((e: Error) => {
    toast('Could not open the video: ' + e.message, 5000);
    return null;
  });
  if (!v) return;
  try {
    let fps = motionFps(mediaId);
    if (!fps) {
      const src = await measureFps(v);
      fps = analysisFps(src);
      startMotion(mediaId, fps, v.videoWidth / Math.max(1, v.videoHeight), Math.abs(src - fps) < 0.6);
    }
    const [a, b] = stepRange(c, fps);
    const todo = missingSteps(mediaId, a, b);
    const ctx = new OffscreenCanvas(16, 16).getContext('2d', { willReadFrequently: true })!;
    let prevIndex = -9;
    let prev = null as ReturnType<typeof grayOf> | null;
    let last = performance.now();
    const at = (i: number) => Math.min((i + 0.5) / fps!, Math.max(0, v.duration - 0.001));
    for (let k = 0; k < todo.length; k++) {
      if (stopStab) break;
      const i = todo[k]!;
      if (prevIndex !== i) {
        await seekExact(v, at(i));
        prev = grayOf(v, v.videoWidth, v.videoHeight, ctx);
      }
      await seekExact(v, at(i + 1));
      const next = grayOf(v, v.videoWidth, v.videoHeight, ctx);
      putStep(mediaId, i, measureStep(prev!, next));
      prev = next;
      prevIndex = i + 1;
      stabilizeJob.set({ progress: (k + 1) / todo.length });
      if (performance.now() - last > 400) {
        last = performance.now();
        bumpMedia();
      }
    }
  } catch (e) {
    toast('Could not measure the motion: ' + (e as Error).message, 5000);
  } finally {
    closeVideo(v);
  }
  await saveMotion(mediaId);
  bumpMedia();
}

// ---------------- smooth slow motion and motion blur ----------------

export const processJob = createStore<Job>({ phase: 'idle', progress: 0, clipId: null });
export const useProcessJob = <T,>(sel: (s: Job) => T) => useStore(processJob, sel);
let stopProc = false;
export function stopProcessing(): void {
  stopProc = true;
}

/** Processed copies made in this session, so switching back to a setting is instant. */
const made = new Map<string, { id: string; fps: number }>();

/** Puts the clip back on the file its processed copy was made from. */
function restore(c: Clip): void {
  const p = c.processed;
  if (!p) return;
  c.mediaId = p.mediaId;
  c.inPoint = Math.max(0, c.inPoint + p.from);
  if (c.beats) c.beats = c.beats.map((b) => b + p.from);
  delete c.processed;
}

/** What a clip's processed copy should hold. */
interface Want {
  smooth?: SmoothMode;
  blur?: ClipMotionBlur;
  quality?: ClipQuality;
  /** AI remove: the marks whose contents are taken out. */
  erase?: ClipErase;
}

const wantOf = (c: Clip): Want => ({ smooth: c.smooth, blur: c.motionBlur, quality: c.quality, erase: eraseOf(c) ?? undefined });

/** Sets the clip's wishes and, in the same undo step, puts it back on its original when no copy is needed. */
function settle(c: Clip, w: Want): void {
  if (w.smooth) c.smooth = w.smooth;
  else delete c.smooth;
  if (w.blur) c.motionBlur = { ...w.blur };
  else delete c.motionBlur;
  if (qualityOn(w.quality)) c.quality = { ...w.quality };
  else delete c.quality;
  // The marks themselves stay on the clip either way; only a copy made from them is put back.
  if (!(w.smooth && canSmooth(c)) && !w.blur && !qualityOn(w.quality) && !w.erase) restore(c);
}

/** Sets the clip's video quality (noise reduction, flicker removal, enhance) and makes its processed copy. */
export function setQuality(clipId: string, q: ClipQuality | null): Promise<void> {
  const c = clipById(editor.get().project, clipId);
  if (!c) return Promise.resolve();
  return applyProcessing(clipId, { ...wantOf(c), quality: q && qualityOn(q) ? q : undefined });
}

export function setSmooth(clipId: string, mode: SmoothMode | null): void {
  const c = clipById(editor.get().project, clipId);
  if (!c) return;
  void applyProcessing(clipId, { ...wantOf(c), smooth: mode ?? undefined });
}

/** Switches motion blur on (with the usual settings) or off. */
export function setMotionBlur(clipId: string, on: boolean): void {
  const c = clipById(editor.get().project, clipId);
  if (!c) return;
  void applyProcessing(clipId, { ...wantOf(c), blur: on ? (c.motionBlur ?? { ...DEFAULT_MOTION_BLUR }) : undefined });
}

/** The copy is still right for the clip's speed: it has a new frame for every project frame at the slowest part. */
export function smoothCurrent(c: Clip): boolean {
  if (!c.smooth || !c.processed?.smooth) return true;
  return c.processed.fps + 0.5 >= smoothFps(c, editor.get().project.fps, 1);
}

/**
 * Makes the clip's processed copy for what it asks for (its own settings unless `want` is given), then sets the
 * settings and the copy in one undo step. Asking for nothing puts the clip back on its original file.
 */
export async function applyProcessing(clipId: string, want?: Want): Promise<void> {
  if (processJob.get().phase === 'working') {
    toast('Wait for the clip being processed to finish');
    return;
  }
  const c0 = clipById(editor.get().project, clipId);
  if (!c0?.mediaId || c0.kind !== 'video') return;
  const w = want ?? wantOf(c0);
  const smooth = w.smooth && canSmooth(c0) ? w.smooth : undefined;
  const blur = w.blur;
  const quality = qualityOn(w.quality) ? w.quality : undefined;
  const erase = w.erase && eraseOf({ erase: w.erase }) ? w.erase : undefined;
  if (!smooth && !blur && !quality && !erase) {
    edit((d) => {
      const c = clipById(d, clipId);
      if (!c) return false;
      if (!c.processed && (c.smooth ?? null) === (w.smooth ?? null) && !c.motionBlur && !c.quality) return false;
      settle(c, w);
    });
    return;
  }
  const fps = smooth ? smoothFps(c0, editor.get().project.fps, 1) : 0;
  const p0 = c0.processed;
  if (p0 && p0.smooth === smooth && sameBlur(p0.blur, blur) && sameQuality(p0.quality, quality) && sameErase(p0.erase, erase) && (!smooth || p0.fps + 0.5 >= fps)) {
    // The copy already holds this; only the settings change.
    edit((d) => {
      const c = clipById(d, clipId);
      if (!c) return false;
      settle(c, w);
    });
    return;
  }
  // Work from the original file, over the part the clip uses with a little room either side for trims.
  const origId = p0?.mediaId ?? c0.mediaId;
  const origIn = p0 ? c0.inPoint + p0.from : c0.inPoint;
  const span = sourceTime(c0, clipEnd(c0)) - c0.inPoint;
  const dur = getMedia(origId)?.asset.duration ?? origIn + span;
  const from = Math.max(0, origIn - 0.2);
  const to = Math.min(dur, origIn + span + 0.2);
  const key = `${origId}|${from.toFixed(3)}|${to.toFixed(3)}|${smooth ?? '-'}|${fps}|${blur ? `${blur.amount},${blur.blend},${blur.direction}` : '-'}|${quality ? `${quality.denoise},${quality.deflicker},${quality.enhance}` : '-'}|${eraseKey(erase)}`;
  let got = made.get(key);
  if (!got || !getMedia(got.id)) {
    stopProc = false;
    processJob.set({ phase: 'working', progress: 0, clipId });
    try {
      const label = [smooth ? 'smooth' : '', blur ? 'motion blur' : '', quality ? 'quality' : '', erase ? 'AI remove' : ''].filter(Boolean).join(', ');
      const onEraseLabel = (l: string, f: number) => eraseJob.set({ phase: 'working', clipId, label: l, progress: f });
      const r = await processVideo(origId, from, to, { smooth, fps, blur, quality, erase, onEraseLabel }, `${c0.name} (${label})`, (f) => processJob.set({ progress: f }), () => stopProc);
      const asset = await addDerivedMedia(r.file);
      got = { id: asset.id, fps: r.fps };
      made.set(key, got);
    } catch (e) {
      if (!(e instanceof Cancelled)) toast('Could not process this clip: ' + (e as Error).message, 5000);
      return;
    } finally {
      processJob.set({ phase: 'idle', progress: 0, clipId: null });
      if (erase) eraseJob.set({ phase: 'idle', clipId: null, label: '', progress: 0 });
    }
  }
  const copy = got;
  edit((d) => {
    const c = clipById(d, clipId);
    if (!c) return false;
    const cur = c.processed?.mediaId ?? c.mediaId;
    if (cur !== origId) return false;
    restore(c);
    settle(c, w);
    c.mediaId = copy.id;
    c.inPoint = Math.max(0, c.inPoint - from);
    if (c.beats) c.beats = c.beats.map((b) => b - from).filter((b) => b >= 0);
    c.processed = { mediaId: origId, inPoint: origIn, from, to, fps: copy.fps, ...(smooth ? { smooth } : {}), ...(blur ? { blur: { ...blur } } : {}), ...(quality ? { quality: { ...quality } } : {}), ...(erase ? { erase: structuredClone(erase) } : {}) };
  });
}

export function processingNote(c: Clip): string | null {
  if (!c.smooth && !c.motionBlur && !qualityOn(c.quality) && !(c.kind === 'video' && eraseOf(c))) return null;
  if (!processedUpToDate(c)) return c.processed ? 'Settings changed: apply to update the clip' : null;
  if (!smoothCurrent(c)) return 'The clip is slower than when it was smoothed: update it for the smoothest result';
  return null;
}
