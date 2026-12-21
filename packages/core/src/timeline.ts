import type { Animated, AnimatedProp, Clip, ClipKind, Id, Marker, Project, Track, TrackKind } from './types';
import { keyIndexAt, scaleKeys, shiftKeys, splitAnimated } from './keyframes';
import { scaleBeatHits, trimBeatHits } from './beathits';
import { newTrack } from './project';
import { clone, uid } from './time';
import { picRate } from './animated';
import { ADJUST_KEYS, isAdjustKey, setAdjust } from './grade';
import { MASK_KEYS, isMaskKey, maskDefault } from './mask';
import { clampSpeed, curveAverage, curveIntegral, curveInverse, curveSpeedAt, sliceCurve, type SpeedCurve } from './speed';

const EPS = 1e-6;

/** Smallest clip length allowed: one frame. */
export function minDuration(p: Project): number {
  return 1 / p.fps;
}

export function mainTrack(p: Project): Track {
  const t = p.tracks.find((tr) => tr.kind === 'main');
  if (!t) throw new Error('Project has no main track');
  return t;
}

export function trackById(p: Project, id: Id): Track | undefined {
  return p.tracks.find((t) => t.id === id);
}

export function clipById(p: Project, id: Id): Clip | undefined {
  return p.clips.find((c) => c.id === id);
}

export function clipsOnTrack(p: Project, trackId: Id): Clip[] {
  return p.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);
}

/** How long a compound clip's contents run. */
export function innerLength(c: Clip): number {
  let d = 0;
  for (const x of c.compound?.clips ?? []) d = Math.max(d, x.start + x.duration);
  return d;
}

export function clipEnd(c: Clip): number {
  return c.start + c.duration;
}

export function projectDuration(p: Project): number {
  let d = 0;
  for (const c of p.clips) d = Math.max(d, clipEnd(c));
  return d;
}

/** Clips that change the picture below them rather than adding one. */
export const isLayerKind = (k: ClipKind): boolean => k === 'effect' || k === 'filter' || k === 'adjust';

export function accepts(kind: TrackKind, clip: ClipKind): boolean {
  if (kind === 'main') return clip === 'video' || clip === 'image' || clip === 'color' || clip === 'compound';
  if (kind === 'audio') return clip === 'audio';
  if (kind === 'effect') return isLayerKind(clip);
  return clip !== 'audio' && !isLayerKind(clip);
}

/** The kind of track a clip goes on when it isn't put on the main track. */
export function freeKindFor(clip: ClipKind): TrackKind {
  return clip === 'audio' ? 'audio' : isLayerKind(clip) ? 'effect' : 'overlay';
}

/** True while the main track closes gaps by itself (the default). */
export function magnetOn(p: Project): boolean {
  return p.mainMagnet !== false;
}

/**
 * With the main track magnet on, lays the main track's clips end to end with no gaps, keeping their order.
 * With it off, clips stay where they are and only a clip that overlaps the one before it is pushed right.
 */
export function packMain(p: Project): void {
  let t = 0;
  const on = magnetOn(p);
  for (const c of clipsOnTrack(p, mainTrack(p).id)) {
    if (on || c.start < t - EPS) c.start = Math.max(0, t);
    else c.start = Math.max(0, c.start);
    t = clipEnd(c);
  }
}

/** Turns the main track magnet on (closing every gap) or off. */
export function setMainMagnet(p: Project, on: boolean): void {
  if (on) delete p.mainMagnet;
  else p.mainMagnet = false;
  packMain(p);
}

export function fits(p: Project, trackId: Id, start: number, end: number, exclude: Id[] = []): boolean {
  return !p.clips.some(
    (c) => c.trackId === trackId && !exclude.includes(c.id) && c.start < end - EPS && clipEnd(c) > start + EPS,
  );
}

/** Adds a track. Overlay tracks go directly above `near` (or on top), audio tracks directly below it (or at the bottom). */
export function addTrack(p: Project, kind: TrackKind, near?: Id): Track {
  const t = newTrack(kind);
  const idx = near ? p.tracks.findIndex((x) => x.id === near) : -1;
  if (kind === 'audio') {
    if (idx >= 0) p.tracks.splice(idx + 1, 0, t);
    else p.tracks.push(t);
  } else {
    if (idx >= 0) p.tracks.splice(idx, 0, t);
    else p.tracks.unshift(t);
  }
  return t;
}

