import { hasWheels, wheelsAt } from './wheels';
import type { Clip, CurveChannel, CurvePoint } from './types';

/**
 * Colour curves: a luminance curve that moves all three channels together, and one curve each for red, green and
 * blue. A curve is a list of points from input to output, both 0..1, joined by a smooth line that never overshoots
 * between points (monotone cubic). The grading pass reads them through a 256-step table.
 */
export const CURVE_CHANNELS: { id: CurveChannel; label: string; swatch: string }[] = [
  { id: 'master', label: 'Luminance', swatch: '#ffffff' },
  { id: 'red', label: 'Red', swatch: '#ff5b5b' },
  { id: 'green', label: 'Green', swatch: '#4fd46a' },
  { id: 'blue', label: 'Blue', swatch: '#5b8cff' },
];
export const CURVE_CHANNEL_IDS: CurveChannel[] = CURVE_CHANNELS.map((c) => c.id);

/** The straight line that changes nothing. */
export const IDENTITY_CURVE: CurvePoint[] = [
  [0, 0],
  [1, 1],
];
/** Points closer than this in input are not allowed, so each keeps a place on the line. */
export const CURVE_MIN_GAP = 0.02;
export const CURVE_MAX_POINTS = 16;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** Sorted by input, kept in range, with points too close together merged, at least two points. */
export function cleanCurve(points: CurvePoint[]): CurvePoint[] {
  const pts = points
    .map(([x, y]) => [r4(clamp01(x)), r4(clamp01(y))] as CurvePoint)
    .sort((a, b) => a[0] - b[0]);
  const out: CurvePoint[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && p[0] - last[0] < CURVE_MIN_GAP - 1e-9) continue;
    out.push(p);
  }
  if (out.length === 0) return IDENTITY_CURVE.map((p) => [...p] as CurvePoint);
  if (out.length === 1) {
    const [x, y] = out[0]!;
    return x < 0.5 ? [[x, y], [1, 1]] : [[0, 0], [x, y]];
  }
  return out.slice(0, CURVE_MAX_POINTS);
}

export function isIdentityCurve(points: CurvePoint[] | undefined): boolean {
  if (!points) return true;
  const ys = curveTable(points, 33);
  return ys.every((y, i) => Math.abs(y - i / 32) < 1e-4);
}

/**
 * The curve's output at input x: flat before the first point and after the last, and a monotone cubic between
 * points (Fritsch and Carlson), so a smooth S never swings past its points.
 */
export function curveAt(points: CurvePoint[], x: number): number {
  const p = points;
  const n = p.length;
  if (n === 0) return x;
  if (x <= p[0]![0]) return p[0]![1];
  if (x >= p[n - 1]![0]) return p[n - 1]![1];
  const m = tangents(p);
  let i = 0;
  while (i < n - 2 && x > p[i + 1]![0]) i++;
  const [x0, y0] = p[i]!;
  const [x1, y1] = p[i + 1]!;
  const h = x1 - x0;
  const t = (x - x0) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  const v = (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m[i]! + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m[i + 1]!;
  return clamp01(v);
}

function tangents(p: CurvePoint[]): number[] {
  const n = p.length;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1]![1] - p[i]![1]) / (p[i + 1]![0] - p[i]![0]));
  const m: number[] = new Array(n).fill(0);
  m[0] = d[0]!;
  m[n - 1] = d[n - 2]!;
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i]! / d[i]!;
    const b = m[i + 1]! / d[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      m[i] = k * a * d[i]!;
      m[i + 1] = k * b * d[i]!;
    }
  }
  return m;
}

/** The curve sampled at n evenly spaced inputs from 0 to 1. */
export function curveTable(points: CurvePoint[], n = 256): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(curveAt(points, i / (n - 1)));
  return out;
}

export function curveOf(c: Pick<Clip, 'curves'>, ch: CurveChannel): CurvePoint[] {
  return c.curves?.[ch] ?? IDENTITY_CURVE;
}

export function hasCurves(c: Pick<Clip, 'curves'>, ch?: CurveChannel): boolean {
  if (ch) return !!c.curves?.[ch];
  return !!c.curves && Object.keys(c.curves).length > 0;
}

