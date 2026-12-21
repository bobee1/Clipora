/**
 * Beat zoom and flash: on each beat a clip punches in, shakes or flashes white, and settles before the next.
 * The beats are kept with the clip as times inside it, so the hits travel with the clip; applying again lines them
 * up with the music where it is now.
 */
import type { AnimState } from './animation';
import { clipById } from './timeline';
import type { Clip, Id, Project } from './types';
import { velocityMarks } from './velocity';

export interface BeatHits {
  /** How hard each hit is, 0 (off) to 100. */
  zoom: number;
  shake: number;
  flash: number;
  every: 1 | 2 | 4;
  /** The music clip whose beats it follows, or a steady tempo. */
  source: Id | null;
  bpm?: number;
  /** Seconds into the clip at which it is hit. */
  hits: number[];
}

export type BeatHitOptions = Omit<BeatHits, 'hits'>;

export const DEFAULT_BEAT_HITS: BeatHitOptions = { zoom: 60, shake: 0, flash: 0, every: 1, source: null, bpm: 120 };

/** Kinds of clip that can be hit: anything with a picture of its own. */
export const canBeatHit = (c: Clip) => c.kind === 'video' || c.kind === 'image' || c.kind === 'color' || c.kind === 'compound';

const amount = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) / 100 : 0);

/** The most recent hit at or before lt (clip seconds), and how long ago it was; null when none is close. */
function lastHit(hits: number[], lt: number): number | null {
  let lo = 0;
  let hi = hits.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (hits[mid]! <= lt + 1e-9) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (found < 0) return null;
  const ago = lt - hits[found]!;
  return ago <= 0.6 ? ago : null;
}

/** A hit's punch: up in 40 ms, then dying away over about a quarter of a second. */
export function punch(ago: number): number {
  if (ago < 0) return 0;
  if (ago < 0.04) return ago / 0.04;
  if (ago >= 0.36) return 0;
  // Dies away, and is eased to exactly nothing by 0.36 s so the picture is still between beats.
  const tail = ago > 0.26 ? 1 - ((ago - 0.26) / 0.1) ** 2 * (3 - (2 * (ago - 0.26)) / 0.1) : 1;
  return Math.exp(-(ago - 0.04) / 0.1) * tail;
}

/** The zoom and shake of a clip's beat hits at lt, as an animation to combine with its own. */
export function beatHitAnim(c: Clip, lt: number): Partial<AnimState> | null {
  const h = c.beatHits;
  if (!h?.hits.length) return null;
  const ago = lastHit(h.hits, lt);
  if (ago === null) return null;
  const e = punch(ago);
  const z = amount(h.zoom);
  const s = amount(h.shake);
  const out: Partial<AnimState> = {};
  if (z > 0) out.scale = 1 + 0.22 * z * e;
  if (s > 0) {
    const w = 2 * Math.PI * ago;
    out.dx = 0.035 * s * e * Math.sin(w * 17 + 0.6);
    out.dy = 0.03 * s * e * Math.cos(w * 13 + 1.7);
    out.rotation = 3 * s * e * Math.sin(w * 11);
    // A shaken clip is pushed in a little so its edges stay off screen.
    out.scale = (out.scale ?? 1) * (1 + 0.08 * s * e);
  }
  return out;
}

/** How white the clip is at lt, 0 to about 0.85: at once on the beat, gone within a fifth of a second. */
export function beatFlashAt(c: Clip, lt: number): number {
  const h = c.beatHits;
  if (!h?.hits.length || !(h.flash > 0)) return 0;
  const ago = lastHit(h.hits, lt);
  if (ago === null || ago >= 0.3) return 0;
  return 0.85 * amount(h.flash) * Math.exp(-ago / 0.07);
}

/**
 * Puts beat hits on a clip from `beats` (timeline seconds). Returns false when the clip can't be hit, nothing is
 * turned on, or no beat falls inside it.
 */
export function setBeatHits(p: Project, id: Id, beats: number[], o: BeatHitOptions): boolean {
  const c = clipById(p, id);
  if (!c || !canBeatHit(c) || !(c.duration > 0)) return false;
  if (!(amount(o.zoom) || amount(o.shake) || amount(o.flash))) return false;
  const hits = velocityMarks(c.start, c.duration, beats, o.every).map((x) => +(x * c.duration).toFixed(4));
  if (!hits.length) return false;
  c.beatHits = {
    zoom: Math.round(amount(o.zoom) * 100),
    shake: Math.round(amount(o.shake) * 100),
    flash: Math.round(amount(o.flash) * 100),
    every: o.every,
    source: o.source,
    ...(o.source === null ? { bpm: Math.round(o.bpm ?? 120) } : {}),
    hits,
  };
  return true;
}

export function clearBeatHits(p: Project, id: Id): boolean {
  const c = clipById(p, id);
  if (!c?.beatHits) return false;
  delete c.beatHits;
  return true;
}

/** Keeps a clip's hits in step when its start is trimmed by `delta` or its end cut at `length` (clip seconds). */
export function trimBeatHits(c: Clip, delta: number, length: number): void {
  if (!c.beatHits) return;
  const hits = c.beatHits.hits.map((x) => +(x - delta).toFixed(4)).filter((x) => x > 1e-3 && x < length - 1e-3);
  if (hits.length) c.beatHits = { ...c.beatHits, hits };
  else delete c.beatHits;
}

/** Stretches a clip's hits with its length (a speed change), as keyframes are. */
export function scaleBeatHits(c: Clip, factor: number): void {
  if (!c.beatHits || !(factor > 0)) return;
  c.beatHits = { ...c.beatHits, hits: c.beatHits.hits.map((x) => +(x * factor).toFixed(4)) };
}
