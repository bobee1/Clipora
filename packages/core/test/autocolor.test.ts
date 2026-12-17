import { describe, expect, it } from 'vitest';
import { addToHists, autoAdjustCurves, emptyHists, histMean, histQuantile, matchCurves } from '../src/autocolor';
import { curveAt } from '../src/tonecurve';
import type { CurvePoint } from '../src/types';

/** A picture's pixels: each channel spread evenly between lo and hi (0..255), with a fixed seed. */
function picture(n: number, ranges: [number, number][]): Uint8Array {
  const d = new Uint8Array(n * 4);
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const t = rnd();
    for (let c = 0; c < 3; c++) {
      const [lo, hi] = ranges[c]!;
      d[i * 4 + c] = Math.round(lo + (hi - lo) * Math.min(1, Math.max(0, t + (rnd() - 0.5) * 0.1)));
    }
    d[i * 4 + 3] = 255;
  }
  return d;
}
const apply = (d: Uint8Array, cv: Partial<Record<string, CurvePoint[]>>) => {
  const o = new Uint8Array(d);
  const keys = ['red', 'green', 'blue'];
  for (let i = 0; i < d.length; i += 4)
    for (let c = 0; c < 3; c++) o[i + c] = Math.round(curveAt(cv[keys[c]!]!, d[i + c]! / 255) * 255);
  return o;
};
const hists = (d: Uint8Array) => {
  const h = emptyHists();
  addToHists(h, d);
  return h;
};

describe('auto colour', () => {
  it('reads quantiles and means from histograms', () => {
    const h = new Float64Array(256);
    for (let i = 0; i < 256; i++) h[i] = 1;
    expect(histQuantile(h, 0.5)).toBeCloseTo(0.5, 2);
    expect(histQuantile(h, 0.25)).toBeCloseTo(0.25, 2);
    expect(histMean(h)).toBeCloseTo(0.5, 2);
    const one = new Float64Array(256);
    one[100] = 10;
    expect(histQuantile(one, 0.5)).toBeGreaterThan(100 / 256);
    expect(histQuantile(one, 0.5)).toBeLessThan(101 / 256);
  });
  it('skips clear pixels', () => {
    const h = emptyHists();
    addToHists(h, [10, 20, 30, 0, 200, 200, 200, 255]);
    expect(h.r[10]).toBe(0);
    expect(h.r[200]).toBe(1);
  });
  it('auto adjust takes out a cast and stretches a dull, dark picture', () => {
    const d = picture(20000, [[30, 110], [40, 120], [70, 160]]);
    const cv = autoAdjustCurves(hists(d));
    const o = hists(apply(d, cv));
    const means = [histMean(o.r), histMean(o.g), histMean(o.b)];
    const spread = Math.max(...means) - Math.min(...means);
    expect(spread).toBeLessThan(0.03);
    for (const k of ['r', 'g', 'b'] as const) {
      expect(histQuantile(o[k], 0.01)).toBeLessThan(0.08);
      expect(histQuantile(o[k], 0.99)).toBeGreaterThan(0.92);
    }
    expect(cv.master).toEqual([[0, 0], [1, 1]]);
  });
  it('auto adjust at strength 0 changes nothing and at half goes half way', () => {
    const d = picture(5000, [[30, 110], [40, 120], [70, 160]]);
    const h = hists(d);
    const none = autoAdjustCurves(h, 0);
    for (const k of ['red', 'green', 'blue']) for (const [x, y] of none[k as 'red']!) expect(y).toBeCloseTo(x, 4);
    const half = autoAdjustCurves(h, 0.5);
    const full = autoAdjustCurves(h, 1);
    const x = full.red![1]![0];
    expect(curveAt(half.red!, x)).toBeCloseTo((x + curveAt(full.red!, x)) / 2, 2);
  });
  it('auto adjust does not blow up a flat picture', () => {
    const d = picture(5000, [[120, 130], [120, 130], [120, 130]]);
    const cv = autoAdjustCurves(hists(d));
    const o = hists(apply(d, cv));
    expect(histQuantile(o.r, 0.99) - histQuantile(o.r, 0.01)).toBeLessThan(0.12);
  });
  it('colour match brings one picture to another’s colour and contrast', () => {
    const warm = picture(20000, [[90, 250], [60, 200], [20, 140]]);
    const cool = picture(20000, [[10, 120], [40, 160], [80, 230]]);
    const cv = matchCurves(hists(cool), hists(warm));
    const o = hists(apply(cool, cv));
    const w = hists(warm);
    for (const k of ['r', 'g', 'b'] as const) {
      expect(Math.abs(histMean(o[k]) - histMean(w[k]))).toBeLessThan(0.02);
      expect(Math.abs(histQuantile(o[k], 0.95) - histQuantile(w[k], 0.95))).toBeLessThan(0.03);
    }
  });
  it('colour match curves never fall', () => {
    const a = picture(3000, [[0, 255], [0, 255], [0, 255]]);
    const b = picture(3000, [[100, 140], [0, 30], [200, 255]]);
    const cv = matchCurves(hists(a), hists(b));
    for (const k of ['red', 'green', 'blue'] as const) {
      const pts = cv[k]!;
      for (let i = 1; i < pts.length; i++) {
        expect(pts[i]![0]).toBeGreaterThan(pts[i - 1]![0]);
        expect(pts[i]![1]).toBeGreaterThanOrEqual(pts[i - 1]![1]);
      }
    }
  });
});
