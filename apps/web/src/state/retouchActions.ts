/**
 * Retouch: its amounts and presets, and finding the faces and the body for the part of the source the clip uses.
 * Both are found on the device, one clip at a time; the work can be stopped and what's done is kept.
 */
import { applyMakeupLook, makeupActive, setMakeup, setMakeupColor, type MakeupPart, applyPersonPreset, applyRetouchPreset, canRetouch, clearPersonRetouch, clearRetouch, clipById, clipEnd, clipNeedsBody, clipNeedsFaces, faceRange, FACE_FPS, setPersonRetouch, setRetouch, sourceTime, type Clip, type Project, type RetouchKey } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { bumpMedia, edit, editor, toast } from './editor';
import { getMedia } from '../media/library';
import { closeVideo, openVideo } from '../media/derive';
import { seekExact } from '../export/encode';
import { faceFinderFailed, facesAt, findFaces, isFacesLoading, missingFaceFrames, putFaceFrame, saveFaces } from '../engine/faces';
import { bodyFinderFailed, findBodies, findBody, isBodyLoading, missingBodyFrames, putBodyFrame, saveBodies } from '../engine/poses';

interface FaceJob {
  phase: 'idle' | 'working';
  progress: number;
  clipId: string | null;
  /** What is being looked for: faces, the body, or both. */
  what: 'faces' | 'body' | 'both';
}
export const faceJob = createStore<FaceJob>({ phase: 'idle', progress: 0, clipId: null, what: 'faces' });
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

/** Whether the clip's people are looked for one by one: asked for with Find people, or someone has their own. */
export function lookForEveryone(c: Clip): boolean {
  return peopleWanted.has(c.id) || !!c.retouchPeople;
}

/** Face frames the clip still needs, or null for a clip that can't have faces. With `deep`, frames not yet looked
 * at for everyone in them. */
export function facesMissing(c: Clip, deep = lookForEveryone(c)): number[] | null {
  if (!c.mediaId || !canRetouch(c)) return null;
  const m = getMedia(c.mediaId);
  if (!m) return null;
  if (c.kind === 'image') return missingFaceFrames(c.mediaId, 0, 0, false, deep);
  const last = Math.max(0, Math.floor((m.asset.duration - 1e-3) * FACE_FPS));
  const [from, to] = faceRange(c, sourceTime(c, clipEnd(c)));
  return missingFaceFrames(c.mediaId, Math.min(from, last), Math.min(to, last), true, deep);
}

/** Body frames the clip still needs, or null for a clip that can't have one. */
export function bodyMissing(c: Clip, deep = lookForEveryone(c)): number[] | null {
  if (!c.mediaId || !canRetouch(c)) return null;
  const m = getMedia(c.mediaId);
  if (!m) return null;
  if (c.kind === 'image') return missingBodyFrames(c.mediaId, 0, 0, false, deep);
  const last = Math.max(0, Math.floor((m.asset.duration - 1e-3) * FACE_FPS));
  const [from, to] = faceRange(c, sourceTime(c, clipEnd(c)));
  return missingBodyFrames(c.mediaId, Math.min(from, last), Math.min(to, last), true, deep);
}

export function facesLoading(c: Clip): boolean {
  return !!c.mediaId && (isFacesLoading(c.mediaId) || isBodyLoading(c.mediaId));
}

/** Clips whose people were asked for (Find people), so their faces are found though no face tool is set. */
const peopleWanted = new Set<string>();

/** Finds the faces in a clip so its people can be retouched one at a time. */
export function findPeople(clipId: string): void {
  peopleWanted.add(clipId);
  void processFaces(clipId);
}

// Looking for everyone, bodies are looked for round each face, so finding them finds the faces too.
const wantsFaces = (c: Clip) => (clipNeedsFaces(c) || makeupActive(c.makeup) || (lookForEveryone(c) && clipNeedsBody(c)) || peopleWanted.has(c.id)) && !faceFinderFailed() && (facesMissing(c)?.length ?? 0) > 0;
const wantsBody = (c: Clip) => clipNeedsBody(c) && !bodyFinderFailed() && (bodyMissing(c)?.length ?? 0) > 0;

/** Whether the clip's face or body tools are set but still need finding, and nothing stops that starting. */
export function shouldFindFaces(c: Clip): boolean {
  return !held.has(c.id) && !facesLoading(c) && (wantsFaces(c) || wantsBody(c));
}

