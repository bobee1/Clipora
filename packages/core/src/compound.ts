import type { Clip, Id, Project, Track } from './types';
import { createClip, newTrack } from './project';
import { clone, uid } from './time';
import {
  clipById,
  clipEnd,
  clipsOnTrack,
  innerLength,
  magnetOn,
  mainTrack,
  minDuration,
  packMain,
  placeOnFreeTrack,
  removeEmptyTracks,
  splitClip,
  trackById,
} from './timeline';
import { visibleAt } from './transition';

const EPS = 1e-6;

/** Compound clips can sit inside each other this deep; deeper ones are not drawn. */
export const COMPOUND_DEPTH = 4;

/**
 * Why the selected clips can't become one compound clip, or null when they can: at least two clips, none on a locked
 * track, and on the main track a run with no unselected clip in between.
 */
export function compoundBlocker(p: Project, ids: Id[]): string | null {
  const locked = new Set(p.tracks.filter((t) => t.locked).map((t) => t.id));
  const picked = p.clips.filter((c) => ids.includes(c.id));
  if (picked.length < 2) return 'Select two or more clips to put them in one compound clip.';
  if (picked.some((c) => locked.has(c.trackId))) return 'One of the selected clips is on a locked track.';
  const main = mainTrack(p).id;
  const onMain = picked.filter((c) => c.trackId === main);
  if (onMain.length) {
    const a = Math.min(...onMain.map((c) => c.start));
    const b = Math.max(...onMain.map(clipEnd));
    const between = clipsOnTrack(p, main).some((c) => !ids.includes(c.id) && c.start < b - EPS && clipEnd(c) > a + EPS);
    if (between) return 'On the main track, select the clips in between too.';
    // The compound runs from the earliest to the latest selected clip, so it can't cover an unselected main clip.
    const t0 = Math.min(...picked.map((c) => c.start));
    const t1 = Math.max(...picked.map(clipEnd));
    if (!magnetOn(p) && clipsOnTrack(p, main).some((c) => !ids.includes(c.id) && c.start < t1 - EPS && clipEnd(c) > t0 + EPS))
      return 'The compound clip would cover another clip on the main track.';
  }
  return null;
}

/**
 * Puts the selected clips into one compound clip that sits where they were: on the main track if any of them was there,
 * otherwise on the top selected track when it has room. Each clip keeps its track inside, in the same order.
 */
export function makeCompound(p: Project, ids: Id[], name?: string): Clip | null {
  if (compoundBlocker(p, ids)) return null;
  const picked = p.clips.filter((c) => ids.includes(c.id));
  const t0 = Math.min(...picked.map((c) => c.start));
  const t1 = Math.max(...picked.map(clipEnd));
  const main = mainTrack(p);
  const onMain = picked.some((c) => c.trackId === main.id);
  const used = p.tracks.filter((t) => picked.some((c) => c.trackId === t.id));
  const tracks: Track[] = used.map((t) => ({ ...t, locked: false, hidden: false }));
  if (!tracks.some((t) => t.kind === 'main')) {
    const at = tracks.findIndex((t) => t.kind === 'audio');
    tracks.splice(at < 0 ? tracks.length : at, 0, newTrack('main'));
  }
  const inner: Clip[] = picked.map((c) => ({ ...clone(c), start: c.start - t0 }));
  const top = used.find((t) => t.kind !== 'audio' && t.kind !== 'main');
  p.clips = p.clips.filter((c) => !ids.includes(c.id));
  const c = createClip('compound', { name: name ?? nextCompoundName(p), start: t0, duration: t1 - t0 });
  c.compound = { tracks, clips: inner };
  p.clips.push(c);
  if (onMain) {
    c.trackId = main.id;
    packMain(p);
  } else {
    placeOnFreeTrack(p, c, top?.id);
  }
  removeEmptyTracks(p);
  return c;
}

/** "Compound clip 1", "Compound clip 2"…, counting the ones already in the project. */
function nextCompoundName(p: Project): string {
  let n = 0;
  const walk = (clips: Clip[]) => {
    for (const c of clips) {
      if (c.kind !== 'compound') continue;
      const m = /^Compound clip (\d+)$/.exec(c.name);
      if (m) n = Math.max(n, Number(m[1]));
      walk(c.compound?.clips ?? []);
    }
  };
  walk(p.clips);
  return `Compound clip ${n + 1}`;
}

/** The compound's own timeline as a project of its own, untouched and timed from zero: what is shown while it is open. */
export function compoundProject(p: Project, c: Clip): Project {
  const inner = c.compound ?? { tracks: [newTrack('main')], clips: [] };
  const { markers: _m, cover: _c, template: _t, ...rest } = p;
  return { ...rest, tracks: clone(inner.tracks), clips: clone(inner.clips) };
}

/**
 * Writes an edited inner timeline back into its compound clip. The compound stays where it is; when its contents got
 * shorter it is cut to fit, and when they are all gone the compound goes too. Returns false when the clip is missing.
 */
export function storeCompound(p: Project, id: Id, inner: Project): boolean {
  const c = clipById(p, id);
  if (!c || c.kind !== 'compound') return false;
  c.compound = { tracks: clone(inner.tracks), clips: clone(inner.clips) };
  const len = innerLength(c);
  if (len <= EPS) {
    p.clips = p.clips.filter((x) => x.id !== id);
    if (p.tracks.some((t) => t.kind === 'main')) packMain(p);
    removeEmptyTracks(p);
    return true;
  }
  if (c.inPoint > len - minDuration(p)) c.inPoint = Math.max(0, len - Math.min(c.duration, len));
  if (c.inPoint + c.duration > len + EPS) {
    c.duration = Math.max(minDuration(p), len - c.inPoint);
    c.fadeIn = Math.min(c.fadeIn, c.duration);
    c.fadeOut = Math.min(c.fadeOut, c.duration);
  }
  if (c.trackId === mainTrack(p).id) packMain(p);
  return true;
}

