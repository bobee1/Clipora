import { describe, expect, it } from 'vitest';
import { canMask, maskAt, newMask, setMaskShape } from '../src/mask';
import { getAnimated, setAnimated } from '../src/timeline';
import type { Clip } from '../src/types';

const clip = (kind: Clip['kind'] = 'video'): Clip => ({
  id: 'c', trackId: 't', kind, start: 0, duration: 5, offset: 0,
} as unknown as Clip);

describe('masks', () => {
  it('only pictures take a mask', () => {
    expect(canMask(clip('video'))).toBe(true);
    expect(canMask(clip('image'))).toBe(true);
    expect(canMask(clip('text'))).toBe(false);
  });
  it('new masks start centred with sizes that suit the shape', () => {
    const r = newMask('rect');
    expect(r.maskWidth.value).toBe(0.8);
    expect(r.maskHeight.value).toBe(0.45);
    expect(newMask('circle').maskWidth.value).toBe(0.6);
    expect(newMask('linear').maskX.value).toBe(0);
  });
  it('switching shape keeps position, turn, feather and invert', () => {
    const c = clip();
    setMaskShape(c, 'circle');
    c.mask = { ...c.mask!, invert: true, maskX: { value: 0.2 }, maskRotation: { value: 30 }, maskFeather: { value: 0.4 } };
    setMaskShape(c, 'star');
    const s = c.mask!;
    expect(s.shape).toBe('star');
    expect(s.invert).toBe(true);
    expect(s.maskX.value).toBe(0.2);
    expect(s.maskRotation.value).toBe(30);
    expect(s.maskFeather.value).toBe(0.4);
    setMaskShape(c, null);
    expect(c.mask).toBeUndefined();
  });
  it('mask values animate like other properties and are clamped', () => {
    const c = clip();
    setMaskShape(c, 'circle');
    setAnimated(c, 'maskX', { value: 0, keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 2, v: 1, ease: 'linear' }] } as never);
    expect(maskAt(c, 1)!.x).toBeCloseTo(0.5);
    setAnimated(c, 'maskFeather', { value: 5 });
    expect(maskAt(c, 0)!.feather).toBeLessThanOrEqual(1);
    expect(getAnimated(clip(), 'maskWidth').value).toBeGreaterThan(0);
    expect(maskAt(clip(), 0)).toBeNull();
    const bare = clip();
    setAnimated(bare, 'maskX', { value: 1 });
    expect(bare.mask).toBeUndefined();
  });
});
