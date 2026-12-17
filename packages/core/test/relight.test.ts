import { describe, expect, it } from 'vitest';
import { gradeAt, lightPixel, RELIGHT_PRESETS, relightOf, setRelight, setRelightValue, type Clip } from '../src';

const clip = (kind: Clip['kind'] = 'video'): Clip => ({ id: 'c', kind, start: 0, duration: 4, inPoint: 0, speed: 1 }) as unknown as Clip;

describe('relight', () => {
  it('puts a set-up on a picture clip and takes it off', () => {
    const c = clip();
    expect(setRelight(c, 'golden')).toBe(true);
    const g = RELIGHT_PRESETS.find((p) => p.id === 'golden')!;
    expect(c.relight).toEqual({ preset: 'golden', x: g.x, y: g.y, color: g.color, strength: g.strength, size: g.size, ambient: g.ambient });
    expect(setRelight(c, 'nope')).toBe(false);
    expect(setRelight(c, null)).toBe(true);
    expect(c.relight).toBeUndefined();
    expect(setRelight(c, null)).toBe(false);
    expect(setRelight(clip('text'), 'soft')).toBe(false);
    expect(setRelight(clip('audio'), 'soft')).toBe(false);
  });

  it('keeps "light the person" when the set-up changes, and marks changed lights as custom', () => {
    const c = clip('image');
    setRelight(c, 'soft');
    expect(setRelightValue(c, 'person', true)).toBe(true);
    setRelight(c, 'moon');
    expect(c.relight?.person).toBe(true);
    expect(c.relight?.preset).toBe('moon');
    expect(setRelightValue(c, 'strength', 1.7)).toBe(true);
    expect(c.relight?.strength).toBe(1);
    expect(c.relight?.preset).toBe('custom');
    setRelightValue(c, 'size', 0);
    expect(c.relight?.size).toBe(0.1);
    setRelightValue(c, 'x', 2);
    expect(c.relight?.x).toBe(1.2);
    expect(setRelightValue(c, 'color', 'red')).toBe(false);
    expect(setRelightValue(c, 'color', '#AABBCC')).toBe(true);
    expect(c.relight?.color).toBe('#aabbcc');
    expect(setRelightValue(clip(), 'strength', 0.5)).toBe(false);
  });

  it('makes the clip graded, with the light in the grade', () => {
    const c = clip();
    expect(gradeAt(c, 0)).toBeNull();
    setRelight(c, 'pink');
    const g = gradeAt(c, 0)!;
    expect(g).not.toBeNull();
    expect(g.light?.color[0]).toBeCloseTo(1, 5);
    expect(g.light?.color[1]).toBeCloseTo(0x4f / 255, 5);
    expect(g.light?.person).toBe(false);
    // An effect clip that grades what is under it gets no light of its own.
    const a = clip('adjust');
    a.relight = { ...c.relight! };
    expect(gradeAt(a, 0)?.light ?? null).toBeNull();
    // A light with no brightness and no darkening is off.
    setRelightValue(c, 'strength', 0);
    setRelightValue(c, 'ambient', 0);
    expect(relightOf(c)).toBeNull();
  });

  it('brightens and tints near the light, darkens away from it', () => {
    const c = clip();
    setRelight(c, 'golden');
    const L = relightOf(c)!;
    const grey: [number, number, number] = [0.4, 0.4, 0.4];
    const near = lightPixel(grey, L.x, L.y, 16 / 9, L);
    const far = lightPixel(grey, 0, 0.1, 16 / 9, L);
    expect(near[0]).toBeGreaterThan(0.6);
    expect(near[0]).toBeGreaterThan(near[2] + 0.15); // warm
    expect(far[0]).toBeLessThan(0.4);
    expect(far[0]).toBeGreaterThan(0.25);
    // Light the person: the background near the light gets much less.
    const P = { ...L, person: true };
    const onPerson = lightPixel(grey, L.x, L.y, 16 / 9, P, 1);
    const offPerson = lightPixel(grey, L.x, L.y, 16 / 9, P, 0);
    expect(onPerson[0]).toBeCloseTo(near[0], 5);
    expect(offPerson[0]).toBeLessThan(onPerson[0] - 0.15);
  });
});
