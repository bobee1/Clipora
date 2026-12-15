import { describe, expect, it } from 'vitest';
import { createClip, matteCurve, matteIndex, matteRange, setCutout, setCutoutValue, setStrokeColor, MATTE_FPS } from '../src';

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