/** Puts a clip on the first free track of the right kind, searching outward from the main track; makes one if needed. */
export function placeOnFreeTrack(p: Project, clip: Clip, prefer?: Id): Track {
  const kind = freeKindFor(clip.kind);
  const end = clip.start + clip.duration;
  if (prefer) {
    const t = trackById(p, prefer);
    if (t && t.kind === kind && !t.locked && fits(p, t.id, clip.start, end, [clip.id])) {
      clip.trackId = t.id;
      return t;
    }
  }
  const mi = p.tracks.findIndex((t) => t.kind === 'main');
  const order = kind === 'audio' ? p.tracks.slice(mi + 1) : p.tracks.slice(0, mi).reverse();
  for (const t of order) {
    if (t.kind === kind && !t.locked && fits(p, t.id, clip.start, end, [clip.id])) {
      clip.trackId = t.id;
      return t;
    }
  }
  const t = addTrack(p, kind);
  clip.trackId = t.id;
  return t;
}

export function removeEmptyTracks(p: Project): void {
  p.tracks = p.tracks.filter((t) => t.kind === 'main' || p.clips.some((c) => c.trackId === t.id));
}

/** Index in the main track where a clip dropped at time `at` belongs. */
function mainIndexAt(p: Project, at: number, exclude: Id[] = []): number {
  const list = clipsOnTrack(p, mainTrack(p).id).filter((c) => !exclude.includes(c.id));
  let i = 0;
  for (const c of list) {
    if (c.start + c.duration / 2 <= at) i++;
  }
  return i;
}

function setMainOrder(p: Project, ordered: Clip[]): void {
  // Re-sequence the main track: assign start times in the given order.
  let t = 0;
  for (const c of ordered) {
    c.start = t;
    t += c.duration;
  }
}

/** Puts a clip on the main track. With the magnet on it goes in order at the slot nearest `at`; off, it starts at `start`. */
function insertMainAt(p: Project, clip: Clip, at: number, start = at): void {
  const main = mainTrack(p);
  if (!magnetOn(p)) {
    clip.trackId = main.id;
    clip.start = Math.max(0, start);
    packMain(p);
    return;
  }
  const list = clipsOnTrack(p, main.id).filter((c) => c.id !== clip.id);
  const idx = Math.min(list.length, mainIndexAt(p, at, [clip.id]));
  clip.trackId = main.id;
  list.splice(idx, 0, clip);
  setMainOrder(p, list);
}

export interface AddOptions {
  at: number;
  /** Put it on this track if it fits. Pass the main track id to insert into the main track. */
  trackId?: Id;
  /** For clips that can go on main: true puts them on main, false on an overlay track. Default: main. */
  toMain?: boolean;
}

/** Adds a new clip to the project and returns it. */
export function addClip(p: Project, clip: Clip, opts: AddOptions): Clip {
  p.clips.push(clip);
  const main = mainTrack(p);
  const wantMain =
    accepts('main', clip.kind) &&
    (opts.trackId ? opts.trackId === main.id : opts.toMain !== false);
  if (wantMain && !main.locked) {
    insertMainAt(p, clip, opts.at, opts.at);
  } else {
    clip.start = Math.max(0, opts.at);
    placeOnFreeTrack(p, clip, opts.trackId);
  }
  return clip;
}

/**
 * Moves a clip to a new start time and track. On the main track the clip is reordered and the track stays packed.
 * Elsewhere, if the target position is taken, the clip goes to the nearest free track of its kind.
 * Returns false if nothing changed.
 */
export function moveClip(p: Project, id: Id, start: number, trackId: Id): boolean {
  const clip = clipById(p, id);
  const target = trackById(p, trackId);
  if (!clip || !target || target.locked) return false;
  const from = trackById(p, clip.trackId);
  if (from?.locked) return false;
  if (!accepts(target.kind, clip.kind)) return false;
  const main = mainTrack(p);
  if (target.id === main.id) {
    // Its middle decides where it goes; dragged right to the start (equal lengths make that a tie) it goes first.
    insertMainAt(p, clip, start <= 0 ? 0 : start + clip.duration / 2, start);
  } else {
    clip.start = Math.max(0, start);
    if (fits(p, target.id, clip.start, clipEnd(clip), [clip.id])) clip.trackId = target.id;
    else placeOnFreeTrack(p, clip, undefined);
  }
  if (from?.id === main.id || target.id === main.id) packMain(p);
  removeEmptyTracks(p);
  return true;
}

