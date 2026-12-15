/**
 * Remove background: turning it on for a clip, its settings, and working out the person matte for the part of the
 * source the clip uses. The work runs one clip at a time and can be stopped; what's done is kept.
 */
import { clipById, clipEnd, matteRange, MATTE_FPS, setCutout, setCutoutValue, setStrokeColor, sourceTime, type Clip } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { bumpMedia, edit, editor, toast } from './editor';
import { getMedia } from '../media/library';
import { closeVideo, openVideo } from '../media/derive';
import { seekExact } from '../export/encode';
import { segment } from '../engine/segment';
import { isMatteLoading, missingFrames, putMatteFrame, saveMatte } from '../engine/mattes';

interface CutoutJob {
  phase: 'idle' | 'working';
  progress: number;
  clipId: string | null;
}
export const cutoutJob = createStore<CutoutJob>({ phase: 'idle', progress: 0, clipId: null });
export const useCutoutJob = <T,>(sel: (s: CutoutJob) => T) => useStore(cutoutJob, sel);

let stopped = false;
const waiting: string[] = [];

export function stopCutout(): void {
  stopped = true;
  waiting.length = 0;
}

/** Frame indexes the clip still needs, or null for a clip that can't have a matte. */
export function cutoutMissing(c: Clip): number[] | null {
  if (!c.mediaId || (c.kind !== 'video' && c.kind !== 'image')) return null;
  const m = getMedia(c.mediaId);
  if (!m) return null;
  if (c.kind === 'image') return missingFrames(c.mediaId, 0, 0, false);
  const last = Math.max(0, Math.floor((m.asset.duration - 1e-3) * MATTE_FPS));
  const [from, to] = matteRange(c, sourceTime(c, clipEnd(c)));
  return missingFrames(c.mediaId, Math.min(from, last), Math.min(to, last), true);
}

/** Whether the clip's matte is still being read from storage. */
export function cutoutLoading(c: Clip): boolean {
  return !!c.mediaId && isMatteLoading(c.mediaId);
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

/** Works out the clip's missing matte frames. A second call while one runs waits its turn. */
export async function processCutout(clipId: string): Promise<void> {
  if (cutoutJob.get().phase === 'working') {
    if (cutoutJob.get().clipId !== clipId && !waiting.includes(clipId)) waiting.push(clipId);
    return;
  }
  stopped = false;
  try {
    await runOne(clipId);
  } finally {
    cutoutJob.set({ phase: 'idle', progress: 0, clipId: null });
  }
  const next = waiting.shift();
  if (next) await processCutout(next);
}

async function runOne(clipId: string): Promise<void> {
  const c = clipById(editor.get().project, clipId);
  if (!c?.cutout || !c.mediaId) return;
  const mediaId = c.mediaId;
  const m = getMedia(mediaId);
  if (!m) return;
  const todo = cutoutMissing(c) ?? [];
  if (!todo.length) return;
  cutoutJob.set({ phase: 'working', progress: 0, clipId });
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
    toast('Could not remove the background: ' + (e as Error).message, 5000);
  }
  await saveMatte(mediaId);
  bumpMedia();
}
