import { describe, expect, it } from 'vitest';
import { AREA_PRESETS, EFFECTS, createClip, defaultArea, featherPixels, hasArea, tidyArea } from '../src';

describe('effect areas', () => {
  it('starts as a square a third of the short side, in the middle', () => {
    const a = defaultArea(1920, 1080);
    expect(a.w * 1920).toBeCloseTo(360, 6);
    expect(a.h * 1080).toBeCloseTo(360, 6);
    expect(a.shape).toBe('rect');
    expect(defaultArea(1080, 1920, 'ellipse').shape).toBe('ellipse');
  });
  it('gives the soft edge in pixels from the shorter side', () => {
    expect(featherPixels({ shape: 'rect', w: 0.2, h: 0.2, feather: 0.5 }, 400, 200)).toBeCloseTo(50, 6);
    expect(featherPixels({ shape: 'rect', w: 0.2, h: 0.2, feather: 3 }, 400, 200)).toBeCloseTo(100, 6);
    expect(featherPixels({ shape: 'rect', w: 0.2, h: 0.2, feather: -1 }, 400, 200)).toBe(0);
  });
  it('keeps stored sizes usable', () => {
    const t = tidyArea({ shape: 'oval' as never, w: 0, h: 7, feather: NaN });
    expect(t).toEqual({ shape: 'rect', w: 0.02, h: 1, feather: 0 });
  });
  it('knows which clips have an area', () => {
    const c = createClip('effect', { effect: { id: 'pixelate', intensity: 0.6, speed: 0.5, area: defaultArea(100, 100) } });
    expect(hasArea(c)).toBe(true);
    expect(hasArea(createClip('effect', { effect: { id: 'pixelate', intensity: 0.6, speed: 0.5 } }))).toBe(false);
    expect(hasArea(createClip('text', {}))).toBe(false);
  });
  it('builds its presets from real effects', () => {
    for (const p of AREA_PRESETS) expect(EFFECTS.some((e) => e.id === p.effect)).toBe(true);
  });
});
