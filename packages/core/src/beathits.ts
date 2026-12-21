/**
 * Beat zoom, flash and glitch: on each beat a clip punches in, shakes, flashes white or glitches, and settles before
 * the next.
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
  /** A colour-split, sliced-picture glitch, 0 (off) to 100. Older projects have none. */
  glitch?: number;
  /** Text: a jump up and back down on each beat, 0 (off) to 100. */
  bounce?: number;
  /** Text: the colours it changes to, one beat after another; none keeps its own colour. */
  colors?: string[];
  every: 1 | 2 | 4;
  /** The music clip whose beats it follows, or a steady tempo. */
  source: Id | null;
  bpm?: number;
  /** Seconds into the clip at which it is hit. */
  hits: number[];
}

export type BeatHitOptions = Omit<BeatHits, 'hits'>;

export const DEFAULT_BEAT_HITS: BeatHitOptions = { zoom: 60, shake: 0, flash: 0, glitch: 0, every: 1, source: null, bpm: 120 };

/** Kinds of clip that can be hit: anything with a picture of its own, and titles and captions. */
export const canBeatHit = (c: Clip) => c.kind === 'video' || c.kind === 'image' || c.kind === 'color' || c.kind === 'compound' || c.kind === 'text';

/** Colour sets for text on the beat: it takes the next colour on each beat. */
export const BEAT_COLOR_SETS: readonly { id: string; name: string; colors: readonly string[] }[] = [
  { id: 'bright', name: 'Bright', colors: ['#ffd23f', '#ff4d8d', '#3ad1ff', '#7cff6b'] },
  { id: 'warm', name: 'Warm', colors: ['#ffb347', '#ff6b4a', '#ffd23f', '#ff8fb1'] },
  { id: 'cool', name: 'Cool', colors: ['#5ee7ff', '#8f7bff', '#4dffb8', '#ffffff'] },
  { id: 'mono', name: 'White and yellow', colors: ['#ffffff', '#ffe14d'] },
];

/** The colour set a list of colours is, if any. */
export function beatColorSetOf(colors: readonly string[] | undefined): string | null {
  if (!colors?.length) return null;
  return BEAT_COLOR_SETS.find((s) => s.colors.length === colors.length && s.colors.every((x, i) => x === colors[i]))?.id ?? null;
}

const amount = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) / 100 : 0);

/** The index of the most recent hit at or before lt (clip seconds), or -1. */
function lastHitIndex(hits: number[], lt: number): number {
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
  return found;
}