/** Copies of a compound's clips cut to the part it shows and moved to where they play on the outer timeline. */
function shownClips(p: Project, c: Clip): { clips: Clip[]; tracks: Track[] } {
  const inner = compoundProject(p, c);
  const a = c.inPoint;
  const b = c.inPoint + c.duration;
  for (const x of [...inner.clips]) {
    if (x.start < a - EPS && clipEnd(x) > a + EPS) {
      const r = splitClip(inner, x.id, a);
      if (r) {
        // The part shown keeps the clip's own id.
        inner.clips = inner.clips.filter((y) => y !== x);
        r.id = x.id;
      }
    }
  }
  for (const x of [...inner.clips]) {
    if (x.start < b - EPS && clipEnd(x) > b + EPS && splitClip(inner, x.id, b)) {
      // The new right-hand piece lies past the end and is dropped below.
    }
  }
  const off = c.start - a;
  const kept = inner.clips.filter((x) => {
    const mid = x.start + x.duration / 2;
    return mid > a && mid < b;
  });
  for (const x of kept) x.start = Math.max(0, x.start + off);
  return { clips: kept, tracks: inner.tracks };
}

/**
 * Breaks a compound clip apart: the part of its contents that it shows goes back onto the timeline where it plays,
 * on tracks of the right kind, and the compound is gone. Returns the clips put back.
 */
export function breakApart(p: Project, id: Id): Clip[] {
  const c = clipById(p, id);
  if (!c || c.kind !== 'compound' || trackById(p, c.trackId)?.locked) return [];
  const { clips, tracks } = shownClips(p, c);
  const main = mainTrack(p);
  const wasMain = c.trackId === main.id;
  p.clips = p.clips.filter((x) => x.id !== id);
  const innerMain = tracks.find((t) => t.kind === 'main')?.id;
  // From the main track outward, so upper tracks inside stay above lower ones.
  const mi = tracks.findIndex((t) => t.kind === 'main');
  const order = [...tracks.slice(0, Math.max(0, mi)).reverse(), ...(mi >= 0 ? [tracks[mi]!] : []), ...tracks.slice(mi + 1)];
  const placed: Clip[] = [];
  for (const tr of order) {
    let prefer: Id | undefined = tr.id === innerMain && !wasMain ? c.trackId : undefined;
    for (const x of clips.filter((y) => y.trackId === tr.id).sort((m, n) => m.start - n.start)) {
      // A duplicated compound holds clips with the same ids as the original: each gets its own once it is out.
      if (clipById(p, x.id)) x.id = uid('c');
      p.clips.push(x);
      if (tr.id === innerMain && wasMain) {
        x.trackId = main.id;
      } else {
        prefer = placeOnFreeTrack(p, x, prefer).id;
      }
      placed.push(x);
    }
  }
  if (wasMain) packMain(p);
  removeEmptyTracks(p);
  return placed;
}

const scenes = new WeakMap<Clip, { scene: Project; key: unknown[] }>();

/**
 * A compound's contents as they play on the outer timeline: moved to the compound's place, with ids that start with
 * the compound's own ("outer/inner"), so pictures and sound for them can be kept apart from any other copy.
 */
export function innerScene(p: Project, c: Clip): Project {
  // Kept per clip while nothing it depends on changes; edits work on copies, but a draft can be changed in place.
  const key = [c.start, c.inPoint, c.compound, c.compound?.clips, c.compound?.tracks, p.width, p.height, p.fps, p.background, p.luts];
  const hit = scenes.get(c);
  if (hit && hit.key.every((v, i) => v === key[i])) return hit.scene;
  const off = c.start - c.inPoint;
  const pre = c.id + '/';
  const inner = c.compound ?? { tracks: [newTrack('main')], clips: [] };
  const { markers: _m, cover: _c, template: _t, ...rest } = p;
  const scene: Project = {
    ...rest,
    tracks: inner.tracks.map((t) => ({ ...t, id: pre + t.id })),
    clips: inner.clips.map((x) => ({ ...x, id: pre + x.id, trackId: pre + x.trackId, start: x.start + off })),
  };
  scenes.set(c, { scene, key });
  return scene;
}

/** A clip at any depth, with the timeline it plays in and the compounds around it (outermost first). */
export interface SceneClip {
  clip: Clip;
  scene: Project;
  parents: { scene: Project; clip: Clip }[];
}

/** Every clip in the project, those inside compound clips included, timed and named as they play. */
export function sceneClips(p: Project, depth = 0, parents: SceneClip['parents'] = []): SceneClip[] {
  const out: SceneClip[] = [];
  for (const c of p.clips) {
    out.push({ clip: c, scene: p, parents });
    if (c.kind === 'compound' && depth < COMPOUND_DEPTH) out.push(...sceneClips(innerScene(p, c), depth + 1, [...parents, { scene: p, clip: c }]));
  }
  return out;
}

/** True when a clip (inside its compounds) shows at time t: it and every compound around it. */
export function sceneVisibleAt(s: SceneClip, t: number): boolean {
  return s.parents.every((x) => visibleAt(x.scene, x.clip, t)) && visibleAt(s.scene, s.clip, t);
}

/** True when a clip inside compounds starts within `ahead` seconds and its compounds will be showing then. */
export function sceneSoon(s: SceneClip, t: number, ahead: number): boolean {
  const c = s.clip;
  if (!(c.start > t && c.start - t < ahead)) return false;
  return s.parents.every((x) => x.clip.start < c.start + 1e-6 + ahead && clipEnd(x.clip) > c.start);
}
