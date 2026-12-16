import type { Clip, Id, Project } from './types';
import { beatTimes } from './audio';
import {
  clipById,
  clipEnd,
  clipsOnTrack,
  mainTrack,
  minDuration,
  moveClip,
  splitClip,
  trackById,
  trimBounds,
  trimClip,
  type MediaDuration,
} from './timeline';

/** How far past a clip's start the first beat it may end on must be, so no clip shrinks to a flash. */
export const MIN_BEAT_GAP = 0.25;

/** Beats closer than this are counted as one (two music tracks marking the same hit). */
const SAME_BEAT = 0.03;

/**
 * The beats to cut to: the marks on the music, as timeline times. Marks on clips on the main track are left out,
 * since those move as the main track is cut. With `sourceId`, only that clip's marks.
 */
export function musicBeats(p: Project, sourceId?: Id): number[] {
  const main = mainTrack(p).id;
  const out: number[] = [];
  for (const c of p.clips) {
    if (!c.beats?.length) continue;
    if (sourceId ? c.id !== sourceId : c.trackId === main) continue;
    out.push(...beatTimes(c));
  }
  out.sort((a, b) => a - b);
  const merged: number[] = [];
  for (const b of out) if (!merged.length || b - merged[merged.length - 1]! > SAME_BEAT) merged.push(b);
  return merged;
}

/** Clips with marks that beat sync can follow, music first. Main-track clips are left out (see musicBeats). */
export function beatSources(p: Project): Clip[] {
  const main = mainTrack(p).id;
  return p.clips
    .filter((c) => c.trackId !== main && c.beats?.length)
    .sort((a, b) => Number(b.kind === 'audio') - Number(a.kind === 'audio') || a.start - b.start);
}

export interface BeatSyncResult {
  /** Clips whose end now falls on a beat. */
  cut: number;
  /** Clips that ran out of picture before their beat, so they end on the last beat they could reach. */
  shortened: number;
  /** Clips left as they were: no beat they could reach, or past the last beat. */
  left: number;
}

function sorted(beats: number[]): number[] {
  return [...beats].sort((a, b) => a - b);
}

/**
 * Cuts clips on the main track so each one ends on a beat: the `every`-th beat after it starts (1 = the next beat,
 * 2 = every other beat, and so on). Clips are taken in order, so each one starts where the last one now ends.
 * A video that is too short to reach its beat ends on the latest beat it can reach. With `ids`, only those clips
 * are cut; with none, the whole main track.
 */
export function beatSync(
  p: Project,
  ids: Id[] | null,
  beats: number[],
  every: number,
  mediaDur: MediaDuration,
): BeatSyncResult {
  const res: BeatSyncResult = { cut: 0, shortened: 0, left: 0 };
  const main = mainTrack(p);
  if (main.locked) return res;
  const bs = sorted(beats);
  const n = Math.max(1, Math.round(every));
  const order = clipsOnTrack(p, main.id)
    .filter((c) => !ids || ids.includes(c.id))
    .map((c) => c.id);
  const gap = Math.max(MIN_BEAT_GAP, minDuration(p));
  for (const id of order) {
    const c = clipById(p, id);
    if (!c) continue;
    const ahead = bs.filter((b) => b > c.start + gap);
    const want = ahead[n - 1];
    if (want === undefined) {
      res.left++;
      continue;
    }
    const [, hi] = trimBounds(p, c, 'end', mediaDur);
    let target = want;
    let short = false;
    if (want > hi + 1e-6) {
      // Not enough picture: end on the latest of this clip's beats it can still reach, counting in steps of n.
      const reach = ahead.filter((b, i) => b <= hi + 1e-6 && (i + 1) % n === 0);
      const fallback = reach.length ? reach : ahead.filter((b) => b <= hi + 1e-6);
      const last = fallback[fallback.length - 1];
      if (last === undefined) {
        res.left++;
        continue;
      }
      target = last;
      short = true;
    }
    if (Math.abs(clipEnd(c) - target) < 1e-4) {
      if (short) res.shortened++;
      else res.cut++;
      continue;
    }
    if (trimClip(p, id, 'end', target, mediaDur)) {
      if (short) res.shortened++;
      else res.cut++;
    } else res.left++;
  }
  return res;
}

/**
 * Splits clips at the beats inside them, every `every`-th beat, so one long shot becomes a cut on each beat.
 * Returns the number of cuts made.
 */
export function splitOnBeats(p: Project, ids: Id[], beats: number[], every: number): number {
  const bs = sorted(beats);
  const n = Math.max(1, Math.round(every));
  const min = Math.max(minDuration(p), 0.1);
  let cuts = 0;
  for (const id of ids) {
    const c = clipById(p, id);
    if (!c || trackById(p, c.trackId)?.locked) continue;
    const start = c.start;
    const end = clipEnd(c);
    const inside = bs.filter((b) => b > start + min && b < end - min);
    // Cut from the right so the clip being cut keeps its id and start.
    const at = inside.filter((_, i) => (i + 1) % n === 0).reverse();
    for (const t of at) {
      if (splitClip(p, id, t)) cuts++;
    }
  }
  return cuts;
}

/**
 * Moves clips that sit above the main track (text, stickers, overlays, sound effects) so they start on beats.
 * The first clip goes to the beat nearest where it starts; each later one to the `every`-th beat after the one
 * before, so a row of stickers pops in one per beat. Clips on the main track are left alone. Returns clips moved.
 */
export function placeOnBeats(p: Project, ids: Id[], beats: number[], every: number): number {
  const bs = sorted(beats);
  if (!bs.length) return 0;
  const n = Math.max(1, Math.round(every));
  const main = mainTrack(p).id;
  const group = p.clips
    .filter((c) => ids.includes(c.id) && c.trackId !== main && !trackById(p, c.trackId)?.locked)
    .sort((a, b) => a.start - b.start);
  let moved = 0;
  let idx = -1;
  for (const c of group) {
    if (idx < 0) {
      idx = 0;
      for (let i = 1; i < bs.length; i++) if (Math.abs(bs[i]! - c.start) < Math.abs(bs[idx]! - c.start)) idx = i;
    } else {
      idx += n;
      if (idx >= bs.length) break;
    }
    const t = bs[idx]!;
    if (Math.abs(c.start - t) < 1e-4) continue;
    if (moveClip(p, c.id, t, c.trackId)) moved++;
  }
  return moved;
}

/** Typical (median) time between beats, in seconds, or undefined with fewer than two. */
export function beatSpacing(beats: number[]): number | undefined {
  if (beats.length < 2) return undefined;
  const bs = sorted(beats);
  const gaps: number[] = [];
  for (let i = 1; i < bs.length; i++) gaps.push(bs[i]! - bs[i - 1]!);
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}