export type MediaDuration = (mediaId: Id) => number | undefined;

function hasSourceLimit(c: Clip): boolean {
  return c.kind === 'video' || c.kind === 'audio';
}

/** Clips that play a stretch of something longer, so trimming moves their in point: media and compound clips. */
export function hasSource(c: Clip): boolean {
  return c.kind === 'video' || c.kind === 'audio' || c.kind === 'compound';
}

export const ANIMATED_PROPS: AnimatedProp[] = ['x', 'y', 'scale', 'rotation', 'opacity', 'volume', 'filter', ...ADJUST_KEYS, ...MASK_KEYS];

function forEachAnimated(c: Clip, fn: (a: Animated, set: (a: Animated) => void) => void): void {
  for (const prop of ANIMATED_PROPS) fn(getAnimated(c, prop), (a) => setAnimated(c, prop, a));
}

export function getAnimated(c: Clip, prop: AnimatedProp): Animated {
  if (prop === 'volume') return c.volume;
  if (prop === 'filter') return c.filter?.intensity ?? { value: 0 };
  if (isAdjustKey(prop)) return c.adjust?.[prop] ?? { value: 0 };
  if (isMaskKey(prop)) return c.mask?.[prop] ?? { value: maskDefault(prop) };
  return c.transform[prop];
}

/** A filter's intensity is only kept while the clip has a filter; an Adjust slider back at 0 is dropped. */
export function setAnimated(c: Clip, prop: AnimatedProp, a: Animated): void {
  if (prop === 'volume') c.volume = a;
  else if (prop === 'filter') {
    if (c.filter) c.filter = { ...c.filter, intensity: a };
  } else if (isAdjustKey(prop)) setAdjust(c, prop, a);
  else if (isMaskKey(prop)) {
    if (c.mask) c.mask = { ...c.mask, [prop]: a };
  } else c.transform[prop] = a;
}

/** Limits on where a clip's edge can be dragged to. */
export function trimBounds(p: Project, c: Clip, edge: 'start' | 'end', mediaDur: MediaDuration): [number, number] {
  const min = minDuration(p);
  const isMain = c.trackId === mainTrack(p).id && magnetOn(p);
  const src = c.kind === 'compound' ? innerLength(c) : hasSourceLimit(c) && c.mediaId ? mediaDur(c.mediaId) : undefined;
  const neighbours = clipsOnTrack(p, c.trackId).filter((x) => x.id !== c.id);
  if (edge === 'start') {
    const end = clipEnd(c);
    let lo = isMain ? -Infinity : 0;
    // A curved clip is only trimmed inward: the curve has no shape beyond its ends.
    if (c.speedCurve) lo = Math.max(lo, c.start);
    if (src !== undefined) lo = Math.max(lo, c.start - c.inPoint / c.speed);
    if (!isMain) for (const n of neighbours) if (clipEnd(n) <= c.start + EPS) lo = Math.max(lo, clipEnd(n));
    return [lo, end - min];
  }
  let hi = c.speedCurve ? clipEnd(c) : Infinity;
  if (src !== undefined) hi = Math.min(hi, c.start + (src - c.inPoint) / c.speed);
  if (!isMain) for (const n of neighbours) if (n.start >= clipEnd(c) - EPS) hi = Math.min(hi, n.start);
  return [c.start + min, hi];
}

/**
 * Drags one edge of a clip to `time` (a timeline time). On the main track trimming the start keeps the
 * clip where it is and closes the gap, as magnetic editors do.
 */
export function trimClip(p: Project, id: Id, edge: 'start' | 'end', time: number, mediaDur: MediaDuration): boolean {
  const c = clipById(p, id);
  if (!c || trackById(p, c.trackId)?.locked) return false;
  const [lo, hi] = trimBounds(p, c, edge, mediaDur);
  const t = Math.min(hi, Math.max(lo, time));
  const isMain = c.trackId === mainTrack(p).id && magnetOn(p);
  if (edge === 'start') {
    const delta = t - c.start;
    if (Math.abs(delta) < EPS) return false;
    if (hasSource(c)) c.inPoint = Math.max(0, sourceTime(c, t));
    else if (c.kind === 'image') c.inPoint = (c.inPoint || 0) + delta * picRate(c);
    if (c.speedCurve) setCurveKeepingTime(c, sliceCurve(c.speedCurve, delta / c.duration, 1));
    c.duration -= delta;
    if (!isMain) c.start = t;
    forEachAnimated(c, (a, set) => set(shiftKeys(a, delta)));
    trimBeatHits(c, delta, c.duration);
  } else {
    const d = t - c.start;
    if (Math.abs(d - c.duration) < EPS) return false;
    if (c.speedCurve) setCurveKeepingTime(c, sliceCurve(c.speedCurve, 0, d / c.duration));
    c.duration = d;
    trimBeatHits(c, 0, d);
  }
  c.fadeIn = Math.min(c.fadeIn, c.duration);
  c.fadeOut = Math.min(c.fadeOut, c.duration);
  if (c.trackId === mainTrack(p).id) packMain(p);
  return true;
}

