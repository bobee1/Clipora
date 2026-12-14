import { describe, expect, it } from 'vitest';
import { ease, neighbourKeys, removeKey, setKey, setValue, splitAnimated, valueAt } from '../src/keyframes';

describe('keyframes', () => {
  it('returns the constant when there are no keys', () => {
    expect(valueAt({ value: 3 }, 10)).toBe(3);
  });

  it('interpolates linearly and holds outside the keys', () => {
    let a = setKey({ value: 0 }, 1, 0);
    a = setKey(a, 3, 10);
    expect(valueAt(a, 0)).toBe(0);
    expect(valueAt(a, 2)).toBeCloseTo(5);
    expect(valueAt(a, 5)).toBe(10);
  });

  it('applies easing from the earlier key', () => {
    let a = setKey({ value: 0 }, 0, 0, 'easeIn');
    a = setKey(a, 1, 1);
    expect(valueAt(a, 0.5)).toBeCloseTo(0.125);
    expect(ease('easeOut', 0.5)).toBeCloseTo(0.875);
    expect(ease('easeInOut', 0.5)).toBeCloseTo(0.5);
    const h = setKey(setKey({ value: 0 }, 0, 2, 'hold'), 1, 8);
    expect(valueAt(h, 0.99)).toBe(2);
  });

  it('replaces a key at the same time and keeps keys sorted', () => {
    let a = setKey({ value: 0 }, 2, 1);
    a = setKey(a, 0, 5);
    a = setKey(a, 2.001, 7);
    expect(a.keys!.map((k) => [k.t, k.v])).toEqual([
      [0, 5],
      [2, 7],
    ]);
  });

  it('setValue edits the constant or adds a key when animated', () => {
    expect(setValue({ value: 1 }, 4, 2)).toEqual({ value: 2 });
    const a = setValue(setKey({ value: 0 }, 0, 0), 2, 4);
    expect(a.keys!.length).toBe(2);
  });

  it('removing the last key turns it back into a constant at that value', () => {
    const a = setKey({ value: 0 }, 1, 6);
    expect(removeKey(a, 1)).toEqual({ value: 6 });
  });

  it('finds neighbouring keys', () => {
    let a = setKey({ value: 0 }, 1, 0);
    a = setKey(a, 2, 0);
    a = setKey(a, 4, 0);
    expect(neighbourKeys(a, 2)).toEqual({ prev: 1, next: 4 });
  });

  it('splits with continuous values on both sides', () => {
    let a = setKey({ value: 0 }, 0, 0);
    a = setKey(a, 4, 8);
    const [l, r] = splitAnimated(a, 1);
    expect(valueAt(l, 1)).toBeCloseTo(2);
    expect(valueAt(r, 0)).toBeCloseTo(2);
    expect(valueAt(r, 3)).toBeCloseTo(8);
    expect(valueAt(r, 1.5)).toBeCloseTo(valueAt(a, 2.5));
  });
});
