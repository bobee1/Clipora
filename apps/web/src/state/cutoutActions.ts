import { workerBase } from './modelSource';
/**
 * Remove background: turning it on for a clip, its settings, and working out the matte for the part of the source
 * the clip uses: the people, or with smart cutout the object picked by clicks, followed through a video from the
 * clicked frame. The work runs one clip at a time and can be stopped; what's done is kept.
 */
import {
  addCutoutPoint,
  clearCutoutPoints,
  clipById,
  clipEnd,
  followPrompt,
  hasObjectTarget,
  matteIndex,
  matteKey,
  matteRange,
  matteSpot,
  MATTE_FPS,
  needsPeopleMatte,
  setBackgroundBlur,
  objectFrameOrder,
  OBJECT_STEP,
  setCutout,
  setCutoutKeep,
  setCutoutValue,
  setStrokeColor,
  sourceTime,
  undoCutoutPoint,
  type Clip,
  type CutoutPoint,
  type MatteSpot,
} from '@clipora/core';
import { createStore, useStore } from './createStore';
import { bumpMedia, edit, editor, toast } from './editor';
import { getMedia } from '../media/library';
import { closeVideo, openVideo } from '../media/derive';
import { seekExact } from '../export/encode';
import { segment } from '../engine/segment';
import { isMatteLoading, matteFrame, missingFrames, putMatteFrame, saveMatte } from '../engine/mattes';
import { MATTE_SIDE, type MatteFrame } from '../engine/segment';
import type { ObjectIn, ObjectOut } from '../engine/objectWorker';
import { toolFailure } from '../platform/offline';

interface CutoutJob {
  phase: 'idle' | 'working';
  progress: number;
  clipId: string | null;
  /** What's happening, for an object: the model downloading, or finding it. */
  label?: string;
}
export const cutoutJob = createStore<CutoutJob>({ phase: 'idle', progress: 0, clipId: null });
export const useCutoutJob = <T,>(sel: (s: CutoutJob) => T) => useStore(cutoutJob, sel);

/** Smart cutout: whether clicks on the preview add to the object or take a part away. */
export const cutoutUi = createStore<{ keep: boolean }>({ keep: true });
export const useCutoutUi = <T,>(sel: (s: { keep: boolean }) => T) => useStore(cutoutUi, sel);

let stopped = false;
const waiting: string[] = [];
/** Clips whose clicks changed while their matte was being worked out, to start again once it stops. */
const again = new Set<string>();

/** Clips whose people finding for the blur was stopped by hand: not started again by itself until asked. */
const held = new Set<string>();

export function stopCutout(): void {
  const id = cutoutJob.get().clipId;
  if (id) held.add(id);
  stopped = true;
  waiting.length = 0;
  again.clear();
  cancelObject();
}

/** The name the clip's matte is kept under: its media for people, or its own for an object. */
export function cutoutKey(c: Clip): string {
  return matteKey(c.mediaId ?? '', c.cutout);
}

/** The matte frames from the clip's in point to the end of the source it uses, within the file. */
function frameRange(c: Clip, duration: number): [number, number] {
  const last = Math.max(0, Math.floor((duration - 1e-3) * MATTE_FPS));
  const [from, to] = matteRange(c, sourceTime(c, clipEnd(c)));
  return [Math.min(from, last), Math.min(to, last)];
}

/** Frame indexes the clip still needs, or null for a clip that can't have a matte. An object not picked yet needs none. */
export function cutoutMissing(c: Clip): number[] | null {
  if (!c.mediaId || (c.kind !== 'video' && c.kind !== 'image')) return null;
  const m = getMedia(c.mediaId);
  if (!m) return null;
  if (c.cutout?.target && !hasObjectTarget(c)) return [];
  const key = cutoutKey(c);
  if (c.kind === 'image') return missingFrames(key, 0, 0, false);
  const [from, to] = frameRange(c, m.asset.duration);
  return missingFrames(key, from, to, true, hasObjectTarget(c) ? OBJECT_STEP : 1);
}