/** Cuts a clip in two at timeline time t. Returns the new right-hand clip. */
export function splitClip(p: Project, id: Id, t: number): Clip | null {
  const c = clipById(p, id);
  const min = minDuration(p);
  if (!c || trackById(p, c.trackId)?.locked) return null;
  if (t <= c.start + min - EPS || t >= clipEnd(c) - min + EPS) return null;
  const local = t - c.start;
  const right: Clip = clone(c);
  right.id = uid('c');
  right.start = t;
  right.duration = clipEnd(c) - t;
  if (hasSource(c)) right.inPoint = sourceTime(c, t);
  else if (c.kind === 'image') right.inPoint = (c.inPoint || 0) + local * picRate(c);
  if (c.speedCurve) {
    const a = local / c.duration;
    setCurveKeepingTime(right, sliceCurve(c.speedCurve, a, 1));
    setCurveKeepingTime(c, sliceCurve(c.speedCurve, 0, a));
  }
  right.fadeIn = 0;
  trimBeatHits(right, local, right.duration);
  trimBeatHits(c, 0, local);
  // Pan and zoom carries on across the cut: the left half ends, and the right half starts, at the view there.
  if (c.panZoom && right.panZoom) {
    const [a, b] = c.panZoom.span ?? [0, 1];
    const m = a + (b - a) * (local / c.duration);
    c.panZoom.span = [a, m];
    right.panZoom.span = [m, b];
  }
  if (c.zoom3d && right.zoom3d) {
    const [a, b] = c.zoom3d.span ?? [0, 1];
    const m = a + (b - a) * (local / c.duration);
    c.zoom3d.span = [a, m];
    right.zoom3d.span = [m, b];
  }
  // The left half keeps the entrance, the right half keeps the exit.
  if (c.anim?.out) delete c.anim.out;
  if (right.anim?.in) delete right.anim.in;
  // A transition belongs to the cut after the clip, which is now after the right half.
  delete c.transition;
  if (c.anim && !Object.keys(c.anim).length) delete c.anim;
  if (right.anim && !Object.keys(right.anim).length) delete right.anim;
  c.duration = local;
  c.fadeOut = 0;
  c.fadeIn = Math.min(c.fadeIn, c.duration);
  right.fadeOut = Math.min(right.fadeOut, right.duration);
  for (const prop of ANIMATED_PROPS) {
    const [l, r] = splitAnimated(getAnimated(c, prop), local);
    setAnimated(c, prop, l);
    setAnimated(right, prop, r);
  }
  const idx = p.clips.indexOf(c);
  p.clips.splice(idx + 1, 0, right);
  return right;
}

/** Splits every unlocked clip under the playhead, or only the given ones. Returns the new clips. */
export function splitAt(p: Project, t: number, ids?: Id[]): Clip[] {
  const targets = p.clips.filter((c) => (ids ? ids.includes(c.id) : true) && c.start < t && clipEnd(c) > t);
  const out: Clip[] = [];
  for (const c of targets) {
    const r = splitClip(p, c.id, t);
    if (r) out.push(r);
  }
  return out;
}

export function deleteClips(p: Project, ids: Id[]): number {
  const locked = new Set(p.tracks.filter((t) => t.locked).map((t) => t.id));
  const before = p.clips.length;
  p.clips = p.clips.filter((c) => !ids.includes(c.id) || locked.has(c.trackId));
  const removed = before - p.clips.length;
  if (removed) {
    packMain(p);
    removeEmptyTracks(p);
  }
  return removed;
}

