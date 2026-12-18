/**
 * Long video to shorts: looks through a long video (its sound and how much the picture moves), plans shorts from its
 * liveliest moments, and makes each one a new project, reframed to the shape asked for. A plan can also be added to
 * the end of the open project instead.
 */
import {
  SHORT_STEP,
  addClip,
  createClip,
  createProject,
  findCuts,
  frameDistance,
  frameSignature,
  planShorts,
  projectDuration,
  reframeClip,
  type FrameSig,
  type Project,
  type Ratio,
  type ShortPlan,
  type ShortSignals,
} from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, toast } from './editor';
import { openProject, saveNow, thumbnailAsync } from './actions';
import * as db from '../storage/db';
import { allMedia, getMedia, type RuntimeMedia } from '../media/library';
import { closeVideo, openVideo } from '../media/derive';
import { seekExact } from '../export/encode';
import { subjectPath } from './reframeActions';

/** Shortest video worth making shorts from, in seconds. */
export const SHORTS_MIN_SOURCE = 20;

export interface ShortResult {
  plan: ShortPlan;
  /** The new project made for it. */
  projectId: string | null;
  name: string;
}

interface ShortsJob {
  phase: 'idle' | 'working' | 'done';
  progress: number;
  label: string;
  mediaId: string | null;
  results: ShortResult[];
  /** Why nothing could be made, when that happens. */
  why: string | null;
}

export const shortsJob = createStore<ShortsJob>({ phase: 'idle', progress: 0, label: '', mediaId: null, results: [], why: null });
export const useShorts = <T,>(sel: (s: ShortsJob) => T) => useStore(shortsJob, sel);

let stopped = false;
export function stopShorts(): void {
  stopped = true;
}

/** Videos in this project long enough to make shorts from. */
export function shortsSources(): RuntimeMedia[] {
  return allMedia().filter((m) => m.asset.kind === 'video' && !m.asset.derived && m.asset.duration >= SHORTS_MIN_SOURCE);
}

const signalCache = new Map<string, ShortSignals>();

async function waitForSound(m: RuntimeMedia): Promise<AudioBuffer | null> {
  for (let i = 0; i < 600 && m.audioState === 'loading'; i++) await new Promise((r) => setTimeout(r, 100));
  return m.audio ?? null;
}

/** Loudness every SHORT_STEP seconds, in dB. */
function loudnessOf(buf: AudioBuffer | null, duration: number): number[] {
  const n = Math.ceil(duration / SHORT_STEP);
  if (!buf) return new Array(n).fill(-90);
  const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  const per = Math.round(buf.sampleRate * SHORT_STEP);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    let s = 0, k = 0;
    for (let j = i * per; j < Math.min((i + 1) * per, buf.length); j++) {
      let v = 0;
      for (const ch of chans) v += ch[j]!;
      v /= chans.length;
      s += v * v;
      k++;
    }
    out.push(k ? Math.max(-90, 10 * Math.log10(s / k + 1e-12)) : -90);
  }
  return out;
}

/** Sound and picture measured through the whole video (kept, so a second plan with other settings is quick). */
async function signalsOf(m: RuntimeMedia, progress: (f: number) => void): Promise<ShortSignals | null> {
  const have = signalCache.get(m.asset.id);
  if (have) return have;
  const duration = m.asset.duration;
  const loud = loudnessOf(await waitForSound(m), duration);
  // Videos over a minute are looked at twice a second (once over ten minutes), shorter ones four times; movement
  // is spread back over the steps.
  const every = duration > 600 ? 4 : duration > 60 ? 2 : 1;
  const look = SHORT_STEP * every;
  const v = await openVideo(m.url);
  const sigs: FrameSig[] = [];
  try {
    const cv = new OffscreenCanvas(64, 36);
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    const n = Math.max(2, Math.ceil(duration / look));
    for (let i = 0; i < n; i++) {
      if (stopped) return null;
      await seekExact(v, Math.min((i + 0.5) * look, v.duration - 0.001));
      ctx.drawImage(v, 0, 0, 64, 36);
      sigs.push(frameSignature(ctx.getImageData(0, 0, 64, 36).data, 64, 36));
      progress((i + 1) / n);
    }
  } finally {
    closeVideo(v);
  }
  const d = sigs.slice(1).map((s, i) => frameDistance(sigs[i]!, s));
  const motion: number[] = [];
  for (let i = 0; i < loud.length; i++) motion.push(d[Math.min(d.length - 1, Math.max(0, Math.floor(i / every) - 1))] ?? 0);
  const cuts = findCuts(d, { threshold: 0.25, minGap: 2, window: 5 }).map((i) => Math.round((i + 1) * look * 1000) / 1000);
  const s = { loud, motion, cuts };
  signalCache.set(m.asset.id, s);
  return s;
}