/** Stores one channel's curve, dropping it, and the whole setting, when it changes nothing. */
export function setCurve(c: Clip, ch: CurveChannel, points: CurvePoint[]): void {
  const clean = cleanCurve(points);
  const curves = { ...(c.curves ?? {}) };
  if (isIdentityCurve(clean)) delete curves[ch];
  else curves[ch] = clean;
  if (Object.keys(curves).length) c.curves = curves;
  else delete c.curves;
}

export function resetCurves(c: Clip, ch?: CurveChannel): void {
  if (!c.curves) return;
  if (!ch) {
    delete c.curves;
    return;
  }
  const curves = { ...c.curves };
  delete curves[ch];
  if (Object.keys(curves).length) c.curves = curves;
  else delete c.curves;
}

/** Adds a point at input x on the line as it is, unless one is already that close. Returns the new list and its index. */
export function addCurvePoint(points: CurvePoint[], x: number, y?: number): { points: CurvePoint[]; index: number } | null {
  if (points.length >= CURVE_MAX_POINTS) return null;
  const px = r4(clamp01(x));
  if (points.some((p) => Math.abs(p[0] - px) < CURVE_MIN_GAP)) return null;
  const py = r4(clamp01(y ?? curveAt(points, px)));
  const next = [...points.map((p) => [...p] as CurvePoint), [px, py] as CurvePoint].sort((a, b) => a[0] - b[0]);
  return { points: next, index: next.findIndex((p) => p[0] === px) };
}

/** Moves one point, keeping it between its neighbours. */
export function moveCurvePoint(points: CurvePoint[], i: number, x: number, y: number): CurvePoint[] {
  const lo = i > 0 ? points[i - 1]![0] + CURVE_MIN_GAP : 0;
  const hi = i < points.length - 1 ? points[i + 1]![0] - CURVE_MIN_GAP : 1;
  return points.map((p, j) => (j === i ? [r4(Math.max(lo, Math.min(hi, x))), r4(clamp01(y))] : [...p]) as CurvePoint);
}

/** Takes a point away; the line always keeps at least two. */
export function removeCurvePoint(points: CurvePoint[], i: number): CurvePoint[] {
  if (points.length <= 2) return points;
  return points.filter((_, j) => j !== i);
}

/**
 * The table the shader reads: 256 RGBA texels, where red, green and blue hold each channel's result after the
 * luminance curve, and alpha is unused. Null when no curve changes anything.
 */
export function curvesLut(c: Pick<Clip, 'curves' | 'wheels'>): Uint8Array | null {
  const wheels = hasWheels(c) ? c.wheels : undefined;
  if (!hasCurves(c) && !wheels) return null;
  const m = curveOf(c, 'master');
  const chans = [curveOf(c, 'red'), curveOf(c, 'green'), curveOf(c, 'blue')];
  const out = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    // The colour wheels come first, each channel on its own, then the luminance curve and each channel's curve.
    for (let ch = 0 as 0 | 1 | 2; ch < 3; ch++) {
      const x = wheels ? wheelsAt(wheels, ch, i / 255) : i / 255;
      out[i * 4 + ch] = Math.round(curveAt(chans[ch]!, curveAt(m, x)) * 255);
    }
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** A few starting shapes for the luminance curve. */
export const CURVE_SHAPES: { id: string; label: string; points: CurvePoint[] }[] = [
  { id: 'contrast', label: 'More contrast', points: [[0, 0], [0.25, 0.18], [0.75, 0.82], [1, 1]] },
  { id: 'soft', label: 'Less contrast', points: [[0, 0.06], [0.25, 0.3], [0.75, 0.72], [1, 0.95]] },
  { id: 'brighten', label: 'Brighten', points: [[0, 0], [0.45, 0.58], [1, 1]] },
  { id: 'darken', label: 'Darken', points: [[0, 0], [0.55, 0.42], [1, 1]] },
  { id: 'fade', label: 'Faded blacks', points: [[0, 0.12], [0.3, 0.32], [1, 1]] },
  { id: 'invert', label: 'Negative', points: [[0, 1], [1, 0]] },
];
