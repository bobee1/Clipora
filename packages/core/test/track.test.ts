import { describe, expect, it } from 'vitest';
import { boxToSource, simplifyPath, sourceToCanvas, startTrack, trackNext, trackable, type Gray } from '../src';

/** A seeded random number source, so the test pictures are the same every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const W = 200, H = 150;
/** A noisy background with a textured square of side `size` centred at (x, y), lit by `light`. */
function frame(x: number, y: number, size: number, light = 1, seed = 1): Gray {
  const r = rng(seed);
  const d = new Float32Array(W * H);
  for (let k = 0; k < d.length; k++) d[k] = 0.4 + 0.05 * r();
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const u = (i - x) / size, v = (j - y) / size;
      if (Math.abs(u) > 0.5 || Math.abs(v) > 0.5) continue;
      // A pattern with detail at several scales, so the match has one clear best place.
      const p = 0.5 + 0.25 * Math.sin(u * 13 + v * 4) + 0.2 * Math.cos(v * 17 - u * 6) + 0.1 * Math.sin((u + v) * 31);
      d[j * W + i] = Math.min(1, p * light);
    }
  return { w: W, h: H, d };
}

describe('motion tracking', () => {
  it('follows a moving object to within half a pixel', () => {
    const st = startTrack(frame(60, 50, 40), { cx: 60, cy: 50, w: 40, h: 40 });
    expect(trackable(st)).toBe(true);
    let x = 60, y = 50;
    for (let f = 1; f <= 30; f++) {
      x += 2.3;
      y += Math.sin(f / 4) * 3;
      const r = trackNext(st, frame(x, y, 40, 1, f + 7));
      expect(r.score).toBeGreaterThan(0.8);
      expect(Math.abs(r.cx - x)).toBeLessThan(0.6);
      expect(Math.abs(r.cy - y)).toBeLessThan(0.6);
    }
  });

  it('is not thrown by a change of light', () => {
    const st = startTrack(frame(80, 70, 36), { cx: 80, cy: 70, w: 36, h: 36 });
    const r = trackNext(st, frame(86, 72, 36, 0.7, 3));
    expect(Math.abs(r.cx - 86)).toBeLessThan(0.6);
    expect(Math.abs(r.cy - 72)).toBeLessThan(0.6);
  });

  it('follows size', () => {
    const st = startTrack(frame(100, 75, 40), { cx: 100, cy: 75, w: 40, h: 40 });
    let size = 40;
    let last = 1;
    for (let f = 1; f <= 12; f++) {
      size *= 1.025;
      last = trackNext(st, frame(100, 75, size, 1, f)).s;
    }
    expect(Math.abs(last - size / 40)).toBeLessThan(0.04);
  });

  it('stays put when the object is gone', () => {
    const st = startTrack(frame(60, 50, 40), { cx: 60, cy: 50, w: 40, h: 40 });
    const empty: Gray = { w: W, h: H, d: new Float32Array(W * H).fill(0.4) };
    const r = trackNext(st, empty);
    expect(r.score).toBeLessThan(0.4);
    expect(r.cx).toBe(60);
    expect(r.cy).toBe(50);
  });

  it('says a flat box has nothing to follow', () => {
    const flat: Gray = { w: W, h: H, d: new Float32Array(W * H).fill(0.5) };
    expect(trackable(startTrack(flat, { cx: 50, cy: 50, w: 30, h: 30 }))).toBe(false);
  });

  it('maps source points through crop, flip and rotation', () => {
    const b = { cx: 500, cy: 300, w: 400, h: 200, rotation: 0 };
    expect(sourceToCanvas({}, b, 0.5, 0.5)).toEqual({ x: 500, y: 300 });
    expect(sourceToCanvas({}, b, 1, 1)).toEqual({ x: 700, y: 400 });
    expect(sourceToCanvas({ flipH: true }, b, 1, 0.5)).toEqual({ x: 300, y: 300 });
    const cropped = { crop: { x: 0.5, y: 0, w: 0.5, h: 1 } };
    expect(sourceToCanvas(cropped, b, 0.75, 0.5)).toEqual({ x: 500, y: 300 });
    const turned = sourceToCanvas({}, { ...b, rotation: 90 }, 1, 0.5);
    expect(turned.x).toBeCloseTo(500);
    expect(turned.y).toBeCloseTo(500);
    const back = boxToSource({ ...cropped, flipH: true }, 0.25, -0.5);
    expect(back.x).toBeCloseTo(0.625);
    expect(back.y).toBeCloseTo(0);
    const there = sourceToCanvas({ ...cropped, flipH: true }, b, back.x, back.y);
    expect(there.x).toBeCloseTo(600);
    expect(there.y).toBeCloseTo(200);
  });

  it('keeps few keys for a straight path and enough for a curve', () => {
    const ts = Array.from({ length: 61 }, (_, i) => i / 30);
    const line = simplifyPath(ts, ts.map((t) => 2 * t), 1e-6);
    expect(line).toHaveLength(2);
    const wave = ts.map((t) => Math.sin(t * 6));
    const keys = simplifyPath(ts, wave, 0.05);
    expect(keys.length).toBeGreaterThan(5);
    expect(keys.length).toBeLessThan(40);
    // Every sample is within the tolerance of the line through the kept keys.
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i]!;
      const k = keys.findIndex((x) => x.t >= t - 1e-9);
      const b = keys[k]!, a = keys[Math.max(0, k - 1)]!;
      const v = b.t === a.t ? b.v : a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
      expect(Math.abs(v - wave[i]!)).toBeLessThanOrEqual(0.05 + 1e-9);
    }
  });
});