/** The clips of one short, laid end to end from the start of a project's main track. */
function piecesInto(p: Project, mediaId: string, plan: ShortPlan, at: number): string[] {
  const ids: string[] = [];
  let t = at;
  for (const piece of plan.pieces) {
    const c = createClip('video', { name: getMedia(mediaId)?.asset.name ?? 'Clip', mediaId, duration: piece.to - piece.from, inPoint: piece.from });
    addClip(p, c, { at: t, toMain: true });
    ids.push(c.id);
    t += piece.to - piece.from;
  }
  return ids;
}

export interface ShortsChoice {
  mediaId: string;
  length: number;
  count: number;
  ratio: Ratio;
  /** Follow the subject when the shape changes, rather than keeping the middle. */
  reframe: boolean;
}

/** Finds the moments, plans the shorts and makes each a new project. */
export async function makeShorts(o: ShortsChoice): Promise<ShortResult[]> {
  if (shortsJob.get().phase === 'working') return [];
  const m = getMedia(o.mediaId);
  if (!m) return [];
  stopped = false;
  shortsJob.set({ phase: 'working', progress: 0, label: 'Looking through the video', mediaId: o.mediaId, results: [], why: null });
  try {
    const sig = await signalsOf(m, (f) => shortsJob.set({ progress: f * 0.6 }));
    if (!sig || stopped) {
      shortsJob.set({ phase: 'idle', progress: 0, label: '' });
      return [];
    }
    const plans = planShorts(sig, m.asset.duration, { length: o.length, count: o.count });
    if (!plans.length) {
      shortsJob.set({ phase: 'done', progress: 1, why: `The video is too short for a ${o.length} s short. Try a shorter length.` });
      return [];
    }
    const results: ShortResult[] = [];
    const base = m.asset.name.replace(/\.[^.]+$/, '');
    const sameShape = Math.abs(m.asset.width / m.asset.height - ratioOf(o.ratio)) < 0.01;
    for (let k = 0; k < plans.length; k++) {
      const plan = plans[k]!;
      const name = `${base} short ${k + 1}`;
      shortsJob.set({ label: plans.length > 1 ? `Making short ${k + 1} of ${plans.length}` : 'Making the short' });
      const p = createProject(name, o.ratio);
      p.fps = editor.get().project.fps;
      const ids = piecesInto(p, o.mediaId, plan, 0);
      if (!sameShape) {
        for (let i = 0; i < ids.length; i++) {
          if (stopped) break;
          const c = p.clips.find((x) => x.id === ids[i])!;
          const piece = plan.pieces[i]!;
          const share = (f: number) => shortsJob.set({ progress: 0.6 + (0.4 * (k + (i + f) / ids.length)) / plans.length });
          if (o.reframe) {
            // the path is smoothed afterwards, so a look every 0.4 s is enough here
            const path = await subjectPath(o.mediaId, piece.from, piece.to, share, 0.4).catch(() => null);
            if (path) reframeClip(p, c, path.samples, path.w, path.h, 'normal');
          } else {
            // keep the middle, filling the new shape
            reframeClip(p, c, [{ t: 0, x: 0.5, y: 0.5 }], m.asset.width, m.asset.height, 'normal');
          }
        }
      }
      if (stopped) break;
      p.updatedAt = Date.now();
      let projectId: string | null = null;
      try {
        await db.putProject({ id: p.id, project: p, thumb: await thumbnailAsync(p), updatedAt: p.updatedAt });
        await db.linkMedia([o.mediaId], p.id);
        projectId = p.id;
      } catch {
        projectId = null;
      }
      results.push({ plan, projectId, name });
      shortsJob.set({ results: [...results], progress: 0.6 + (0.4 * (k + 1)) / plans.length });
    }
    shortsJob.set({ phase: 'done', progress: 1, label: '' });
    if (results.length) toast(results.length > 1 ? `Made ${results.length} shorts. Open one to edit it.` : 'Made a short. Open it to edit it.');
    return results;
  } catch (e) {
    shortsJob.set({ phase: 'done', progress: 0, label: '', why: 'Could not look through the video: ' + (e as Error).message });
    return [];
  }
}

function ratioOf(r: Ratio): number {
  const [a, b] = r.split(':').map(Number) as [number, number];
  return a / b;
}

/** Opens a short's project (the one open now is saved first). */
export async function openShort(projectId: string): Promise<void> {
  await saveNow();
  await openProject(projectId);
}

/** Puts a short's moments at the end of the open project's main track, as one undo step. */
export function addShortHere(r: ShortResult, mediaId: string): void {
  if (!getMedia(mediaId)) return;
  let ids: string[] = [];
  edit((p) => {
    ids = piecesInto(p, mediaId, r.plan, projectDuration(p));
  });
  editor.set({ selection: ids });
  toast(`Added ${r.plan.pieces.length} moments to the end of this project.`);
}

/** Starts again with other settings. */
export function resetShorts(): void {
  shortsJob.set({ phase: 'idle', progress: 0, label: '', results: [], why: null });
}
