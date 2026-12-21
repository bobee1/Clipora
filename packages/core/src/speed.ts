/**
 * Speed: a constant rate (0.1x to 100x) or a speed curve, which changes the rate across the clip. A curve is a few
 * points over the clip's length (x from 0 to 1) with a speed each (0.1x to 10x), joined by a smooth line on a log
 * scale. Every part of the app turns timeline time into source time through `remap`, so picture, sound, thumbnails,
 * split and trim all agree.
 */
export const SPEED_MIN = 0.1;
export const SPEED_MAX = 100;
export const CURVE_MIN = 0.1;
export const CURVE_MAX = 10;

export type CurveId = 'custom' | 'montage' | 'hero' | 'bullet' | 'jumpcut' | 'flashin' | 'flashout' | 'velocity';

export interface SpeedPoint {
  /** Where along the clip, from 0 (start) to 1 (end). */
  x: number;
  /** Speed there, as a multiple of normal. */
  y: number;
}

export interface SpeedCurve {
  id: CurveId;
  points: SpeedPoint[];
}

const P = (...xy: number[]): SpeedPoint[] => {
  const out: SpeedPoint[] = [];
  for (let i = 0; i < xy.length; i += 2) out.push({ x: xy[i]!, y: xy[i + 1]! });
  return out;
};

export const CURVES: readonly { id: CurveId; name: string; hint: string; points: SpeedPoint[] }[] = [
  { id: 'custom', name: 'Custom', hint: 'Shape your own', points: P(0, 1, 0.25, 1, 0.5, 1, 0.75, 1, 1, 1) },
  { id: 'montage', name: 'Montage', hint: 'Fast, slow, fast', points: P(0, 1, 0.18, 3, 0.38, 0.5, 0.62, 0.5, 0.82, 3, 1, 1) },
  { id: 'hero', name: 'Hero', hint: 'Slow motion in the middle', points: P(0, 1, 0.3, 1, 0.42, 0.25, 0.58, 0.25, 0.7, 1, 1, 1) },
  { id: 'bullet', name: 'Bullet', hint: 'Fast with a deep slow-down', points: P(0, 3, 0.33, 3, 0.45, 0.2, 0.55, 0.2, 0.67, 3, 1, 3) },
  { id: 'jumpcut', name: 'Jump cut', hint: 'A burst of speed', points: P(0, 1, 0.4, 1, 0.48, 6, 0.52, 6, 0.6, 1, 1, 1) },
  { id: 'flashin', name: 'Flash in', hint: 'Starts fast, settles', points: P(0, 6, 0.35, 3, 0.6, 1, 1, 1) },
  { id: 'flashout', name: 'Flash out', hint: 'Settles, then speeds off', points: P(0, 1, 0.4, 1, 0.65, 3, 1, 6) },
];

export function curveById(id: string | undefined) {
  return CURVES.find((c) => c.id === id);
}

export function presetCurve(id: CurveId): SpeedCurve {
  return { id, points: curveById(id)!.points.map((p) => ({ ...p })) };
}

export const clampSpeed = (v: number) => Math.min(SPEED_MAX, Math.max(SPEED_MIN, v));
export const clampCurveSpeed = (v: number) => Math.min(CURVE_MAX, Math.max(CURVE_MIN, v));

/** Points sorted, clamped, with the ends pinned at x = 0 and x = 1. */
export function cleanPoints(pts: SpeedPoint[]): SpeedPoint[] {
  const s = pts
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .map((p) => ({ x: Math.min(1, Math.max(0, p.x)), y: clampCurveSpeed(p.y) }))
    .sort((a, b) => a.x - b.x);
  if (!s.length) return [{ x: 0, y: 1 }, { x: 1, y: 1 }];
  if (s.length === 1) return [{ x: 0, y: s[0]!.y }, { x: 1, y: s[0]!.y }];
  s[0] = { ...s[0]!, x: 0 };
  s[s.length - 1] = { ...s[s.length - 1]!, x: 1 };
  return s;
}

interface Table {
  /** log2 speed at the points, and the slopes of the monotone cubic through them. */
  xs: number[];
  ys: number[];
  ms: number[];
  /** Running total of speed, sampled at N + 1 even steps: cum[i] = integral of speed from 0 to i/N. */
  cum: Float64Array;
  avg: number;
}

const N = 1024;
const tables = new WeakMap<SpeedPoint[], Table>();