/** Copies a clip next to the original. Returns the copy. */
export function duplicateClip(p: Project, id: Id): Clip | null {
  const c = clipById(p, id);
  if (!c) return null;
  const copy: Clip = clone(c);
  copy.id = uid('c');
  p.clips.push(copy);
  if (c.trackId === mainTrack(p).id && !magnetOn(p)) {
    copy.start = clipEnd(c);
    packMain(p);
  } else if (c.trackId === mainTrack(p).id) {
    const list = clipsOnTrack(p, c.trackId).filter((x) => x.id !== copy.id);
    list.splice(list.indexOf(c) + 1, 0, copy);
    setMainOrder(p, list);
  } else {
    copy.start = clipEnd(c);
    placeOnFreeTrack(p, copy, c.trackId);
  }
  return copy;
}

/** Changes a clip's speed. Its length on the timeline changes so it shows the same part of the source. A speed curve is dropped. */
export function setSpeed(p: Project, id: Id, speed: number, mediaDur: MediaDuration): boolean {
  const c = clipById(p, id);
  if (!c || !(speed > 0)) return false;
  speed = clampSpeed(speed);
  const L = c.duration * c.speed;
  delete c.speedCurve;
  delete c.velocity;
  let dur = L / speed;
  if (c.mediaId && hasSourceLimit(c)) {
    const src = mediaDur(c.mediaId);
    if (src !== undefined) dur = Math.min(dur, (src - c.inPoint) / speed);
  }
  c.speed = speed;
  resize(p, c, dur);
  return true;
}

/**
 * Puts a speed curve on a clip, or takes it off (back to normal speed). The clip keeps showing the same part of
 * its source, so its length changes with the curve's average speed.
 */
export function setSpeedCurve(p: Project, id: Id, curve: SpeedCurve | null): boolean {
  const c = clipById(p, id);
  if (!c || (c.kind !== 'video' && c.kind !== 'audio')) return false;
  const L = c.duration * c.speed;
  if (curve?.id !== 'velocity') delete c.velocity;
  if (!curve) {
    if (!c.speedCurve) return false;
    delete c.speedCurve;
    c.speed = 1;
    resize(p, c, L);
    return true;
  }
  c.speedCurve = { id: curve.id, points: curve.points.map((q) => ({ ...q })) };
  c.speed = curveAverage(c.speedCurve);
  resize(p, c, L / c.speed);
  return true;
}

/** Sets the clip's length on the timeline by changing its constant speed (0.1x to 100x). */
export function setDurationBySpeed(p: Project, id: Id, duration: number, mediaDur: MediaDuration): boolean {
  const c = clipById(p, id);
  if (!c || !(duration > 0)) return false;
  return setSpeed(p, id, (c.duration * c.speed) / duration, mediaDur);
}

/** Changes a clip's length, scaling its keyframes and fades with it, and keeps its track tidy. */
function resize(p: Project, c: Clip, dur: number): void {
  dur = Math.max(minDuration(p), dur);
  forEachAnimated(c, (a, set) => set(scaleKeys(a, dur / c.duration)));
  scaleBeatHits(c, dur / c.duration);
  c.duration = dur;
  c.fadeIn = Math.min(c.fadeIn, dur);
  c.fadeOut = Math.min(c.fadeOut, dur);
  if (c.trackId === mainTrack(p).id) packMain(p);
  else if (!fits(p, c.trackId, c.start, clipEnd(c), [c.id])) placeOnFreeTrack(p, c);
}

/** Swaps in a new curve over the same stretch of timeline, keeping `speed` as its average. */
function setCurveKeepingTime(c: Clip, curve: SpeedCurve): void {
  c.speedCurve = curve;
  c.speed = curveAverage(curve);
}

/** Time inside the source media shown at timeline time t. Outside the clip the end speeds carry on. */
export function sourceTime(c: Clip, t: number): number {
  if (c.speedCurve && c.duration > 0) return c.inPoint + c.duration * curveIntegral(c.speedCurve, (t - c.start) / c.duration);
  return c.inPoint + (t - c.start) * c.speed;
}

/** The clip's speed at timeline time t. */
export function speedAt(c: Clip, t: number): number {
  if (c.speedCurve && c.duration > 0) return curveSpeedAt(c.speedCurve, Math.min(1, Math.max(0, (t - c.start) / c.duration)));
  return c.speed;
}

export function isActiveAt(c: Clip, t: number): boolean {
  return t >= c.start - EPS && t < clipEnd(c) - EPS;
}