/** How many frames still need looking at for the tools set, faces and body counted once each. */
export function stillToFind(c: Clip): number {
  return (wantsFaces(c) ? (facesMissing(c)?.length ?? 0) : 0) + (wantsBody(c) ? (bodyMissing(c)?.length ?? 0) : 0);
}

export function setRetouchValue(d: Project, clipId: string, key: RetouchKey, v: number): boolean {
  const c = clipById(d, clipId);
  return c ? setRetouch(c, key, v) : false;
}

/** A look for everyone (person null) or for one person; id null is None. For everyone None clears the retouch. */
export function useRetouchPreset(clipId: string, id: string | null, person: number | null = null): void {
  edit((d) => {
    const c = clipById(d, clipId);
    if (!c) return false;
    if (person) return applyPersonPreset(c, person, id);
    return id ? applyRetouchPreset(c, id) : clearRetouch(c);
  });
}

/** One amount for one person, who then has their own amounts. */
export function setPersonValue(d: Project, clipId: string, person: number, key: RetouchKey, v: number): boolean {
  const c = clipById(d, clipId);
  return c ? setPersonRetouch(c, person, key, v) : false;
}

/** A person goes back to the same amounts as everyone. */
export function samePersonAsEveryone(clipId: string, person: number): void {
  edit((d) => {
    const c = clipById(d, clipId);
    return c ? clearPersonRetouch(c, person) : false;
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
    faceJob.set({ phase: 'idle', progress: 0, clipId: null, what: 'faces' });
  }
  const next = waiting.shift();
  if (next) await processFaces(next);
}

const one = (b: Float32Array | null): Float32Array[] => (b ? [b] : []);

async function runOne(clipId: string): Promise<void> {
  const c = clipById(editor.get().project, clipId);
  if (!c?.mediaId) return;
  const mediaId = c.mediaId;
  const m = getMedia(mediaId);
  if (!m) return;
  const faceTodo = wantsFaces(c) ? (facesMissing(c) ?? []) : [];
  const bodyTodo = wantsBody(c) ? (bodyMissing(c) ?? []) : [];
  if (!faceTodo.length && !bodyTodo.length) return;
  const what = faceTodo.length && bodyTodo.length ? 'both' : faceTodo.length ? 'faces' : 'body';
  const deep = lookForEveryone(c);
  faceJob.set({ phase: 'working', progress: 0, clipId, what });
  let facesDone = false;
  let bodyDone = false;
  try {
    if (c.kind === 'image') {
      if (!m.image) throw new Error('The photo is not loaded yet');
      if (faceTodo.length) {
        putFaceFrame(mediaId, 0, await findFaces(m.image, m.image.width, m.image.height, true, deep), false, deep);
        facesDone = true;
        faceJob.set({ progress: bodyTodo.length ? 0.5 : 1 });
      }
      if (bodyTodo.length) {
        putBodyFrame(mediaId, 0, deep ? await findBodies(m.image, m.image.width, m.image.height, facesAt(mediaId, 0, false), true) : one(await findBody(m.image, m.image.width, m.image.height, true)), false, deep);
        bodyDone = true;
      }
    } else {
      const v = await openVideo(m.url);
      try {
        const faceSet = new Set(faceTodo);
        const bodySet = new Set(bodyTodo);
        const all = [...new Set([...faceTodo, ...bodyTodo])].sort((a, b) => a - b);
        let last = performance.now();
        let prevF = -2;
        let prevB = -2;
        for (let k = 0; k < all.length; k++) {
          if (stopped) break;
          const i = all[k]!;
          await seekExact(v, Math.min(i / FACE_FPS, Math.max(0, v.duration - 0.001)));
          if (faceSet.has(i)) {
            putFaceFrame(mediaId, i, await findFaces(v, v.videoWidth, v.videoHeight, i !== prevF + 1, deep), true, deep);
            prevF = i;
            facesDone = true;
          }
          if (bodySet.has(i)) {
            putBodyFrame(mediaId, i, deep ? await findBodies(v, v.videoWidth, v.videoHeight, facesAt(mediaId, i / FACE_FPS, true), i !== prevB + 1) : one(await findBody(v, v.videoWidth, v.videoHeight, i !== prevB + 1)), true, deep);
            prevB = i;
            bodyDone = true;
          }
          faceJob.set({ progress: (k + 1) / all.length });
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
    const which = what === 'body' ? 'the body' : what === 'both' ? 'the faces and body' : 'the faces';
    toast(`Could not find ${which}: ` + (e as Error).message, 5000);
  }
  if (facesDone) await saveFaces(mediaId);
  if (bodyDone) await saveBodies(mediaId);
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
