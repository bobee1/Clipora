import { describe, expect, it } from 'vitest';
import { applyGain, boxBlur, deflickerGains, denoiseFrame, enhanceFrame, frameLuma, qualityOn, sameQuality } from '../src/quality';

const W = 64, H = 48;
let seed = 3;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
/** A still scene: a dark left half, a light right half and a square, plus noise of the given size. */
function frame(noise: number, squareX = 20): Uint8ClampedArray {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      let v = x < W / 2 ? 60 : 180;
      if (x >= squareX && x < squareX + 10 && y >= 18 && y < 28) v = 240;
      for (let c = 0; c < 3; c++) d[i + c] = v + (rnd() - 0.5) * 2 * noise;
      d[i + 3] = 255;
    }
  return d;
}
/** Spread of the picture around the clean scene, inside flat areas only. */
function noiseOf(d: Uint8ClampedArray, squareX = 20): number {
  let s = 0, n = 0;
  for (let y = 2; y < H - 2; y++)
    for (let x = 2; x < W - 2; x++) {
      if (Math.abs(x - W / 2) < 3 || (x >= squareX - 2 && x < squareX + 12 && y >= 16 && y < 30)) continue;
      const v = x < W / 2 ? 60 : 180;
      const e = d[(y * W + x) * 4]! - v;
      s += e * e;
      n++;
    }
  return Math.sqrt(s / n);
}

describe('video quality', () => {
  it('knows when it is on', () => {
    expect(qualityOn(undefined)).toBe(false);
    expect(qualityOn({ denoise: 0, deflicker: false, enhance: false })).toBe(false);
    expect(qualityOn({ denoise: 10, deflicker: false, enhance: false })).toBe(true);
    expect(sameQuality({ denoise: 0, deflicker: false, enhance: false }, undefined)).toBe(true);
    expect(sameQuality({ denoise: 20, deflicker: true, enhance: false }, { denoise: 20, deflicker: true, enhance: false })).toBe(true);
    expect(sameQuality({ denoise: 20, deflicker: true, enhance: false }, { denoise: 30, deflicker: true, enhance: false })).toBe(false);
  });
  it('reduces noise in still parts by more than half', () => {
    const a = frame(14), b = frame(14), c = frame(14);
    const out = new Uint8ClampedArray(a.length);
    denoiseFrame(a, b, c, W, H, 70, out);
    expect(noiseOf(b)).toBeGreaterThan(7);
    expect(noiseOf(out)).toBeLessThan(noiseOf(b) * 0.5);
  });
  it('keeps edges and does not smear something moving', () => {
    const a = frame(0, 10), b = frame(0, 20), c = frame(0, 30);
    const out = new Uint8ClampedArray(a.length);
    denoiseFrame(a, b, c, W, H, 100, out);
    // Inside the square in the middle frame, and just outside it, values stay as they were.
    expect(out[(22 * W + 24) * 4]).toBeGreaterThan(230);
    expect(out[(22 * W + 14) * 4]).toBeLessThan(75);
    // The dark-light edge stays sharp.
    expect(out[(5 * W + 30) * 4]).toBeLessThan(70);
    expect(out[(5 * W + 33) * 4]).toBeGreaterThan(170);
  });
  it('at 0 it changes nothing', () => {
    const a = frame(10), b = frame(10), c = frame(10);
    const out = new Uint8ClampedArray(a.length);
    denoiseFrame(a, b, c, W, H, 0, out);
    expect([...out]).toEqual([...b]);
  });
  it('evens out flicker and keeps a slow fade', () => {
    const fps = 30;
    const flick = Array.from({ length: 90 }, (_, i) => 120 * (1 + (i % 2 ? 0.12 : -0.12)));
    const g = deflickerGains(flick, fps);
    const fixed = flick.map((l, i) => l * g[i]!);
    const spread = Math.max(...fixed.slice(20, 70)) - Math.min(...fixed.slice(20, 70));
    expect(spread).toBeLessThan(6);
    const fade = Array.from({ length: 90 }, (_, i) => 40 + i * 2);
    const gf = deflickerGains(fade, fps);
    for (let i = 20; i < 70; i++) expect(Math.abs(gf[i]! - 1)).toBeLessThan(0.02);
  });
  it('applies a gain and measures brightness', () => {
    const d = frame(0);
    const before = frameLuma(d);
    applyGain(d, 1.1);
    expect(frameLuma(d)).toBeCloseTo(before * 1.1, 0);
  });
  it('enhance makes soft detail clearer and leaves flat colour alone', () => {
    const d = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const v = 100 + 30 * Math.sin(x / 2);
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255;
      }
    const flat = new Uint8ClampedArray(W * H * 4).fill(128);
    const range = (a: Uint8ClampedArray) => {
      let lo = 255, hi = 0;
      for (let x = 8; x < W - 8; x++) {
        const v = a[(20 * W + x) * 4]!;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      return hi - lo;
    };
    const r0 = range(d);
    enhanceFrame(d, W, H);
    expect(range(d)).toBeGreaterThan(r0 * 1.15);
    enhanceFrame(flat, W, H);
    expect(Math.abs(flat[(20 * W + 20) * 4]! - 128)).toBeLessThan(2);
  });
  it('box blur averages', () => {
    const s = new Float32Array(9).fill(0);
    s[4] = 9;
    const b = boxBlur(s, 3, 3, 1);
    expect(b[4]).toBeCloseTo(1);
  });
});
