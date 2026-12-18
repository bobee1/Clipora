/** Auto reframe: change the canvas shape and keep each clip's subject in view. */
import { clearReframe, clipById, matteIndex, reframeClip, setRatio, sourceTime, type Clip, type Ratio, type ReframeSpeed, type SubjectSample } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, toast } from './editor';
import { getMedia } from '../media/library';
import { closeVideo, openVideo } from '../media/derive';
import { seekExact } from '../export/encode';
import { SubjectFinder } from '../engine/subject';

interface ReframeJob {
  phase: 'idle' | 'working';
  progress: number;
  /** Clips being worked on. */
  clipIds: string[];
}
export const reframeJob = createStore<ReframeJob>({ phase: 'idle', progress: 0, clipIds: [] });
export const useReframeJob = <T,>(sel: (s: ReframeJob) => T) => useStore(reframeJob, sel);

let stopped = false;
export function stopReframe(): void {
  stopped = true;
}

/** Seconds between the frames that are looked at. */
const STEP = 0.2;

export function canReframe(c: Clip): boolean {
  return (c.kind === 'video' || c.kind === 'image') && !!getMedia(c.mediaId);
}

async function analyse(c: Clip, done: (share: number) => void): Promise<{ samples: SubjectSample[]; w: number; h: number } | null> {
  const m = getMedia(c.mediaId)!;
  const finder = new SubjectFinder(c.mediaId, c.crop);
  if (c.kind === 'image') {
    if (!m.image) return null;
    const s = await finder.find(m.image, m.image.width, m.image.height, 0);
    done(1);
    return { samples: [{ t: 0, x: s.x, y: s.y }], w: m.image.width, h: m.image.height };
  }
  const v = await openVideo(m.url);
  try {
    const times: number[] = [];
    for (let t = 0; t < c.duration - 1e-3; t += STEP) times.push(t);
    times.push(c.duration);
    const samples: SubjectSample[] = [];
    for (let i = 0; i < times.length; i++) {
      if (stopped) return null;
      const lt = times[i]!;
      const src = Math.min(Math.max(0, sourceTime(c, c.start + Math.min(lt, c.duration - 1e-3))), Math.max(0, v.duration - 0.001));
      await seekExact(v, src);
      const s = await finder.find(v, v.videoWidth, v.videoHeight, matteIndex(src, true));
      samples.push({ t: lt, x: s.x, y: s.y });
      done((i + 1) / times.length);
    }
    return { samples, w: v.videoWidth, h: v.videoHeight };
  } finally {
    closeVideo(v);
  }
}

/** Changes the canvas to `ratio` and reframes the clip, or every video and photo clip. */
export async function autoReframe(clipId: string, ratio: Ratio, speed: ReframeSpeed, all: boolean): Promise<void> {
  if (reframeJob.get().phase === 'working') return;
  const p = editor.get().project;
  const targets = (all ? p.clips.filter(canReframe) : [clipById(p, clipId)].filter((c): c is Clip => !!c && canReframe(c))).map((c) => structuredClone(c));
  if (!targets.length) return;
  stopped = false;
  reframeJob.set({ phase: 'working', progress: 0, clipIds: targets.map((c) => c.id) });
  try {
    const found: { id: string; samples: SubjectSample[]; w: number; h: number }[] = [];
    for (let k = 0; k < targets.length; k++) {
      const c = targets[k]!;
      const r = await analyse(c, (f) => reframeJob.set({ progress: (k + f) / targets.length }));
      if (stopped) return;
      if (r) found.push({ id: c.id, ...r });
    }
    edit((d) => {
      setRatio(d, ratio);
      for (const f of found) {
        const c = clipById(d, f.id);
        if (c) reframeClip(d, c, f.samples, f.w, f.h, speed);
      }
    });
    toast(found.length > 1 ? `Reframed ${found.length} clips` : 'Reframed');
  } catch (e) {
    toast('Could not reframe: ' + (e as Error).message, 5000);
  } finally {
    reframeJob.set({ phase: 'idle', progress: 0, clipIds: [] });
  }
}

export function removeReframe(clipId: string): void {
  edit((d) => {
    const c = clipById(d, clipId);
    return c ? clearReframe(c) : false;
  });
}

/**
 * Where the subject is in part of a video file, from source time `from` to `to`, as a path in seconds from `from`
 * (for a clip that starts there at normal speed). Used to reframe clips that are not on the timeline yet.
 */
export async function subjectPath(mediaId: string, from: number, to: number, done: (share: number) => void = () => {}, step = STEP): Promise<{ samples: SubjectSample[]; w: number; h: number } | null> {
  const m = getMedia(mediaId);
  if (!m) return null;
  const finder = new SubjectFinder(mediaId, undefined);
  const v = await openVideo(m.url);
  try {
    const times: number[] = [];
    for (let t = 0; t < to - from - 1e-3; t += step) times.push(t);
    times.push(to - from);
    const samples: SubjectSample[] = [];
    for (let i = 0; i < times.length; i++) {
      const src = Math.min(Math.max(0, from + Math.min(times[i]!, to - from - 1e-3)), Math.max(0, v.duration - 0.001));
      await seekExact(v, src);
      const s = await finder.find(v, v.videoWidth, v.videoHeight, matteIndex(src, true));
      samples.push({ t: times[i]!, x: s.x, y: s.y });
      done((i + 1) / times.length);
    }
    return { samples, w: v.videoWidth, h: v.videoHeight };
  } finally {
    closeVideo(v);
  }
}
