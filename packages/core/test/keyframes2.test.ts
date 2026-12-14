import { describe, expect, it } from 'vitest';
import { constant, easeAt, keyIndexAt, moveKey, setKey, toggleKey, valueAt } from '../src/keyframes';
import { clipHasKeyAt, clipKeyTimes } from '../src/timeline';
import { createClip } from '../src/project';

describe('keyframe editing', () => {
  it('toggleKey adds a key holding the current value, then removes it', () => {
    let a = constant(0.5);
    a = toggleKey(a, 1);
    expect(a.keys).toHaveLength(1);
    expect(valueAt(a, 1)).toBe(0.5);
    a = setKey(a, 3, 1);
    a = toggleKey(a, 2); // between keys: holds the interpolated value
    expect(valueAt(a, 2)).toBeCloseTo(0.75);
    expect(a.keys).toHaveLength(3);
    a = toggleKey(a, 2);
    expect(a.keys).toHaveLength(2);
  });

  it('removing the last key leaves a constant at that value', () => {
    let a = toggleKey(constant(0.3), 1);
    a = toggleKey(a, 1);
    expect(a.keys).toBeUndefined();
    expect(a.value).toBeCloseTo(0.3);
  });

  it('easeAt reports the ease of the key under t', () => {
    const a = setKey(setKey(constant(0), 0, 0, 'easeIn'), 2, 1);
    expect(easeAt(a, 0)).toBe('easeIn');
    expect(easeAt(a, 1)).toBeUndefined();
  });

  it('moveKey moves a key and keeps order', () => {
    let a = setKey(setKey(setKey(constant(0), 0, 0), 1, 5), 2, 10);
    a = moveKey(a, 1, 1.5);
    expect(a.keys!.map((k) => k.t)).toEqual([0, 1.5, 2]);
    expect(keyIndexAt(a, 1.5)).toBe(1);
    a = moveKey(a, 1.5, 2); // replaces the key at 2
    expect(a.keys!.map((k) => k.v)).toEqual([0, 5]);
  });

  it('clipKeyTimes merges keys across properties', () => {
    const c = createClip('video', { duration: 5 });
    c.transform.x = setKey(setKey(constant(0), 0, 0), 2, 1);
    c.transform.scale = setKey(constant(1), 2.001, 2);
    c.volume = setKey(constant(1), 4, 0);
    expect(clipKeyTimes(c)).toEqual([0, 2, 4]);
    expect(clipHasKeyAt(c, 4)).toBe(true);
    expect(clipHasKeyAt(c, 3)).toBe(false);
  });
});
