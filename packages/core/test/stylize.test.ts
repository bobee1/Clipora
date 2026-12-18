import { describe, expect, it } from 'vitest';
import { POP_INKS, popInk, posterize, setStylize, setStylizeValue, STYLES, stylizeOf, styleById } from '../src/stylize';
import { pasteAttributes } from '../src/attributes';
import type { Clip } from '../src/types';

const clip = (kind: Clip['kind'] = 'video'): Clip =>
  ({ id: 'c1', kind, trackId: 't', start: 0, duration: 4, inPoint: 0, speed: 1, volume: { value: 1 }, fadeIn: 0, fadeOut: 0, transform: { x: { value: 0 }, y: { value: 0 }, scale: { value: 1 }, rotation: { value: 0 }, opacity: { value: 1 } } }) as unknown as Clip;

describe('stylize', () => {
  it('has eight styles with their own ids and shader numbers', () => {
    expect(STYLES.length).toBe(8);
    expect(new Set(STYLES.map((s) => s.id)).size).toBe(8);
    expect(new Set(STYLES.map((s) => s.code)).size).toBe(8);
    expect(STYLES.every((s) => s.code > 0)).toBe(true);
    expect(styleById('oil')?.name).toBe('Oil paint');
  });

  it('puts a style on pictures only and keeps strength and detail across a change', () => {
    const c = clip();
    expect(stylizeOf(c)).toBeNull();
    expect(setStylize(c, 'comic')).toBe(true);
    expect(c.stylize).toEqual({ id: 'comic', strength: 1, detail: 0.5 });
    setStylizeValue(c, 'strength', 0.456);
    setStylizeValue(c, 'detail', 7);
    expect(c.stylize).toEqual({ id: 'comic', strength: 0.46, detail: 1 });
    setStylize(c, 'neon');
    expect(c.stylize).toEqual({ id: 'neon', strength: 0.46, detail: 1 });
    expect(stylizeOf(c)).toEqual({ code: 8, strength: 0.46, detail: 1 });
    expect(setStylize(c, 'nope')).toBe(false);
    expect(setStylize(c, null)).toBe(true);
    expect(c.stylize).toBeUndefined();
    expect(setStylize(c, null)).toBe(false);
    const t = clip('text');
    expect(setStylize(t, 'cartoon')).toBe(false);
    expect(stylizeOf({ kind: 'text', stylize: { id: 'cartoon', strength: 1, detail: 0.5 } })).toBeNull();
  });

  it('shows nothing at zero strength or for an unknown style', () => {
    expect(stylizeOf({ kind: 'image', stylize: { id: 'pop', strength: 0, detail: 0.5 } })).toBeNull();
    expect(stylizeOf({ kind: 'image', stylize: { id: 'gone', strength: 1, detail: 0.5 } })).toBeNull();
  });

  it('posterizes and picks pop inks by brightness', () => {
    expect(posterize(0, 4)).toBe(0);
    expect(posterize(1, 4)).toBe(1);
    expect(posterize(0.3, 4)).toBeCloseTo(1 / 3);
    expect(posterize(0.6, 2)).toBe(1);
    expect([0.1, 0.3, 0.6, 0.9].map(popInk)).toEqual([0, 1, 2, 3]);
    expect(POP_INKS.length).toBe(4);
  });

  it('is copied with the look attributes', () => {
    const a = clip();
    setStylize(a, 'watercolour');
    const b = clip('image');
    b.id = 'c2';
    pasteAttributes(a, b, ['look']);
    expect(b.stylize).toEqual(a.stylize);
  });
});