/** People matte frames the clip still needs to blur its background, or null for a clip that can't have one. */
export function blurMissing(c: Clip): number[] | null {
  if (!c.mediaId || (c.kind !== 'video' && c.kind !== 'image')) return null;
  const m = getMedia(c.mediaId);
  if (!m) return null;
  if (c.kind === 'image') return missingFrames(c.mediaId, 0, 0, false);
  const [from, to] = frameRange(c, m.asset.duration);
  return missingFrames(c.mediaId, from, to, true);
}

/** Whether the clip's background blur is on but its people still need finding, and nothing stops that starting. */
export function shouldFindPeople(c: Clip): boolean {
  return (c.backgroundBlur ?? 0) > 0 && !c.cutout && !held.has(c.id) && !cutoutLoading(c) && (blurMissing(c)?.length ?? 0) > 0;
}

/** Sets the background blur; the people are found the first time it is turned up. */
export function setBlurBackground(d: Parameters<Parameters<typeof edit>[0]>[0], clipId: string, v: number): boolean {
  const c = clipById(d, clipId);
  return c ? setBackgroundBlur(c, v) : false;
}

/** Whether the clip's matte is still being read from storage. */
export function cutoutLoading(c: Clip): boolean {
  return !!c.mediaId && isMatteLoading(cutoutKey(c));
}

export function toggleCutout(clipId: string, on: boolean): void {
  edit((d) => {
    const c = clipById(d, clipId);
    return c ? setCutout(c, on) : false;
  });
  if (on) void processCutout(clipId);
  else if (cutoutJob.get().clipId === clipId) stopCutout();
}

export function setCutoutSetting(d: Parameters<Parameters<typeof edit>[0]>[0], clipId: string, key: 'feather' | 'edge' | 'strokeWidth', v: number): void {
  const c = clipById(d, clipId);
  if (c) setCutoutValue(c, key, v);
}

export function setCutoutStroke(clipId: string, color: string, width?: number): void {
  edit((d) => {
    const c = clipById(d, clipId);
    if (!c?.cutout) return false;
    setStrokeColor(c, color);
    if (width !== undefined) setCutoutValue(c, 'strokeWidth', width);
  });
}

/** Smart cutout: keep the people, or an object picked by clicks. */
export function setCutoutTarget(clipId: string, what: 'people' | 'object'): void {
  if (cutoutJob.get().clipId === clipId) stopCutout();
  edit((d) => {
    const c = clipById(d, clipId);
    return c ? setCutoutKeep(c, what) : false;
  });
  if (what === 'people') void processCutout(clipId);
}

/**
 * A click on the preview while picking an object: `x` and `y` are shares of the whole source picture, `t` the
 * project time. The object is found again from all the clicks so far.
 */
export function clickCutout(clipId: string, x: number, y: number, keep: boolean, t: number): boolean {
  let changed = false;
  edit((d) => {
    const c = clipById(d, clipId);
    if (!c) return false;
    changed = addCutoutPoint(c, x, y, keep, sourceTime(c, t));
    return changed;
  });
  if (changed) restart(clipId);
  return changed;
}

export function undoCutoutClick(clipId: string): void {
  edit((d) => {
    const c = clipById(d, clipId);
    return c ? undoCutoutPoint(c) : false;
  });
  restart(clipId);
}

export function clearCutoutClicks(clipId: string): void {
  edit((d) => {
    const c = clipById(d, clipId);
    return c ? clearCutoutPoints(c) : false;
  });
  if (cutoutJob.get().clipId === clipId) stopCutout();
}

/** Works the clip's matte out again from its current clicks, stopping a run that started from older ones. */
function restart(clipId: string): void {
  if (cutoutJob.get().phase === 'working' && cutoutJob.get().clipId === clipId) {
    stopped = true;
    cancelObject();
    again.add(clipId);
    return;
  }
  void processCutout(clipId);
}

