import type { Clip, Id } from './types';
import { curveSpeedAt } from './speed';
import type { Similarity } from './flow';
import { qualityOn, sameQuality, type ClipQuality } from './quality';
import { eraseOf, sameErase, type ClipErase } from './erase';

// ---------------- stabilize ----------------

export type StabilizeLevel = 'least' | 'recommended' | 'most';

export const STABILIZE_LEVELS: { id: StabilizeLevel; label: string; hint: string; sigma: number; maxZoom: number }[] = [
  { id: 'least', label: 'Least crop', hint: 'Takes out small shakes and keeps nearly the whole picture', sigma: 0.25, maxZoom: 1.06 },
  { id: 'recommended', label: 'Recommended', hint: 'Smooths handheld shots with a little zoom', sigma: 0.7, maxZoom: 1.12 },
  { id: 'most', label: 'Most stable', hint: 'Holds the shot as steady as it can, with more zoom', sigma: 2.2, maxZoom: 1.22 },
];

export function stabilizeLevel(id: StabilizeLevel | undefined) {
  return STABILIZE_LEVELS.find((l) => l.id === id);
}

/** How the picture moved from one analysed frame to the next: shift in shares of width and height, turn in radians, zoom as a log. */
export interface FrameStep {
  dx: number;
  dy: number;
  rot: number;
  zoom: number;
}

/** A step from a fitted similarity measured on a w × h picture. */
export function stepFromSimilarity(s: Similarity, w: number, h: number): FrameStep {
  const sc = Math.hypot(s.a, s.b) || 1;
  return { dx: s.tx / w, dy: s.ty / h, rot: Math.atan2(s.b, s.a), zoom: Math.log(sc) };
}

/** The correction for one frame: move the picture by (dx, dy) shares, turn it, scale it by `scale`, then zoom the whole by `zoom`. */
export interface Correction {
  dx: number;
  dy: number;
  rot: number;
  scale: number;
  zoom: number;
}

const NONE: Correction = { dx: 0, dy: 0, rot: 0, scale: 1, zoom: 1 };

function gauss(v: number[], sigma: number): number[] {
  if (sigma <= 0) return v.slice();
  const r = Math.ceil(sigma * 3);
  const k: number[] = [];
  for (let i = -r; i <= r; i++) k.push(Math.exp((-i * i) / (2 * sigma * sigma)));
  return v.map((_, i) => {
    let s = 0, w = 0;
    for (let j = -r; j <= r; j++) {
      // Mirror at the ends so the first and last frames are smoothed too, not pinned to the shaky path.
      let q = i + j;
      if (q < 0) q = -q;
      if (q >= v.length) q = 2 * (v.length - 1) - q;
      q = Math.max(0, Math.min(v.length - 1, q));
      s += v[q]! * k[j + r]!;
      w += k[j + r]!;
    }
    return s / w;
  });
}

/** Zoom needed so the corrected picture still covers the whole frame (aspect = width / height). */
export function coverZoom(c: { dx: number; dy: number; rot: number; scale: number }, aspect: number): number {
  const W = aspect / 2, H = 0.5;
  const cos = Math.cos(-c.rot), sin = Math.sin(-c.rot);
  const tx = c.dx * aspect, ty = c.dy;
  const fits = (z: number) => {
    for (const [qx, qy] of [[-W, -H], [W, -H], [W, H], [-W, H]] as const) {
      const ux = qx / z - tx, uy = qy / z - ty;
      const sx = (cos * ux - sin * uy) / c.scale, sy = (sin * ux + cos * uy) / c.scale;
      if (Math.abs(sx) > W + 1e-9 || Math.abs(sy) > H + 1e-9) return false;
    }
    return true;
  };
  if (fits(1)) return 1;
  let lo = 1, hi = 4;
  if (!fits(hi)) return hi;
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    if (fits(m)) hi = m;
    else lo = m;
  }
  return hi;
}

/**
 * Corrections for each analysed frame. steps[i] is the move from frame i to frame i+1, so there is one more frame than steps.
 * The camera's path is smoothed; each frame is moved from where it was to where the smooth path has it.
 * One zoom for the whole clip hides the edges; if that would pass the level's limit, the correction is eased until it fits.
 */
export function stabilizeCorrections(steps: FrameStep[], fps: number, level: StabilizeLevel, aspect: number): Correction[] {
  const L = stabilizeLevel(level);
  if (!L || !steps.length) return steps.length ? [] : [NONE];
  const px = [0], py = [0], pr = [0], pz = [0];
  for (const s of steps) {
    // Each step is measured in the previous frame's own view; turn its shift into the first frame's view.
    const r = pr[pr.length - 1]!;
    const sx = s.dx * aspect, sy = s.dy;
    px.push(px[px.length - 1]! + (Math.cos(r) * sx - Math.sin(r) * sy) / aspect);
    py.push(py[py.length - 1]! + Math.sin(r) * sx + Math.cos(r) * sy);
    pr.push(r + s.rot);
    pz.push(pz[pz.length - 1]! + s.zoom);
  }
  const sigma = L.sigma * fps;
  const [sx, sy, sr, sz] = [gauss(px, sigma), gauss(py, sigma), gauss(pr, sigma), gauss(pz, sigma)];
  const make = (k: number) =>
    px.map((_, i) => ({ dx: (sx[i]! - px[i]!) * k, dy: (sy[i]! - py[i]!) * k, rot: (sr[i]! - pr[i]!) * k, scale: Math.exp((sz[i]! - pz[i]!) * k) }));
  const zoomOf = (cs: ReturnType<typeof make>) => cs.reduce((m, c) => Math.max(m, coverZoom(c, aspect)), 1);
  let k = 1;
  let cs = make(1);
  let z = zoomOf(cs);
  if (z > L.maxZoom) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 16; i++) {
      const m = (lo + hi) / 2;
      if (zoomOf(make(m)) <= L.maxZoom) lo = m;
      else hi = m;
    }
    k = lo;
    cs = make(k);
    z = zoomOf(cs);
  }
  return cs.map((c) => ({ ...c, zoom: z }));
}

