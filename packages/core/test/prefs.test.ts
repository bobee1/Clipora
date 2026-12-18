import { describe, expect, it } from 'vitest';
import { clampPref, EDIT_PREF_DEFAULTS, normalizeEditPrefs, prefClipLength } from '../src/index';

describe('editor preferences', () => {
  it('fall back to the defaults for missing or broken values', () => {
    expect(normalizeEditPrefs(null)).toEqual(EDIT_PREF_DEFAULTS);
    expect(normalizeEditPrefs('x')).toEqual(EDIT_PREF_DEFAULTS);
    expect(normalizeEditPrefs({ photo: 'abc', text: NaN, effect: Infinity })).toEqual(EDIT_PREF_DEFAULTS);
    expect(EDIT_PREF_DEFAULTS).toEqual({ photo: 4, text: 3, effect: 3, transition: 0.5, freeze: 3 });
  });
  it('keep values inside their limits, to a tenth of a second', () => {
    const p = normalizeEditPrefs({ photo: 7.26, text: 0.1, effect: 999, transition: 9, freeze: '2.5', extra: 1 });
    expect(p).toEqual({ photo: 7.3, text: 0.5, effect: 60, transition: 3, freeze: 2.5 });
    expect(clampPref('transition', 0.01)).toBe(0.1);
    expect('extra' in p).toBe(false);
  });
  it('give a still photo the photo length and leave video and moving pictures as they are', () => {
    expect(prefClipLength({ kind: 'image', duration: 0 }, { photo: 6 }, 4)).toBe(6);
    expect(prefClipLength({ kind: 'image', duration: 2, anim: { duration: 2 } }, { photo: 6 }, 2)).toBe(2);
    expect(prefClipLength({ kind: 'video', duration: 12 }, { photo: 6 }, 12)).toBe(12);
  });
});
