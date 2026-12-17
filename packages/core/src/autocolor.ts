import type { CurveChannel, CurvePoint } from './types';
import { CURVE_MIN_GAP } from './tonecurve';

/**
 * Auto adjust and colour match. Both read 256-step histograms of a clip's frames (red, green and blue) and answer
 * with colour curves, which the grading pass applies last, so the result is exact for the picture that was measured.
 */
export interface ChannelHists {
  r: ArrayLike<number>;
  g: ArrayLike<number>;
  b: ArrayLike<number>;
}
type Ch = 'r' | 'g' | 'b';
const CH: [Ch, CurveChannel][] = [
  ['r', 'red'],
  ['g', 'green'],
  ['b', 'blue'],
];

/** Empty histograms to add pixels to. */
export function emptyHists(): { r: Float64Array; g: Float64Array; b: Float64Array } {
  return { r: new Float64Array(256), g: new Float64Array(256), b: new Float64Array(256) };
}

/** Adds the pixels of RGBA data to the histograms, skipping fully clear pixels. */
export function addToHists(h: { r: Float64Array; g: Float64Array; b: Float64Array }, rgba: ArrayLike<number>): void {
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3]! < 8) continue;
    h.r[rgba[i]!]!++;
    h.g[rgba[i + 1]!]!++;
    h.b[rgba[i + 2]!]!++;
  }
}

/** The value (0 to 1) below which a share q of the pixels fall, read between bin edges. */
export function histQuantile(h: ArrayLike<number>, q: number): number {
  let total = 0;
  for (let i = 0; i < 256; i++) total += h[i]!;
  if (total <= 0) return q;
  const want = Math.max(0, Math.min(1, q)) * total;
  let acc = 0;
  for (let i = 0; i < 256; i++) {
    const n = h[i]!;
    if (acc + n >= want && n > 0) {
      const f = (want - acc) / n;
      return Math.max(0, Math.min(1, (i + f) / 256));
    }
    acc += n;
  }
  return 1;
}

/** The mean value, 0 to 1. */
export function histMean(h: ArrayLike<number>): number {
  let t = 0;
  let s = 0;
  for (let i = 0; i < 256; i++) {
    t += h[i]!;
    s += h[i]! * (i + 0.5);
  }
  return t ? s / t / 256 : 0.5;
}

/** Keeps points in order with room between them and the output never falling, then blends toward the straight line by `1 - strength`. */
function tidy(pts: CurvePoint[], strength: number): CurvePoint[] {
  const s = Math.max(0, Math.min(1, strength));
  const out: CurvePoint[] = [];
  for (const [x0, y0] of pts) {
    const x = Math.max(0, Math.min(1, x0));
    let y = Math.max(0, Math.min(1, y0));
    const last = out[out.length - 1];
    if (last && x - last[0] < CURVE_MIN_GAP) continue;
    if (last && y < last[1]) y = last[1];
    out.push([x, y]);
  }
  return out.map(([x, y]) => [Math.round(x * 10000) / 10000, Math.round((x + (y - x) * s) * 10000) / 10000] as CurvePoint);
}

/**
 * Auto adjust: for each channel, stretches the darkest and lightest half percent to nearly black and white,
 * and moves its middle to a shared middle, which takes out a colour cast and lifts a dull or dark picture.
 * A flat picture is stretched at most 2.5 times, so noise isn't blown up.
 */
export function autoAdjustCurves(h: ChannelHists, strength = 1): Partial<Record<CurveChannel, CurvePoint[]>> {
  const info = CH.map(([k]) => {
    let lo = histQuantile(h[k], 0.005);
    let hi = histQuantile(h[k], 0.995);
    const minSpan = 1 / 2.5;
    if (hi - lo < minSpan) {
      const c = (lo + hi) / 2;
      lo = Math.max(0, c - minSpan / 2);
      hi = Math.min(1, lo + minSpan);
      lo = hi - minSpan;
    }
    const med = histQuantile(h[k], 0.5);
    return { lo, hi, med, rel: (med - lo) / Math.max(1e-6, hi - lo) };
  });
  let target = info.reduce((a, c) => a + c.rel, 0) / 3;
  target = Math.max(0.3, Math.min(0.62, target + (0.46 - target) * 0.5));
  const out: Partial<Record<CurveChannel, CurvePoint[]>> = { master: [[0, 0], [1, 1]] };
  CH.forEach(([, id], i) => {
    const { lo, hi, med } = info[i]!;
    const pts: CurvePoint[] = [];
    if (lo >= CURVE_MIN_GAP) pts.push([0, 0]);
    pts.push([lo, 0.012]);
    if (med - lo >= CURVE_MIN_GAP && hi - med >= CURVE_MIN_GAP) pts.push([med, 0.012 + target * 0.976]);
    pts.push([hi, 0.988]);
    if (1 - hi >= CURVE_MIN_GAP) pts.push([1, 1]);
    out[id] = tidy(pts, strength);
  });
  return out;
}

const MATCH_Q = [0.01, 0.05, 0.25, 0.5, 0.75, 0.95, 0.99];

/**
 * Colour match: per channel, maps where this clip's pixels fall (1%, 5%, 25%, 50%, 75%, 95% and 99%) to where
 * the reference clip's fall, so the two share brightness, contrast and colour.
 */
export function matchCurves(src: ChannelHists, ref: ChannelHists, strength = 1): Partial<Record<CurveChannel, CurvePoint[]>> {
  const out: Partial<Record<CurveChannel, CurvePoint[]>> = { master: [[0, 0], [1, 1]] };
  for (const [k, id] of CH) {
    const xs = MATCH_Q.map((q) => histQuantile(src[k], q));
    const ys = MATCH_Q.map((q) => histQuantile(ref[k], q));
    const pts: CurvePoint[] = [];
    if (xs[0]! >= CURVE_MIN_GAP) pts.push([0, Math.max(0, ys[0]! - xs[0]!)]);
    xs.forEach((x, i) => pts.push([x, ys[i]!]));
    const xl = xs[xs.length - 1]!;
    const yl = ys[ys.length - 1]!;
    if (1 - xl >= CURVE_MIN_GAP) pts.push([1, Math.min(1, yl + (1 - xl))]);
    out[id] = tidy(pts, strength);
  }
  return out;
}
