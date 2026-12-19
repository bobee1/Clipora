import { describe, expect, it } from 'vitest';
import { applyMakeupLook, attrGroupsOf, createClip, FACE_POINT_NAMES, FACE_SIZE, makeupActive, makeupLookOf, makeupRgb, pasteAttributes, setMakeup, setMakeupColor, tintPixel } from '../src';

describe('makeup settings', () => {
  it('sets parts with their usual colours, and takes the makeup off when nothing is left', () => {
    const c = createClip('image', { duration: 3 });
    expect(setMakeup(c, 'lipstick', 60.4)).toBe(true);
    expect(c.makeup).toEqual({ lipstick: { amount: 60, color: '#c2304a' } });
    expect(setMakeup(c, 'lipstick', 60)).toBe(false);
    expect(setMakeupColor(c, 'lipstick', '#AA0011')).toBe(true);
    expect(c.makeup!.lipstick).toEqual({ amount: 60, color: '#aa0011' });
    expect(setMakeupColor(c, 'blush', '#f2a08f')).toBe(true);
    expect(c.makeup!.blush).toEqual({ amount: 50, color: '#f2a08f' });
    expect(setMakeupColor(c, 'blush', 'red')).toBe(false);
    expect(setMakeup(c, 'blush', 0)).toBe(true);
    expect(setMakeup(c, 'lipstick', 0)).toBe(true);
    expect(c.makeup).toBeUndefined();
    expect(setMakeup(createClip('text', { duration: 1 }), 'lipstick', 50)).toBe(false);
  });
  it('looks set several parts and are recognised', () => {
    const c = createClip('video', { duration: 3 });
    expect(applyMakeupLook(c, 'classic')).toBe(true);
    expect(makeupLookOf(c.makeup)).toBe('classic');
    expect(makeupActive(c.makeup)).toBe(true);
    setMakeup(c, 'liner', 20);
    expect(makeupLookOf(c.makeup)).toBeNull();
    expect(applyMakeupLook(c, null)).toBe(true);
    expect(c.makeup).toBeUndefined();
  });
  it('goes with copy and paste attributes', () => {
    const a = createClip('image', { duration: 2 });
    const b = createClip('video', { duration: 2 });
    applyMakeupLook(a, 'berry');
    expect(attrGroupsOf(a)).toContain('look');
    pasteAttributes(a, b, ['look']);
    expect(b.makeup).toEqual(a.makeup);
    expect(b.makeup).not.toBe(a.makeup);
  });
});

describe('makeup colour', () => {
  it('keeps the light and shade of the skin under it', () => {
    const red = makeupRgb('#c2304a');
    const lit = tintPixel([0.8, 0.6, 0.55], red, 1);
    const shade = tintPixel([0.4, 0.3, 0.27], red, 1);
    expect(lit[0]).toBeGreaterThan(lit[1] + 0.2);
    expect(shade[0]).toBeLessThan(lit[0]);
    expect(tintPixel([0.5, 0.5, 0.5], red, 0)).toEqual([0.5, 0.5, 0.5]);
  });
  it('new face points come after the old ones', () => {
    expect(FACE_POINT_NAMES.indexOf('forehead')).toBe(20);
    expect(FACE_POINT_NAMES.indexOf('lipOuterLeft')).toBe(21);
    expect(FACE_SIZE).toBe(62);
  });
});
