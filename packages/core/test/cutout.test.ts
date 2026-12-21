import { describe, expect, it } from 'vitest';
import { backgroundBlurRadius, createClip, matteCurve, needsPeopleMatte, setBackgroundBlur, matteIndex, matteRange, setCutout, setCutoutValue, setStrokeColor, MATTE_FPS } from '../src';

describe('remove background', () => {
  it('turns on for video and photos only', () => {
    const v = createClip('video', { duration: 4, mediaId: 'a' });
    const t = createClip('text', { duration: 4 });
    expect(setCutout(v, true)).toBe(true);
    expect(v.cutout).toMatchObject({ feather: 0.2, edge: 0, stroke: { width: 0 } });
    expect(setCutout(v, true)).toBe(false);
    expect(setCutout(t, true)).toBe(false);
    expect(setCutout(v, false)).toBe(true);
    expect(v.cutout).toBeUndefined();
  });

  it('keeps settings in range', () => {
    const v = createClip('image', { duration: 4, mediaId: 'a' });
    setCutout(v, true);
    setCutoutValue(v, 'feather', 3);
    setCutoutValue(v, 'edge', -5);
    setCutoutValue(v, 'strokeWidth', 500);
    expect(v.cutout).toMatchObject({ feather: 1, edge: -1, stroke: { width: 60 } });
    expect(setStrokeColor(v, '#ABCDEF')).toBe(true);
    expect(setStrokeColor(v, 'red')).toBe(false);
    expect(v.cutout!.stroke.color).toBe('#abcdef');
  });

  it('maps source time to matte frames', () => {
    expect(matteIndex(1, true)).toBe(MATTE_FPS);
    expect(matteIndex(7, false)).toBe(0);
    const v = createClip('video', { duration: 2, mediaId: 'a', inPoint: 1 });
    expect(matteRange(v, 3)).toEqual([MATTE_FPS, 3 * MATTE_FPS]);
  });

  it('moves the edge with the curve', () => {
    const mid = matteCurve(0);
    expect(mid[0]).toBe(0);
    expect(mid[255]).toBe(255);
    expect(Math.abs(mid[128]! - 128)).toBeLessThan(6);
    // Out: a weaker matte value already counts as kept.
    expect(matteCurve(1)[90]!).toBeGreaterThan(mid[90]!);
    expect(matteCurve(-1)[170]!).toBeLessThan(mid[170]!);
  });
});

describe('blur the background', () => {
  it('is kept for video and photos only, 0 to 100, and 0 takes it off', () => {
    const v = createClip('video', { duration: 4, mediaId: 'a' });
    const t = createClip('text', { duration: 4 });
    expect(setBackgroundBlur(v, 60)).toBe(true);
    expect(v.backgroundBlur).toBe(60);
    expect(setBackgroundBlur(v, 60)).toBe(false);
    expect(setBackgroundBlur(v, 250)).toBe(true);
    expect(v.backgroundBlur).toBe(100);
    expect(setBackgroundBlur(v, Number.NaN)).toBe(false);
    expect(setBackgroundBlur(v, 0)).toBe(true);
    expect(v.backgroundBlur).toBeUndefined();
    expect(setBackgroundBlur(t, 50)).toBe(false);
  });

  it('blurs up to 4% of the short side', () => {
    expect(backgroundBlurRadius(100)).toBeCloseTo(0.04);
    expect(backgroundBlurRadius(25)).toBeCloseTo(0.01);
    expect(backgroundBlurRadius(0)).toBe(0);
  });

  it('needs the people matte for the blur, or for removing the background with people', () => {
    const v = createClip('video', { duration: 4, mediaId: 'a' });
    expect(needsPeopleMatte(v)).toBe(false);
    setBackgroundBlur(v, 30);
    expect(needsPeopleMatte(v)).toBe(true);
    setBackgroundBlur(v, 0);
    setCutout(v, true);
    expect(needsPeopleMatte(v)).toBe(true);
    v.cutout!.target = { at: 0, points: [] };
    expect(needsPeopleMatte(v)).toBe(false);
  });
});
