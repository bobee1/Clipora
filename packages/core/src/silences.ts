/**
 * Remove silences: finds the pauses in a clip's own sound (from where the sound is on, see ducking.ts) and cuts
 * them out, closing the gaps on the clip's track.
 */
import { curveInverse } from './speed';
import { clipById, clipEnd, minDuration, rippleDelete, sourceTime, splitClip, trackById } from './timeline';
import type { Activity } from './ducking';
import type { Clip, Id, Project } from './types';

export const PAUSE_MIN = 0.2;
export const PAUSE_MAX = 3;
export const DEFAULT_PAUSE = 0.6;
export const KEEP_MAX = 0.5;
export const DEFAULT_KEEP = 0.15;

export interface PauseOptions {
  /** The shortest quiet stretch that counts as a pause, in seconds of the source. */
  minPause: number;
  /** How much quiet to keep before and after speech, in seconds of the source. */
  keep: number;
}

/**
 * The pauses in [from, to) of a sound (source seconds), as [start, end] pairs with `keep` left on the side of each
 * that touches speech. Quiet at the very start or end of the range is a pause too, trimmed only on its speech side.
 */
export function findPauses(a: Activity, from: number, to: number, o: PauseOptions): [number, number][] {
  const out: [number, number][] = [];
  const i0 = Math.max(0, Math.floor(from / a.hop + 1e-9));
  const i1 = Math.min(a.on.length, Math.ceil(to / a.hop - 1e-9));
  const keep = Math.max(0, o.keep);
  let i = i0;
  while (i < i1) {
    if (a.on[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < i1 && !a.on[j]) j++;
    const s = Math.max(from, i * a.hop);
    const e = Math.min(to, j * a.hop);
    if (e - s >= o.minPause - 1e-9) {
      const ps = i === i0 && s <= from + 1e-9 ? s : s + keep;
      const pe = j >= i1 && e >= to - 1e-9 ? e : e - keep;
      if (pe - ps >= 0.05) out.push([ps, pe]);
    }
    i = j;
  }
  // Nothing past the end of the sound: a range running past it is quiet there.
  const end = a.on.length * a.hop;
  if (to > end + a.hop) {
    const last = out[out.length - 1];
    if (last && last[1] >= end - 1e-6) last[1] = to;
    else if (to - end >= o.minPause) out.push([end + (end > from ? keep : 0), to]);
  }
  return out;
}

/** Timeline time at which a clip shows source time `src` (the inverse of sourceTime). */
export function timelineAt(c: Clip, src: number): number {
  if (c.speedCurve && c.duration > 0) return c.start + c.duration * curveInverse(c.speedCurve, (src - c.inPoint) / c.duration);
  return c.start + (src - c.inPoint) / (c.speed || 1);
}

/** A clip's pauses on the timeline, from the activity of its media's sound. */
export function clipPauses(c: Clip, a: Activity, o: PauseOptions): [number, number][] {
  const from = c.inPoint;
  const to = sourceTime(c, clipEnd(c));
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  return findPauses(a, lo, hi, o)
    .map(([s, e]) => [timelineAt(c, s), timelineAt(c, e)] as [number, number])
    .map(([s, e]) => [Math.max(c.start, Math.min(s, e)), Math.min(clipEnd(c), Math.max(s, e))] as [number, number])
    .filter(([s, e]) => e - s > 0.04)
    .sort((x, y) => x[0] - y[0]);
}

/**
 * Cuts timeline ranges out of a clip and closes the gaps on its track (the main track packs itself). Keeps at least
 * one piece. Returns the ids of the pieces left, in order, and the seconds removed.
 */
export function removeRanges(p: Project, id: Id, ranges: [number, number][]): { kept: Id[]; removed: number; cuts: number } {
  const c = clipById(p, id);
  if (!c || trackById(p, c.trackId)?.locked) return { kept: c ? [c.id] : [], removed: 0, cuts: 0 };
  const min = minDuration(p);
  const start = c.start;
  const end = clipEnd(c);
  // Drop pieces that would be shorter than a frame, by widening or skipping ranges.
  const cuts: [number, number][] = [];
  for (const [s0, e0] of [...ranges].sort((x, y) => x[0] - y[0])) {
    let s = Math.max(start, s0);
    let e = Math.min(end, e0);
    if (s - start < min) s = start;
    if (end - e < min) e = end;
    const prev = cuts[cuts.length - 1];
    if (prev && s - prev[1] < min) {
      prev[1] = Math.max(prev[1], e);
      continue;
    }
    if (e - s >= min) cuts.push([s, e]);
  }
  if (!cuts.length) return { kept: [c.id], removed: 0, cuts: 0 };
  if (cuts.length === 1 && cuts[0]![0] <= start && cuts[0]![1] >= end) return { kept: [c.id], removed: 0, cuts: 0 };
  // Split at every edge, then delete the pieces inside the cuts.
  const edges = [...new Set(cuts.flat())].filter((t) => t > start + 1e-6 && t < end - 1e-6).sort((x, y) => x - y);
  const pieces: Clip[] = [c];
  for (const t of edges) {
    const last = pieces[pieces.length - 1]!;
    const right = splitClip(p, last.id, t);
    if (right) pieces.push(right);
  }
  const inCut = (x: Clip) => cuts.some(([s, e]) => x.start >= s - 1e-6 && clipEnd(x) <= e + 1e-6);
  const gone = pieces.filter(inCut);
  const kept = pieces.filter((x) => !inCut(x));
  const removed = gone.reduce((n, x) => n + x.duration, 0);
  rippleDelete(p, gone.map((x) => x.id));
  return { kept: kept.map((x) => x.id), removed, cuts: gone.length };
}
