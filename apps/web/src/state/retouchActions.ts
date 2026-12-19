/**
 * Retouch: its amounts and presets, and finding the faces for the part of the source the clip uses. Faces are found
 * on the device, one clip at a time; the work can be stopped and what's done is kept.
 */
import { applyMakeupLook, makeupActive, setMakeup, setMakeupColor, type MakeupPart, applyRetouchPreset, canRetouch, clearRetouch, clipById, clipEnd, faceRange, FACE_FPS, needsFaces, setRetouch, sourceTime, type Clip, type Project, type RetouchKey } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { bumpMedia, edit, editor, toast } from './editor';
import { getMedia } from '../media/library';
import { closeVideo, openVideo } from '../media/derive';
import { seekExact } from '../export/encode';
import { faceFinderFailed, findFaces, isFacesLoading, missingFaceFrames, putFaceFrame, saveFaces } from '../engine/faces';

interface FaceJob {
  phase: 'idle' | 'working';
  progress: number;
  clipId: string | null;
}
export const faceJob = createStore<FaceJob>({ phase: 'idle', progress: 0, clipId: null });
export const useFaceJob = <T,>(sel: (s: FaceJob) => T) => useStore(faceJob, sel);

let stopped = false;
/** Clips whose face finding was stopped by hand: not started again by itself until asked. */
const held = new Set<string>();
const waiting: string[] = [];

export function stopFaces(): void {
  stopped = true;
  waiting.length = 0;
  const id = faceJob.get().clipId;
  if (id) held.add(id);
}

/** Face frames the clip still needs, or null for a clip that can't have faces. */
export function facesMissing(c: Clip): number[] | null {
  if (!c.mediaId || !canRetouch(c)) return null;
  const m = getMedia(c.mediaId);
  if (!m) return null;
  if (c.kind === 'image') return missingFaceFrames(c.mediaId, 0, 0, false);
  const last = Math.max(0, Math.floor((m.asset.duration - 1e-3) * FACE_FPS));
  const [from, to] = faceRange(c, sourceTime(c, clipEnd(c)));
  return missingFaceFrames(c.mediaId, Math.min(from, last), Math.min(to, last), true);
}

export function facesLoading(c: Clip): boolean {
  return !!c.mediaId && isFacesLoading(c.mediaId);
}

/** Whether the clip's face tools are set but its faces still need finding, and nothing stops that starting. */
export function shouldFindFaces(c: Clip): boolean {
  return (needsFaces(c.retouch) || makeupActive(c.makeup)) && !held.has(c.id) && !faceFinderFailed() && !facesLoading(c) && (facesMissing(c)?.length ?? 0) > 0;
}

export function setRetouchValue(d: Project, clipId: string, key: RetouchKey, v: number): boolean {
  const c = clipById(d, clipId);
  return c ? setRetouch(c, key, v) : false;
}

export function useRetouchPreset(clipId: string, id: string | null): void {
  edit((d) => {
    const c = clipById(d, clipId);
    if (!c) return false;
    return id ? applyRetouchPreset(c, id) : clearRetouch(c);
  });
}

/** Gives every video and photo clip this clip's retouch. */
export function retouchAll(clipId: string): void {
  let n = 0;
  edit((d) => {
    const src = clipById(d, clipId);
    if (!src) return false;
    for (const c of d.clips) {
      if (c.id === src.id || !canRetouch(c)) continue;
      if (src.retouch) c.retouch = { ...src.retouch };
      else delete c.retouch;
      if (src.makeup) c.makeup = JSON.parse(JSON.stringify(src.makeup));
      else delete c.makeup;
      n++;
    }
    return n > 0;
  });
  toast(n ? `Retouch put on ${n} more clip${n === 1 ? '' : 's'}` : 'No other video or photo clips');
}

/** Finds the clip's missing faces. A second call while one runs waits its turn. */
export async function processFaces(clipId: string): Promise<void> {
  held.delete(clipId);
  if (faceJob.get().phase === 'working') {
    if (faceJob.get().clipId !== clipId && !waiting.includes(clipId)) waiting.push(clipId);
    return;
  }
  stopped = false;
  try {
    await runOne(clipId);
  } finally {
    faceJob.set({ phase: 'idle', progress: 0, clipId: null });
  }
  const next = waiting.shift();
  if (next) await processFaces(next);
}

async function runOne(clipId: string): Promise<void> {
  const c = clipById(editor.get().project, clipId);
  if (!c?.mediaId) return;
  const mediaId = c.mediaId;
  const m = getMedia(mediaId);
  if (!m) return;
  const todo = facesMissing(c) ?? [];
  if (!todo.length) return;
  faceJob.set({ phase: 'working', progress: 0, clipId });
  try {
    if (c.kind === 'image') {
      if (!m.image) throw new Error('The photo is not loaded yet');
      putFaceFrame(mediaId, 0, await findFaces(m.image, m.image.width, m.image.height, true), false);
    } else {
      const v = await openVideo(m.url);
      try {
        let last = performance.now();
        let prev = -2;
        for (let k = 0; k < todo.length; k++) {
          if (stopped) break;
          const i = todo[k]!;
          await seekExact(v, Math.min(i / FACE_FPS, Math.max(0, v.duration - 0.001)));
          putFaceFrame(mediaId, i, await findFaces(v, v.videoWidth, v.videoHeight, i !== prev + 1), true);
          prev = i;
          faceJob.set({ progress: (k + 1) / todo.length });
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
    toast('Could not find the faces: ' + (e as Error).message, 5000);
  }
  await saveFaces(mediaId);
  bumpMedia();
}

export function setMakeupValue(d: Project, clipId: string, part: MakeupPart, v: number): boolean {
  const c = clipById(d, clipId);
  return c ? setMakeup(c, part, v) : false;
}

export function setMakeupColour(clipId: string, part: MakeupPart, color: string): void {
  edit((d) => {
    const c = clipById(d, clipId);
    return c ? setMakeupColor(c, part, color) : false;
  });
}

export function useMakeupLook(clipId: string, id: string | null): void {
  edit((d) => {
    const c = clipById(d, clipId);
    return c ? applyMakeupLook(c, id) : false;
  });
}
