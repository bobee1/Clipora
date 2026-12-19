import { describe, expect, it } from 'vitest';
import { lanczos2, lanczosRow, sharpenValue, upscaleRow, setUpscale, setUpscaleSharpness, upscaleFactor, upscaleOf, upscaleTarget, type Clip } from '../src';

const clip = (kind: Clip['kind']) => ({ kind } as unknown as Clip);

describe('upscale settings', () => {
  it('turns on for videos and photos only, with a default sharpness', () => {
    const v = clip('video');
    expect(setUpscale(v, true)).toBe(true);
    expect(v.upscale).toEqual({ sharpness: 0.5 });
    expect(setUpscale(v, true)).toBe(false);
    expect(setUpscaleSharpness(v, 1.7)).toBe(true);
    expect(v.upscale!.sharpness).toBe(1);
    expect(setUpscaleSharpness(v, 0.333)).toBe(true);
    expect(v.upscale!.sharpness).toBe(0.33);
    expect(upscaleOf(v)).toEqual({ sharpness: 0.33 });
    expect(setUpscale(v, false)).toBe(true);
    expect(v.upscale).toBeUndefined();
    expect(upscaleOf(v)).toBeNull();
    const t = clip('text');
    expect(setUpscale(t, true)).toBe(false);
    expect(setUpscaleSharpness(t, 1)).toBe(false);
  });
});

describe('when the passes run', () => {
  it('only for a picture drawn bigger than it is', () => {
    expect(upscaleFactor(640, 360, 1920, 1080)).toBe(3);
    expect(upscaleFactor(1000, 1000, 1920, 1080)).toBeCloseTo(1.08);
    expect(upscaleTarget(1920, 1080, 1920, 1080)).toBeNull();
    expect(upscaleTarget(1900, 1060, 1920, 1080)).toBeNull();
    expect(upscaleTarget(640, 360, 1920, 1080)).toEqual({ w: 1920, h: 1080, factor: 3 });
    expect(upscaleTarget(320, 180, 7680, 4320)).toEqual({ w: 4096, h: 2304, factor: 24 });
    expect(upscaleTarget(0, 360, 1920, 1080)).toBeNull();
  });
});

describe('the filters', () => {
  it('Lanczos weights: 1 at the pixel, 0 at the others and past two', () => {
    expect(lanczos2(0)).toBe(1);
    expect(Math.abs(lanczos2(1))).toBeLessThan(1e-9);
    expect(lanczos2(2.5)).toBe(0);
    expect(lanczos2(1.5)).toBeLessThan(0);
  });
  it('enlarges an edge more steeply than a plain stretch, with no overshoot', () => {
    const src = [0, 0, 0, 0, 1, 1, 1, 1];
    const out = lanczosRow(src, 64);
    expect(Math.min(...out)).toBe(0);
    expect(Math.max(...out)).toBe(1);
    const linear = Array.from({ length: 64 }, (_, o) => {
      const x = ((o + 0.5) * 8) / 64 - 0.5;
      const i = Math.floor(x), f = x - i;
      const a = src[Math.max(0, Math.min(7, i))]!, b = src[Math.max(0, Math.min(7, i + 1))]!;
      return a + (b - a) * f;
    });
    const width = (r: number[]) => r.filter((v) => v > 0.1 && v < 0.9).length;
    expect(width(out)).toBeLessThanOrEqual(width(linear));
    // With the sharpening pass the edge is clearly steeper, still with no overshoot.
    const sharp = upscaleRow(src, 64, 0.5);
    expect(width(sharp)).toBeLessThan(width(linear) * 0.7);
    expect(Math.min(...sharp)).toBe(0);
    expect(Math.max(...sharp)).toBe(1);
    expect(width(upscaleRow(src, 64, 1))).toBeLessThanOrEqual(width(upscaleRow(src, 64, 0)));
    // A flat stretch stays flat.
    expect(lanczosRow([0.4, 0.4, 0.4], 9).every((v) => Math.abs(v - 0.4) < 1e-9)).toBe(true);
    expect(upscaleRow([0.4, 0.4, 0.4], 9, 1).every((v) => Math.abs(v - 0.4) < 1e-9)).toBe(true);
  });
  it('sharpening steepens within the neighbours and calms faint noise', () => {
    expect(sharpenValue(0.5, [0.5, 0.5], 1)).toBe(0.5);
    expect(sharpenValue(0.6, [0.4, 0.7], 1)).toBeGreaterThan(0.6);
    expect(sharpenValue(0.6, [0.4, 0.7], 1)).toBeLessThanOrEqual(0.7);
    expect(sharpenValue(0.6, [0.4, 0.7], 0) - 0.6).toBeLessThan(sharpenValue(0.6, [0.4, 0.7], 1) - 0.6);
    // A difference of 0.002 is pushed far less than in proportion to a real edge.
    expect(Math.abs(sharpenValue(0.501, [0.499, 0.5], 1) - 0.501)).toBeLessThan(0.001);
  });
});
