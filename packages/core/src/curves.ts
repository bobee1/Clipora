import type { Ease, Keyframe } from './types';

/**
 * A speed curve between two keyframes, as the two handles of a cubic Bézier from (0, 0) to (1, 1):
 * [x1, y1, x2, y2]. x is time through the move, y is how far along the change is. The x values stay within
 * 0 to 1 so time never runs backwards; y can go past either end, which makes a move overshoot or pull back.
 */
export type Bezier = [number, number, number, number];

export const Y_MIN = -1;
export const Y_MAX = 2;

export function clampBezier(b: readonly number[]): Bezier {
  const x = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
  const y = (v: number) => Math.min(Y_MAX, Math.max(Y_MIN, Number.isFinite(v) ? v : 0));
  return [+x(b[0]!).toFixed(4), +y(b[1]!).toFixed(4), +x(b[2]!).toFixed(4), +y(b[3]!).toFixed(4)];
}

const bez = (a: number, b: number, u: number) => 3 * a * u * (1 - u) * (1 - u) + 3 * b * u * u * (1 - u) + u * u * u;
const dBez = (a: number, b: number, u: number) => 3 * a * (1 - u) * (1 - u) + 6 * (b - a) * u * (1 - u) + 3 * (1 - b) * u * u;

/** The curve's parameter u at which its x equals x. */
function solveU(x1: number, x2: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let u = x;
  for (let i = 0; i < 8; i++) {
    const err = bez(x1, x2, u) - x;
    if (Math.abs(err) < 1e-7) return u;
    const d = dBez(x1, x2, u);
    if (Math.abs(d) < 1e-6) break;
    u -= err / d;
    if (u < 0 || u > 1) break;
  }
  // Fall back to halving, which always works since x rises with u.
  let lo = 0;
  let hi = 1;
  u = x;
  for (let i = 0; i < 40; i++) {
    const v = bez(x1, x2, u);
    if (Math.abs(v - x) < 1e-7) break;
    if (v < x) lo = u;
    else hi = u;
    u = (lo + hi) / 2;
  }
  return u;
}

/** How far along the change is (0 to 1, or past either end) at fraction x of the time. */
export function bezierAt(b: Bezier, x: number): number {
  const t = Math.min(1, Math.max(0, x));
  const [x1, y1, x2, y2] = b;
  if (x1 === y1 && x2 === y2) return t;
  return bez(y1, y2, solveU(x1, x2, t));
}

export interface CurvePreset {
  id: string;
  label: string;
  /** Older keyframes store these four by name; the rest are stored as a custom curve. */
  ease?: Exclude<Ease, 'custom'>;
  curve: Bezier;
}

/** The curves offered in the curve editor. Linear, the three cubic eases and Hold keep their old names. */
export const CURVE_PRESETS: CurvePreset[] = [
  { id: 'linear', label: 'Linear', ease: 'linear', curve: [0, 0, 1, 1] },
  { id: 'easeIn', label: 'Ease in', ease: 'easeIn', curve: [1 / 3, 0, 2 / 3, 0] },
  { id: 'easeOut', label: 'Ease out', ease: 'easeOut', curve: [1 / 3, 1, 2 / 3, 1] },
  { id: 'easeInOut', label: 'Ease in and out', ease: 'easeInOut', curve: [0.65, 0, 0.35, 1] },
  { id: 'smooth', label: 'Smooth', curve: [0.25, 0.1, 0.25, 1] },
  { id: 'gentleIn', label: 'Gentle in', curve: [0.42, 0, 1, 1] },
  { id: 'gentleOut', label: 'Gentle out', curve: [0, 0, 0.58, 1] },
  { id: 'rushIn', label: 'Rush in', curve: [0.7, 0, 0.84, 0] },
  { id: 'rushOut', label: 'Rush out', curve: [0.16, 1, 0.3, 1] },
  { id: 'snap', label: 'Snap', curve: [0.9, 0, 0.1, 1] },
  { id: 'pullBack', label: 'Pull back', curve: [0.36, 0, 0.66, -0.56] },
  { id: 'overshoot', label: 'Overshoot', curve: [0.34, 1.56, 0.64, 1] },
  { id: 'spring', label: 'Spring', curve: [0.68, -0.6, 0.32, 1.6] },
  { id: 'hold', label: 'Hold', ease: 'hold', curve: [0, 0, 1, 1] },
];

