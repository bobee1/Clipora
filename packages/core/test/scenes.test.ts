import { describe, expect, it } from 'vitest';
import { findCuts, frameDistance, frameSignature, SIG_H, SIG_W } from '../src';

/** A w × h RGBA picture from a colour function. */
function pic(w: number, h: number, f: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = f(x, y);
      const i = (y * w + x) * 4;
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
      d[i + 3] = 255;
    }
  return d;
}

const beach = (shift: number) => (x: number, y: number): [number, number, number] => (y < 40 ? [90, 160, 230] : [220, 200, 140 + ((x + shift) % 20)]);
const forest = (shift: number) => (x: number, y: number): [number, number, number] => [30 + ((x + shift) % 30), 110 + (y % 25), 40];

describe('scene detection', () => {
  it('reduces a frame to a histogram and a small grey picture', () => {
    const s = frameSignature(pic(64, 36, beach(0)), 64, 36);
    expect(s.gray.length).toBe(SIG_W * SIG_H);
    expect(s.hist.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });

  it('scores a cut far above movement inside a shot', () => {
    const a = frameSignature(pic(64, 36, beach(0)), 64, 36);
    const moved = frameSignature(pic(64, 36, beach(3)), 64, 36);
    const other = frameSignature(pic(64, 36, forest(0)), 64, 36);
    expect(frameDistance(a, a)).toBe(0);
    expect(frameDistance(a, moved)).toBeLessThan(0.08);
    expect(frameDistance(a, other)).toBeGreaterThan(0.5);
  });

  it('finds the cuts in a run of frame changes', () => {
    const frames = [
      ...Array.from({ length: 12 }, (_, i) => beach(i)),
      ...Array.from({ length: 10 }, (_, i) => forest(i * 2)),
      ...Array.from({ length: 9 }, (_, i) => beach(50 + i)),
    ].map((f) => frameSignature(pic(64, 36, f), 64, 36));
    const d = frames.slice(1).map((s, i) => frameDistance(frames[i]!, s));
    expect(findCuts(d)).toEqual([11, 21]);
  });

  it('takes steady movement and a slow fade for no cut', () => {
    const steady = Array.from({ length: 40 }, (_, i) => 0.12 + 0.04 * Math.sin(i));
    expect(findCuts(steady)).toEqual([]);
    const fade = Array.from({ length: 30 }, () => 0.33);
    expect(findCuts(fade)).toEqual([]);
  });

  it('keeps one cut where two changes come close together', () => {
    const d = Array.from({ length: 30 }, () => 0.02);
    d[10] = 0.6;
    d[12] = 0.7;
    d[25] = 0.5;
    expect(findCuts(d)).toEqual([12, 25]);
  });
});