/** Visual clips under time t, in drawing order (main track first, then overlays from the one nearest main upward). */
export function visualStackAt(p: Project, t: number): Clip[] {
  const mi = p.tracks.findIndex((tr) => tr.kind === 'main');
  const order: Track[] = [];
  for (let i = mi; i >= 0; i--) order.push(p.tracks[i]!);
  const out: Clip[] = [];
  for (const tr of order) {
    if (tr.hidden) continue;
    for (const c of p.clips) if (c.trackId === tr.id && isActiveAt(c, t)) out.push(c);
  }
  return out;
}

/** A clip's beat marks on the timeline (see audio.ts; repeated here to keep the modules free of cycles). */
function beatMarks(c: Clip): number[] {
  const out: number[] = [];
  for (const s of c.beats ?? []) {
    const t = c.speedCurve && c.duration > 0 ? c.start + c.duration * curveInverse(c.speedCurve, (s - c.inPoint) / c.duration) : c.start + (s - c.inPoint) / c.speed;
    if (t >= c.start - 1e-6 && t <= clipEnd(c) + 1e-6) out.push(t);
  }
  return out;
}

/** Times a dragged edge or clip can snap to: edges, the playhead, beat marks and timeline markers. */
export function snapPoints(p: Project, exclude: Id[], playhead: number): number[] {
  const pts = new Set<number>([0, playhead]);
  for (const m of p.markers ?? []) pts.add(m.t);
  for (const c of p.clips) {
    if (exclude.includes(c.id)) continue;
    pts.add(c.start);
    pts.add(clipEnd(c));
    if (c.beats?.length) for (const b of beatMarks(c)) pts.add(b);
  }
  return [...pts];
}

export function snap(t: number, points: number[], threshold: number): { t: number; to?: number } {
  let best: number | undefined;
  let bestD = threshold;
  for (const s of points) {
    const d = Math.abs(s - t);
    if (d <= bestD) {
      bestD = d;
      best = s;
    }
  }
  return best === undefined ? { t } : { t: best, to: best };
}

// ---------- keyframes on a clip ----------

/** Every distinct key time on a clip, across all its animated properties, in clip-local seconds. */
export function clipKeyTimes(c: Clip, tol = 1 / 120): number[] {
  const all: number[] = [];
  for (const prop of ANIMATED_PROPS) for (const k of getAnimated(c, prop).keys ?? []) all.push(k.t);
  all.sort((a, b) => a - b);
  const out: number[] = [];
  for (const t of all) if (!out.length || t - out[out.length - 1]! > tol) out.push(t);
  return out;
}

/** True if any property of the clip has a key at local time t. */
export function clipHasKeyAt(c: Clip, t: number, tol = 1 / 120): boolean {
  return ANIMATED_PROPS.some((prop) => keyIndexAt(getAnimated(c, prop), t, tol) >= 0);
}

// ---------- power tools: ripple edits, groups, paste ----------

/** Moves every clip on a track that starts at or after `from` by `delta` seconds (negative = earlier). */
function shiftAfter(p: Project, trackId: Id, from: number, delta: number, exclude: Id[] = []): void {
  if (Math.abs(delta) < EPS) return;
  for (const c of p.clips) if (c.trackId === trackId && !exclude.includes(c.id) && c.start >= from - EPS) c.start = Math.max(0, c.start + delta);
}

/**
 * Deletes clips and closes the gaps they leave on their own tracks: later clips on the same track move left by
 * the deleted length. Other tracks are left alone. Returns how many clips went.
 */
export function rippleDelete(p: Project, ids: Id[]): number {
  const locked = new Set(p.tracks.filter((t) => t.locked).map((t) => t.id));
  const gone = p.clips.filter((c) => ids.includes(c.id) && !locked.has(c.trackId));
  if (!gone.length) return 0;
  const goneIds = new Set(gone.map((c) => c.id));
  // Measured before anything moves: each remaining clip shifts by the deleted length that lies before it.
  const shifts = new Map<Id, number>();
  for (const c of p.clips) {
    if (goneIds.has(c.id)) continue;
    let d = 0;
    for (const g of gone) if (g.trackId === c.trackId && clipEnd(g) <= c.start + EPS) d += g.duration;
    if (d) shifts.set(c.id, d);
  }
  p.clips = p.clips.filter((c) => !goneIds.has(c.id));
  for (const c of p.clips) {
    const d = shifts.get(c.id);
    if (d) c.start = Math.max(0, c.start - d);
  }
  packMain(p);
  removeEmptyTracks(p);
  return gone.length;
}