export const presetById = (id: string) => CURVE_PRESETS.find((p) => p.id === id);

const same = (a: readonly number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 1e-3);

/** The preset a keyframe's curve matches, if any. */
export function presetOf(k: Pick<Keyframe, 'ease' | 'curve'>): CurvePreset | undefined {
  if (k.ease !== 'custom') return presetById(k.ease);
  return k.curve ? CURVE_PRESETS.find((p) => !p.ease && same(p.curve, k.curve!)) : undefined;
}

/** Name shown for a keyframe's curve. */
export function curveLabel(k: Pick<Keyframe, 'ease' | 'curve'>): string {
  return presetOf(k)?.label ?? 'Custom';
}

/**
 * The keyframe's curve as a Bézier, for drawing and for splitting exactly. Null for Hold and for Ease in and out,
 * whose built-in shape (two joined halves) is not a single Bézier.
 */
export function bezierOf(k: Pick<Keyframe, 'ease' | 'curve'>): Bezier | null {
  switch (k.ease) {
    case 'linear':
      return [0, 0, 1, 1];
    case 'easeIn':
      return [1 / 3, 0, 2 / 3, 0];
    case 'easeOut':
      return [1 / 3, 1, 2 / 3, 1];
    case 'custom':
      return k.curve ? [...k.curve] as Bezier : [0, 0, 1, 1];
    default:
      return null;
  }
}

/** Points along a keyframe's curve, x and y from 0 to 1 (y can go past), for drawing it. */
export function curvePoints(k: Pick<Keyframe, 'ease' | 'curve'>, n = 48): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const x = i / n;
    out.push([x, easeKey(k, x)]);
  }
  return out;
}

/** How far along the change is at fraction x of the time, for a keyframe's ease. */
export function easeKey(k: Pick<Keyframe, 'ease' | 'curve'>, x: number): number {
  const t = Math.min(1, Math.max(0, x));
  switch (k.ease) {
    case 'linear':
      return t;
    case 'easeIn':
      return t * t * t;
    case 'easeOut':
      return 1 - (1 - t) ** 3;
    case 'easeInOut':
      return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    case 'hold':
      return 0;
    case 'custom':
      return k.curve ? bezierAt(k.curve, t) : t;
  }
}

function lerp(a: [number, number], b: [number, number], u: number): [number, number] {
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
}

/**
 * Cuts a curve at fraction s of its time. Returns the two halves, each scaled back to run from (0, 0) to (1, 1),
 * and how far along the change the cut falls. A half whose change is zero comes back linear (it doesn't move).
 */
export function splitBezier(b: Bezier, s: number): { left: Bezier; right: Bezier; y: number } {
  const [x1, y1, x2, y2] = b;
  const u = solveU(x1, x2, s);
  const p0: [number, number] = [0, 0];
  const p1: [number, number] = [x1, y1];
  const p2: [number, number] = [x2, y2];
  const p3: [number, number] = [1, 1];
  const a = lerp(p0, p1, u);
  const m = lerp(p1, p2, u);
  const c = lerp(p2, p3, u);
  const d = lerp(a, m, u);
  const e = lerp(m, c, u);
  const f = lerp(d, e, u);
  const sx = f[0];
  const sy = f[1];
  const norm = (pts: [number, number][], ox: number, oy: number, w: number, h: number): Bezier => {
    if (Math.abs(h) < 1e-9 || w < 1e-9) return [0, 0, 1, 1];
    return [(pts[0]![0] - ox) / w, (pts[0]![1] - oy) / h, (pts[1]![0] - ox) / w, (pts[1]![1] - oy) / h];
  };
  return {
    left: norm([a, d], 0, 0, sx, sy),
    right: norm([e, c], sx, sy, 1 - sx, 1 - sy),
    y: sy,
  };
}