/** Works out the clip's missing matte frames. A second call while one runs waits its turn. */
export async function processCutout(clipId: string): Promise<void> {
  held.delete(clipId);
  if (cutoutJob.get().phase === 'working') {
    if (cutoutJob.get().clipId !== clipId && !waiting.includes(clipId)) waiting.push(clipId);
    return;
  }
  stopped = false;
  try {
    await runOne(clipId);
  } finally {
    cutoutJob.set({ phase: 'idle', progress: 0, clipId: null, label: undefined });
  }
  if (again.delete(clipId)) return processCutout(clipId);
  const next = waiting.shift();
  if (next) await processCutout(next);
}

async function runOne(clipId: string): Promise<void> {
  const c = clipById(editor.get().project, clipId);
  if (!c?.mediaId) return;
  if (c.cutout?.target && hasObjectTarget(c)) await runObject(c);
  // The people matte: for Remove background with people, or to blur what's behind them.
  if (!needsPeopleMatte(c)) return;
  const mediaId = c.mediaId;
  const m = getMedia(mediaId);
  if (!m) return;
  const todo = blurMissing(c) ?? [];
  if (!todo.length) return;
  const removing = !!c.cutout && !c.cutout.target;
  cutoutJob.set({ phase: 'working', progress: 0, clipId, label: removing ? undefined : 'Finding the people' });
  try {
    if (c.kind === 'image') {
      if (!m.image) throw new Error('The photo is not loaded yet');
      putMatteFrame(mediaId, 0, await segment(m.image, m.image.width, m.image.height), false);
    } else {
      const v = await openVideo(m.url);
      try {
        let last = performance.now();
        for (let k = 0; k < todo.length; k++) {
          if (stopped) break;
          const i = todo[k]!;
          await seekExact(v, Math.min(i / MATTE_FPS, Math.max(0, v.duration - 0.001)));
          putMatteFrame(mediaId, i, await segment(v, v.videoWidth, v.videoHeight), true);
          cutoutJob.set({ progress: (k + 1) / todo.length });
          // Redraw now and then, so the cut shows up while the rest is worked out.
          if (performance.now() - last > 400) {
            last = performance.now();
            bumpMedia();
          }
        }
      } finally {
        closeVideo(v);
      }
    }
  } catch (e) {
    toast(toolFailure(removing ? 'Could not remove the background: ' : 'Could not find the people: ', (e as Error).message), 5000);
  }
  await saveMatte(mediaId);
  bumpMedia();
}

// ---------- smart cutout: the object model ----------

let objectWorker: Worker | null = null;
let objectRun = 0;
/** Ends the model's current request, if any, so the run waiting on it can stop. */
let cancelPending: (() => void) | null = null;

function cancelObject(): void {
  objectWorker?.postMessage({ type: 'cancel', id: objectRun } satisfies ObjectIn);
  cancelPending?.();
  cancelPending = null;
}

/** A prompt for the object model: clicks (shares of the picture) and maybe a box round the object. */
export interface ObjectPrompt {
  points: CutoutPoint[];
  box?: [number, number, number, number];
}

/** A picture drawn small enough for the model (it works at 1024 pixels), as RGBA pixels. */
function pixelsOf(src: CanvasImageSource, w: number, h: number): { w: number; h: number; data: Uint8ClampedArray } {
  const s = Math.min(1, 1024 / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * s));
  const ch = Math.max(1, Math.round(h * s));
  const cv = new OffscreenCanvas(cw, ch);
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(src, 0, 0, cw, ch);
  return { w: cw, h: ch, data: g.getImageData(0, 0, cw, ch).data };
}