/**
 * Deletes the part of a clip on one side of timeline time t ("Delete left" / "Delete right") and closes the gap,
 * so later clips on the same track move up. Returns false if t is not inside the clip.
 */
export function trimToTime(p: Project, id: Id, t: number, side: 'left' | 'right', mediaDur: MediaDuration): boolean {
  const c = clipById(p, id);
  const min = minDuration(p);
  if (!c || trackById(p, c.trackId)?.locked) return false;
  if (t <= c.start + min - EPS || t >= clipEnd(c) - min + EPS) return false;
  const s0 = c.start;
  const e0 = clipEnd(c);
  const onMagnet = c.trackId === mainTrack(p).id && magnetOn(p);
  if (side === 'left') {
    if (!trimClip(p, id, 'start', t, mediaDur)) return false;
    if (!onMagnet) {
      const cut = t - s0;
      c.start = s0;
      shiftAfter(p, c.trackId, e0, -cut, [c.id]);
    }
  } else {
    if (!trimClip(p, id, 'end', t, mediaDur)) return false;
    if (!onMagnet) shiftAfter(p, c.trackId, e0, -(e0 - t), [c.id]);
  }
  if (c.trackId === mainTrack(p).id) packMain(p);
  return true;
}

/**
 * Moves a group of clips by `delta` seconds, keeping their spacing. Clips on the main track move as one block:
 * with the magnet on they are put back in order where the block lands; with it off they slide. Other clips stay on
 * their tracks when there is room, or go to the nearest free track of their kind.
 */
export function moveClips(p: Project, ids: Id[], delta: number): boolean {
  const locked = new Set(p.tracks.filter((t) => t.locked).map((t) => t.id));
  const group = p.clips.filter((c) => ids.includes(c.id) && !locked.has(c.trackId));
  if (!group.length) return false;
  const first = Math.min(...group.map((c) => c.start));
  delta = Math.max(-first, delta);
  if (Math.abs(delta) < EPS) return false;
  const main = mainTrack(p);
  const onMain = clipsOnTrack(p, main.id).filter((c) => group.includes(c));
  const others = group.filter((c) => c.trackId !== main.id);
  if (onMain.length && magnetOn(p)) {
    const rest = clipsOnTrack(p, main.id).filter((c) => !onMain.includes(c));
    const len = onMain.reduce((a, c) => a + c.duration, 0);
    const mid = onMain[0]!.start + delta + len / 2;
    let idx = 0;
    for (const c of rest) if (c.start + c.duration / 2 <= mid) idx++;
    rest.splice(idx, 0, ...onMain);
    setMainOrder(p, rest);
  } else if (onMain.length) {
    for (const c of onMain) c.start = Math.max(0, c.start + delta);
    // The moved block keeps its place; clips it now covers are pushed after it.
    const end = Math.max(...onMain.map(clipEnd));
    const start = Math.min(...onMain.map((c) => c.start));
    let t = end;
    for (const c of clipsOnTrack(p, main.id)) {
      if (onMain.includes(c)) continue;
      if (clipEnd(c) > start + EPS && c.start < t - EPS) {
        c.start = t;
        t = clipEnd(c);
      }
    }
    packMain(p);
  }
  // Moved by the same amount, the group's own clips on one track stay clear of each other.
  for (const c of others) c.start = Math.max(0, c.start + delta);
  for (const c of others) if (!fits(p, c.trackId, c.start, clipEnd(c), [c.id])) placeOnFreeTrack(p, c, undefined);
  removeEmptyTracks(p);
  return true;
}

/**
 * Pastes copies of clips at time `at`, keeping their spacing. Clips copied from the main track go back on the
 * main track at the playhead; the rest go on their own track when it has room, or on a free track of their kind.
 * Returns the new clips.
 */
