/**
 * Split scenes: finds where a video clip cuts from one shot to the next and splits the clip there, as one undo step.
 * The clip is looked at a few times a second first; each big change found is then looked at frame by frame, so the
 * split lands exactly on the first frame of the new shot.
 */
import { clipById, clipEnd, findCuts, frameDistance, frameSignature, minDuration, sourceTime, splitClip, type FrameSig } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, toast } from './editor';
import { getMedia } from '../media/library';
import { closeVideo, openVideo } from '../media/derive';
import { seekExact } from '../export/encode';

interface Job {
  phase: 'idle' | 'working';
  progress: number;
  clipId: string | null;
}
export const sceneJob = createStore<Job>({ phase: 'idle', progress: 0, clipId: null });
export const useSceneJob = <T,>(sel: (s: Job) => T) => useStore(sceneJob, sel);
let stop = false;
export function stopScenes(): void {
  stop = true;
}

const COARSE = 8;

/** Finds the scene changes in a video clip and splits it at each. Returns the number of splits. */
export async function splitScenes(clipId: string): Promise<number> {
  const c = clipById(editor.get().project, clipId);
  if (!c || c.kind !== 'video' || !c.mediaId || sceneJob.get().phase === 'working') return 0;
  const m = getMedia(c.mediaId);
  if (!m) return 0;
  stop = false;
  sceneJob.set({ phase: 'working', progress: 0, clipId });
  const v = await openVideo(m.url).catch((e: Error) => {
    toast('Could not open the video: ' + e.message, 5000);
    return null;
  });
  if (!v) {
    sceneJob.set({ phase: 'idle', progress: 0, clipId: null });
    return 0;
  }
  const fps = editor.get().project.fps;
  const frame = 1 / fps;
  const cuts: number[] = [];
  try {
    const cv = new OffscreenCanvas(64, 36);
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    const sig = async (t: number): Promise<FrameSig> => {
      await seekExact(v, Math.max(0, Math.min(sourceTime(c, t), v.duration - 0.001)));
      ctx.drawImage(v, 0, 0, 64, 36);
      return frameSignature(ctx.getImageData(0, 0, 64, 36).data, 64, 36);
    };
    // Frame k of the clip shows timeline time start + (k + 0.5) / fps.
    const frames = Math.max(1, Math.round(c.duration * fps));
    const at = (k: number) => c.start + (k + 0.5) * frame;
    const every = Math.max(1, Math.round(fps / COARSE));
    const ks: number[] = [];
    for (let k = 0; k < frames; k += every) ks.push(k);
    if (ks[ks.length - 1] !== frames - 1) ks.push(frames - 1);
    const sigs: FrameSig[] = [];
    for (let i = 0; i < ks.length; i++) {
      if (stop) break;
      sigs.push(await sig(at(ks[i]!)));
      sceneJob.set({ progress: ((i + 1) / ks.length) * 0.85 });
    }
    if (!stop) {
      const d = sigs.slice(1).map((s, i) => frameDistance(sigs[i]!, s));
      const found = findCuts(d, { threshold: 0.25, minGap: 2, window: 5 });
      for (let n = 0; n < found.length; n++) {
        if (stop) break;
        const i = found[n]!;
        // Look frame by frame between the two samples for the one big step.
        let best = -1, bestK = ks[i + 1]!;
        let prev = sigs[i]!;
        for (let k = ks[i]! + 1; k <= ks[i + 1]!; k++) {
          const s = k === ks[i + 1] ? sigs[i + 1]! : await sig(at(k));
          const dd = frameDistance(prev, s);
          if (dd > best) {
            best = dd;
            bestK = k;
          }
          prev = s;
        }
        if (best >= 0.25) cuts.push(c.start + bestK * frame);
        sceneJob.set({ progress: 0.85 + ((n + 1) / found.length) * 0.15 });
      }
    }
  } catch (e) {
    toast('Could not look through the video: ' + (e as Error).message, 5000);
    return 0;
  } finally {
    closeVideo(v);
    sceneJob.set({ phase: 'idle', progress: 0, clipId: null });
  }
  if (stop) {
    toast('Stopped; the clip was not split');
    return 0;
  }
  if (!cuts.length) {
    toast('No scene changes found in this clip');
    return 0;
  }
  let made = 0;
  const ids: string[] = [clipId];
  edit((d) => {
    let id = clipId;
    const min = minDuration(d);
    for (const t of cuts) {
      const cur = clipById(d, id);
      if (!cur || t <= cur.start + min || t >= clipEnd(cur) - min) continue;
      const right = splitClip(d, id, t);
      if (!right) continue;
      made++;
      id = right.id;
      ids.push(id);
    }
    if (!made) return false;
  });
  if (made) {
    editor.set({ selection: ids });
    toast(`Split into ${made + 1} scenes`);
  } else toast('No scene changes found in this clip');
  return made;
}