function table(pts: SpeedPoint[]): Table {
  let t = tables.get(pts);
  if (t) return t;
  const ps = cleanPoints(pts);
  const xs = ps.map((p) => p.x);
  const ys = ps.map((p) => Math.log2(p.y));
  const n = xs.length;
  // Fritsch-Carlson slopes: smooth, and never overshoots between points.
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1]! - ys[i]!) / Math.max(1e-6, xs[i + 1]! - xs[i]!));
  const ms: number[] = new Array(n).fill(0);
  ms[0] = d[0] ?? 0;
  ms[n - 1] = d[n - 2] ?? 0;
  for (let i = 1; i < n - 1; i++) ms[i] = d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      ms[i] = 0;
      ms[i + 1] = 0;
      continue;
    }
    const a = ms[i]! / d[i]!;
    const b = ms[i + 1]! / d[i]!;
    const h = a * a + b * b;
    if (h > 9) {
      const tau = 3 / Math.sqrt(h);
      ms[i] = tau * a * d[i]!;
      ms[i + 1] = tau * b * d[i]!;
    }
  }
  const partial = { xs, ys, ms };
  const cum = new Float64Array(N + 1);
  let prev = 2 ** logSpeed(partial, 0);
  for (let i = 1; i <= N; i++) {
    const cur = 2 ** logSpeed(partial, i / N);
    cum[i] = cum[i - 1]! + ((prev + cur) / 2) * (1 / N);
    prev = cur;
  }
  t = { xs, ys, ms, cum, avg: cum[N]! };
  tables.set(pts, t);
  return t;
}

function logSpeed(t: { xs: number[]; ys: number[]; ms: number[] }, x: number): number {
  const { xs, ys, ms } = t;
  if (x <= xs[0]!) return ys[0]!;
  const n = xs.length;
  if (x >= xs[n - 1]!) return ys[n - 1]!;
  let i = 0;
  while (i < n - 2 && x > xs[i + 1]!) i++;
  const h = xs[i + 1]! - xs[i]!;
  const s = (x - xs[i]!) / h;
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * ys[i]! + (s3 - 2 * s2 + s) * h * ms[i]! + (-2 * s3 + 3 * s2) * ys[i + 1]! + (s3 - s2) * h * ms[i + 1]!;
}

/** Speed of a curve at x (0 to 1 along the clip). */
export function curveSpeedAt(c: SpeedCurve, x: number): number {
  return 2 ** logSpeed(table(c.points), x);
}

/** The curve's average speed: how much source one second of timeline shows, on average. */
export function curveAverage(c: SpeedCurve): number {
  return table(c.points).avg;
}

/** Integral of the curve's speed from 0 to x; for x outside 0..1 the end speeds carry on. */
export function curveIntegral(c: SpeedCurve, x: number): number {
  const t = table(c.points);
  if (x <= 0) return x * 2 ** t.ys[0]!;
  if (x >= 1) return t.avg + (x - 1) * 2 ** t.ys[t.ys.length - 1]!;
  const f = x * N;
  const i = Math.floor(f);
  const r = f - i;
  return t.cum[i]! + (t.cum[Math.min(N, i + 1)]! - t.cum[i]!) * r;
}

/** Inverse of curveIntegral on 0..1: the x at which the running total reaches `v`. */
export function curveInverse(c: SpeedCurve, v: number): number {
  const t = table(c.points);
  if (v <= 0) return 0;
  if (v >= t.avg) return 1;
  let lo = 0;
  let hi = N;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t.cum[mid]! < v) lo = mid;
    else hi = mid;
  }
  const a = t.cum[lo]!;
  const b = t.cum[hi]!;
  return (lo + (b > a ? (v - a) / (b - a) : 0)) / N;
}

/**
 * The part of a curve between a and b (0 <= a < b <= 1), stretched back over 0..1: the points inside, plus the
 * curve's own speed at both ends.
 */
export function sliceCurve(c: SpeedCurve, a: number, b: number): SpeedCurve {
  const w = Math.max(1e-6, b - a);
  const inner = cleanPoints(c.points)
    .filter((p) => p.x > a + 1e-4 && p.x < b - 1e-4)
    .map((p) => ({ x: (p.x - a) / w, y: p.y }));
  return { id: c.id, points: [{ x: 0, y: curveSpeedAt(c, a) }, ...inner, { x: 1, y: curveSpeedAt(c, b) }] };
}