/** The correction at source time t, between analysed frames. */
export function correctionAt(cs: Correction[], fps: number, t: number): Correction {
  if (!cs.length) return NONE;
  const x = Math.max(0, Math.min(cs.length - 1, t * fps));
  const i = Math.floor(x), j = Math.min(cs.length - 1, i + 1), f = x - i;
  const a = cs[i]!, b = cs[j]!;
  return { dx: a.dx + (b.dx - a.dx) * f, dy: a.dy + (b.dy - a.dy) * f, rot: a.rot + (b.rot - a.rot) * f, scale: a.scale + (b.scale - a.scale) * f, zoom: a.zoom };
}

/** How many frames a second to analyse a video at, from its own frame rate. */
export function analysisFps(sourceFps: number): number {
  return Math.max(10, Math.min(30, Math.round(sourceFps || 30)));
}

export function canStabilize(c: Clip): boolean {
  return c.kind === 'video';
}

// ---------------- smooth slow motion and motion blur ----------------

export type SmoothMode = 'blend' | 'flow';
export const SMOOTH_MODES: { id: SmoothMode; label: string; hint: string }[] = [
  { id: 'blend', label: 'Frame blending', hint: 'Fades between frames. Quick, softer on fast motion' },
  { id: 'flow', label: 'Optical flow', hint: 'Draws new in-between frames from the motion. Sharpest' },
];

export type BlurDirection = 'both' | 'forward' | 'backward';
export const BLUR_DIRECTIONS: { id: BlurDirection; label: string }[] = [
  { id: 'both', label: 'Both ways' },
  { id: 'forward', label: 'Forward' },
  { id: 'backward', label: 'Backward' },
];

export interface ClipMotionBlur {
  /** Length of the blur, 1 to 100 (100 is a whole frame's motion). */
  amount: number;
  /** How much of the blurred picture shows over the sharp one, 1 to 100. */
  blend: number;
  direction: BlurDirection;
}

export const DEFAULT_MOTION_BLUR: ClipMotionBlur = { amount: 50, blend: 100, direction: 'both' };

/** What the clip's processed copy holds, and where it came from. */
export interface ClipProcessed {
  /** The file the copy was made from, and the clip's in point in it. */
  mediaId: Id;
  inPoint: number;
  /** The part of that file the copy covers; the copy's time 0 is `from`. */
  from: number;
  to: number;
  smooth?: SmoothMode;
  /** Frame rate of the copy. */
  fps: number;
  blur?: ClipMotionBlur;
  /** Noise reduction, flicker removal and enhance in the copy. */
  quality?: ClipQuality;
  /** AI remove: the marks whose contents were taken out of the copy. */
  erase?: ClipErase;
}

/** The slowest speed a clip plays at anywhere. */
export function slowestSpeed(c: Clip): number {
  if (!c.speedCurve) return c.speed;
  let m = Infinity;
  for (let i = 0; i <= 64; i++) m = Math.min(m, curveSpeedAt(c.speedCurve, i / 64));
  return m;
}

export function canSmooth(c: Clip): boolean {
  return c.kind === 'video' && slowestSpeed(c) < 0.999;
}

/** Frame rate a smoothed copy needs so the slowest part still plays a new frame each project frame. */
export function smoothFps(c: Clip, projectFps: number, sourceFps: number): number {
  const need = Math.ceil(projectFps / Math.max(0.05, slowestSpeed(c)));
  return Math.max(Math.round(sourceFps) || 30, Math.min(120, need));
}

export function sameBlur(a: ClipMotionBlur | undefined, b: ClipMotionBlur | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.amount === b.amount && a.blend === b.blend && a.direction === b.direction;
}

/** True when the clip's processed copy matches what it asks for (no copy needed counts as matching). */
export function processedUpToDate(c: Clip): boolean {
  const smooth = c.smooth && canSmooth(c) ? c.smooth : undefined;
  const erase = c.kind === 'video' ? eraseOf(c) : null;
  if (!smooth && !c.motionBlur && !qualityOn(c.quality) && !erase) return !c.processed;
  const p = c.processed;
  if (!p) return false;
  return p.smooth === smooth && sameBlur(p.blur, c.motionBlur) && sameQuality(p.quality, c.quality) && sameErase(p.erase, erase);
}

/** Where frames sit between two source frames: frame index k and the share f of the way to k+1. */
export function framePair(t: number, fps: number): { k: number; f: number } {
  const x = t * fps;
  const k = Math.floor(x + 1e-6);
  return { k, f: Math.max(0, Math.min(1, x - k)) };
}