export function pasteClips(p: Project, clips: Clip[], at: number, fromMain: Id[]): Clip[] {
  if (!clips.length) return [];
  const first = Math.min(...clips.map((c) => c.start));
  const main = mainTrack(p);
  const made: Clip[] = [];
  const toMain: Clip[] = [];
  for (const src of [...clips].sort((a, b) => a.start - b.start)) {
    const c: Clip = clone(src);
    c.id = uid('c');
    c.start = Math.max(0, at + (src.start - first));
    p.clips.push(c);
    made.push(c);
    if (fromMain.includes(src.id) && accepts('main', c.kind) && !main.locked) toMain.push(c);
  }
  if (toMain.length) {
    // The last pasted clip on the main track would otherwise carry its transition onto a new cut.
    delete toMain[toMain.length - 1]!.transition;
    if (magnetOn(p)) {
      const rest = clipsOnTrack(p, main.id).filter((c) => !toMain.includes(c));
      let idx = 0;
      for (const c of rest) if (c.start + c.duration / 2 <= at) idx++;
      for (const c of toMain) c.trackId = main.id;
      rest.splice(idx, 0, ...toMain);
      setMainOrder(p, rest);
    } else {
      for (const c of toMain) c.trackId = main.id;
      packMain(p);
    }
  }
  for (const c of made) {
    if (toMain.includes(c)) continue;
    delete c.transition;
    const own = trackById(p, c.trackId);
    placeOnFreeTrack(p, c, own && own.kind === freeKindFor(c.kind) ? own.id : undefined);
  }
  return made;
}

/** Clips that touch the time range [a, b] on unlocked, visible rows, for a selection box. */
export function clipsInRange(p: Project, a: number, b: number, trackIds: Id[]): Clip[] {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return p.clips.filter((c) => trackIds.includes(c.trackId) && c.start < hi && clipEnd(c) > lo);
}

// ---------- timeline markers ----------

export const MARKER_COLORS = ['#3dd6c4', '#ffb547', '#ff5c7a', '#8f7bff', '#5ab0ff', '#7ed957'];

function sortMarkers(p: Project): void {
  p.markers?.sort((a, b) => a.t - b.t);
  if (p.markers && !p.markers.length) delete p.markers;
}

/** Adds a marker at time t, unless one is already there. Returns the marker at t. */
export function addMarker(p: Project, t: number, color = MARKER_COLORS[0]!, label?: string): Marker {
  const found = p.markers?.find((m) => Math.abs(m.t - t) < 1 / (p.fps * 2));
  if (found) return found;
  const m: Marker = { id: uid('m'), t: Math.max(0, t), color };
  if (label) m.label = label;
  (p.markers ??= []).push(m);
  sortMarkers(p);
  return m;
}

export function markerById(p: Project, id: Id): Marker | undefined {
  return p.markers?.find((m) => m.id === id);
}

export function moveMarker(p: Project, id: Id, t: number): boolean {
  const m = markerById(p, id);
  if (!m) return false;
  m.t = Math.max(0, t);
  sortMarkers(p);
  return true;
}

export function removeMarker(p: Project, id: Id): boolean {
  const n = p.markers?.length ?? 0;
  if (!n) return false;
  p.markers = p.markers!.filter((m) => m.id !== id);
  sortMarkers(p);
  return (p.markers?.length ?? 0) < n;
}

/** Whether a clip can switch between the main track and an overlay: a picture kind on an unlocked main or overlay track. */
export function canSwitchTrack(p: Project, c: Clip): boolean {
  const t = trackById(p, c.trackId);
  if (!t || t.locked || !accepts('main', c.kind)) return false;
  if (t.kind === 'main') return true;
  return t.kind === 'overlay' && !mainTrack(p).locked;
}

/**
 * Switches clips between the main track and an overlay, keeping their edits. A main-track clip keeps its time and goes
 * on the nearest free overlay track (its transition stays behind, as transitions only play on the main track); an
 * overlay clip goes into the main track at the place nearest its middle. Returns how many moved each way.
 */
export function switchTrack(p: Project, ids: Id[]): { toOverlay: number; toMain: number } {
  const main = mainTrack(p);
  const list = ids
    .map((id) => clipById(p, id))
    .filter((c): c is Clip => !!c && canSwitchTrack(p, c))
    .sort((a, b) => a.start - b.start);
  let toOverlay = 0;
  let toMain = 0;
  // Pull every main-track clip out first, keeping its time, so the others pack around the ones that stay.
  const down = list.filter((c) => c.trackId !== main.id);
  for (const c of list.filter((x) => x.trackId === main.id)) {
    delete c.transition;
    placeOnFreeTrack(p, c);
    toOverlay++;
  }
  for (const c of down) {
    insertMainAt(p, c, c.start + c.duration / 2, c.start);
    toMain++;
  }
  if (toOverlay || toMain) {
    packMain(p);
    removeEmptyTracks(p);
  }
  return { toOverlay, toMain };
}