/** How long ago the most recent hit at or before lt was; null when none is close. */
function lastHit(hits: number[], lt: number): number | null {
  const i = lastHitIndex(hits, lt);
  if (i < 0) return null;
  const ago = lt - hits[i]!;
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

/** How long a bounce lasts, up and down, in seconds. */
export const BOUNCE_LENGTH = 0.32;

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
  const b = amount(h.bounce ?? 0);
  // A jump: up and back down within a third of a second, smooth at both ends.
  if (b > 0 && ago < BOUNCE_LENGTH) out.dy = -0.06 * b * Math.sin((Math.PI * ago) / BOUNCE_LENGTH);
  if (s > 0) {
    const w = 2 * Math.PI * ago;
    out.dx = 0.035 * s * e * Math.sin(w * 17 + 0.6);
    out.dy = (out.dy ?? 0) + 0.03 * s * e * Math.cos(w * 13 + 1.7);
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

/** The colour text takes at lt: from the first beat on, the next colour of its set on each beat; null before. */
export function beatColorAt(c: Clip, lt: number): string | null {
  const h = c.beatHits;
  if (!h?.hits.length || !h.colors?.length) return null;
  const i = lastHitIndex(h.hits, lt);
  return i < 0 ? null : h.colors[i % h.colors.length]!;
}

/** How long a glitch lasts after its beat, in seconds. */
export const GLITCH_LENGTH = 0.3;
/** A glitch's picture changes this many times a second, so it jumps rather than slides. */
export const GLITCH_STEPS = 24;

/**
 * The glitch at lt: its strength (0 to 1) and a number that picks its pattern, or null when there is none. It is at
 * full strength for the first 0.12 s and fades out by 0.3 s; the pattern changes 24 times a second and is the same
 * every time that moment is drawn, so the preview and the export match.
 */
export function beatGlitchAt(c: Clip, lt: number): { strength: number; seed: number } | null {
  const h = c.beatHits;
  const g = amount(h?.glitch ?? 0);
  if (!h?.hits.length || !(g > 0)) return null;
  const i = lastHitIndex(h.hits, lt);
  if (i < 0) return null;
  const ago = lt - h.hits[i]!;
  if (ago >= GLITCH_LENGTH) return null;
  const fade = ago < 0.12 ? 1 : Math.max(0, 1 - (ago - 0.12) / (GLITCH_LENGTH - 0.12));
  const strength = g * fade;
  if (strength < 0.02) return null;
  return { strength, seed: i * 131 + Math.floor(ago * GLITCH_STEPS) + 1 };
}

export interface GlitchSlice {
  /** Rows from y0 up to (not including) y1, in pixels. */
  y0: number;
  y1: number;
  /** How far the rows are pushed sideways, in pixels. */
  dx: number;
}

export interface GlitchPattern {
  /** How far red is moved right and blue left, in pixels. */
  split: number;
  slices: GlitchSlice[];
}

/** A small repeatable random number maker (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The glitch drawn on a w by h picture: the colours pulled apart sideways, and two to five bands of rows pushed left
 * or right. Stronger glitches split further and push the bands further.
 */
export function glitchPattern(strength: number, seed: number, w: number, h: number): GlitchPattern {
  const e = Math.max(0, Math.min(1, strength));
  const r = seeded(seed);
  const split = Math.round(e * 0.02 * w * (0.6 + 0.4 * r()));
  const n = 2 + Math.floor(r() * 4);
  const slices: GlitchSlice[] = [];
  for (let k = 0; k < n; k++) {
    const y0 = Math.floor(r() * h);
    const y1 = Math.min(h, y0 + Math.max(1, Math.round(h * (0.02 + 0.1 * r()))));
    const dx = Math.round((r() * 2 - 1) * e * 0.08 * w);
    if (dx !== 0) slices.push({ y0, y1, dx });
  }
  return { split, slices };
}

/** Writes the glitched picture of `src` into `out` (both W by H RGBA). Edges repeat rather than wrap. */
export function glitchPixels(src: Uint8ClampedArray | Uint8Array, out: Uint8ClampedArray | Uint8Array, W: number, H: number, pat: GlitchPattern): void {
  const shift = new Int32Array(H);
  for (const sl of pat.slices) for (let y = sl.y0; y < sl.y1 && y < H; y++) shift[y] = sl.dx;
  const d = pat.split;
  const last = W - 1;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    const sx = shift[y]!;
    for (let x = 0; x < W; x++) {
      const gx = x - sx;
      const r = (row + (gx - d < 0 ? 0 : gx - d > last ? last : gx - d)) * 4;
      const g = (row + (gx < 0 ? 0 : gx > last ? last : gx)) * 4;
      const b = (row + (gx + d < 0 ? 0 : gx + d > last ? last : gx + d)) * 4;
      const o = (row + x) * 4;
      out[o] = src[r]!;
      out[o + 1] = src[g + 1]!;
      out[o + 2] = src[b + 2]!;
      const a0 = src[r + 3]!;
      const a1 = src[g + 3]!;
      const a2 = src[b + 3]!;
      out[o + 3] = a0 > a1 ? (a0 > a2 ? a0 : a2) : a1 > a2 ? a1 : a2;
    }
  }
}

/**
 * Puts beat hits on a clip from `beats` (timeline seconds). Returns false when the clip can't be hit, nothing is
 * turned on, or no beat falls inside it.
 */
export function setBeatHits(p: Project, id: Id, beats: number[], o: BeatHitOptions): boolean {
  const c = clipById(p, id);
  if (!c || !canBeatHit(c) || !(c.duration > 0)) return false;
  const text = c.kind === 'text';
  // Text has no picture to flash or glitch; it bounces and changes colour instead, which pictures don't.
  const flash = text ? 0 : amount(o.flash);
  const glitch = text ? 0 : amount(o.glitch ?? 0);
  const bounce = text ? amount(o.bounce ?? 0) : 0;
  const colors = text && o.colors?.length ? [...o.colors] : undefined;
  if (!(amount(o.zoom) || amount(o.shake) || flash || glitch || bounce || colors)) return false;
  const hits = velocityMarks(c.start, c.duration, beats, o.every).map((x) => +(x * c.duration).toFixed(4));
  if (!hits.length) return false;
  c.beatHits = {
    zoom: Math.round(amount(o.zoom) * 100),
    shake: Math.round(amount(o.shake) * 100),
    flash: Math.round(flash * 100),
    glitch: Math.round(glitch * 100),
    ...(text ? { bounce: Math.round(bounce * 100) } : {}),
    ...(colors ? { colors } : {}),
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