/** Finds the object in a picture with the model worker. `frameKey` lets more clicks on the same frame skip reading it. */
function objectFromWorker(frameKey: string, src: CanvasImageSource, w: number, h: number, prompt: ObjectPrompt): Promise<MatteFrame> {
  if (!objectWorker) objectWorker = new Worker(new URL('../engine/objectWorker.ts', import.meta.url), { type: 'module' });
  const wk = objectWorker;
  const send = (withImage: boolean) => {
    const id = ++objectRun;
    const image = withImage ? pixelsOf(src, w, h) : undefined;
    const msg: ObjectIn = { type: 'run', id, base: workerBase(), frameKey, image, points: prompt.points, box: prompt.box, side: MATTE_SIDE };
    return new Promise<MatteFrame | 'missing'>((resolve, reject) => {
      const on = (ev: MessageEvent<ObjectOut>) => {
        const m = ev.data;
        if (m.id !== id) return;
        if (m.type === 'progress') {
          cutoutJob.set({ label: 'Getting the object finder ready', progress: m.progress });
          return;
        }
        wk.removeEventListener('message', on);
        cancelPending = null;
        if (m.type === 'done') resolve({ w: m.w, h: m.h, data: m.data });
        else if (m.type === 'missing') resolve('missing');
        else reject(new Error(m.message));
      };
      wk.addEventListener('message', on);
      cancelPending = () => {
        wk.removeEventListener('message', on);
        reject(new Error('Stopped'));
      };
      wk.postMessage(msg, image ? [image.data.buffer] : []);
    });
  };
  // The picture is sent only when the worker doesn't have this frame yet.
  return send(lastFrameKey !== frameKey).then((r) => {
    lastFrameKey = frameKey;
    return r === 'missing' ? (send(true) as Promise<MatteFrame>) : r;
  });
}
let lastFrameKey = '';

/** For tests: the object model can be swapped for a stand-in. */
export const objectModel = { run: objectFromWorker };

/** Works out an object's matte: the clicked frame from the clicks, then each next frame from the one before. */
async function runObject(c: Clip): Promise<void> {
  const mediaId = c.mediaId!;
  const m = getMedia(mediaId);
  const target = c.cutout!.target!;
  if (!m) return;
  const key = cutoutKey(c);
  const clipId = c.id;
  cutoutJob.set({ phase: 'working', progress: 0, clipId, label: 'Finding the object' });
  try {
    if (c.kind === 'image') {
      if (!m.image) throw new Error('The photo is not loaded yet');
      if (matteFrame(key, 0)) return;
      const f = await objectModel.run('img:' + mediaId, m.image, m.image.width, m.image.height, { points: target.points });
      if (stopped) return;
      putMatteFrame(key, 0, f, false);
      return;
    }
    const [from, to] = frameRange(c, m.asset.duration);
    const anchor = matteIndex(target.at, true);
    const { forward, back } = objectFrameOrder(anchor, from, to);
    const total = forward.length + back.length;
    let done = 0;
    const v = await openVideo(m.url);
    try {
      let last = performance.now();
      const pass = async (list: number[], start: MatteFrame | null) => {
        let prev = start;
        let spot: MatteSpot | null = prev ? matteSpot(prev.data, prev.w, prev.h) : null;
        for (const i of list) {
          if (stopped) return null;
          const have = matteFrame(key, i);
          let f = have;
          if (!f) {
            await seekExact(v, Math.min(i / MATTE_FPS, Math.max(0, v.duration - 0.001)));
            if (stopped) return null;
            let prompt: ObjectPrompt;
            if (i === anchor || !prev || !spot) prompt = { points: target.points };
            else {
              const p = followPrompt(spot, prev.data, prev.w, prev.h);
              prompt = { points: [{ x: p.point[0], y: p.point[1], keep: true }], box: p.box };
            }
            f = await objectModel.run(`${mediaId}@${i}`, v, v.videoWidth, v.videoHeight, prompt);
            if (stopped) return null;
            putMatteFrame(key, i, f, true);
          }
          const s = matteSpot(f.data, f.w, f.h);
          // When the object is lost on a frame (it left the picture or was covered), the next frame looks where it was.
          if (s) {
            spot = s;
            prev = f;
          }
          done++;
          cutoutJob.set({ progress: done / total, label: 'Finding the object' });
          if (performance.now() - last > 400 || i === anchor) {
            last = performance.now();
            bumpMedia();
          }
        }
        return matteFrame(key, list[0] ?? -1);
      };
      const first = await pass(forward, null);
      if (!stopped) await pass(back, first);
    } finally {
      closeVideo(v);
    }
  } catch (e) {
    if (!stopped) toast(toolFailure('Could not cut out the object: ', (e as Error).message), 5000);
  } finally {
    await saveMatte(key);
    bumpMedia();
  }
}

