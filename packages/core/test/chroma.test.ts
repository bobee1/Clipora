import { describe, expect, it } from 'vitest';
import { canKey, chromaAt, hexToRgb, keepAlpha, newChroma, normalizeHex, rgbToHex, setChromaColor, setChromaValue } from '../src/chroma';
import type { Clip } from '../src/types';

const clip = (kind: Clip['kind'] = 'video'): Clip => ({ id: 'c', trackId: 't', kind, start: 0, duration: 5, offset: 0 } as unknown as Clip);

describe('chroma key', () => {
  it('reads and writes colours', () => {
    expect(normalizeHex('#0F0')).toBe('#00ff00');
    expect(normalizeHex('12abef')).toBe('#12abef');
    expect(normalizeHex('green')).toBeNull();
    expect(rgbToHex(255, 0, 128)).toBe('#ff0080');
    expect(hexToRgb('#ff0000')).toEqual([1, 0, 0]);
  });
  it('only pictures can be keyed', () => {
    expect(canKey(clip('image'))).toBe(true);
    const t = clip('text');
    setChromaColor(t, '#00ff00');
    expect(t.chroma).toBeUndefined();
  });
  it('picking a colour turns the key on and keeps the other settings', () => {
    const c = clip();
    expect(chromaAt(c)).toBeNull();
    setChromaColor(c, '#00ff00');
    expect(chromaAt(c)?.color).toBe('#00ff00');
    setChromaValue(c, 'shadow', 0.7);
    setChromaColor(c, '#0000ff');
    expect(c.chroma).toMatchObject({ color: '#0000ff', shadow: 0.7 });
    setChromaValue(c, 'intensity', 0);
    expect(chromaAt(c)).toBeNull();
    setChromaValue(c, 'feather', 9);
    expect(c.chroma!.feather).toBe(1);
  });
  it('takes the key colour out and keeps other colours, whatever their lightness', () => {
    const k = newChroma('#00ff00');
    expect(keepAlpha([0, 1, 0], k)).toBe(0);
    expect(keepAlpha([0.05, 0.6, 0.1], k)).toBe(0); // a darker green in shade
    expect(keepAlpha([1, 0, 0], k)).toBe(1);
    expect(keepAlpha([0.9, 0.75, 0.6], k)).toBe(1); // skin
    expect(keepAlpha([0, 0, 0], k)).toBe(1);
    expect(keepAlpha([1, 1, 1], k)).toBe(1);
    const wide = { ...k, intensity: 1 };
    expect(keepAlpha([0.4, 0.7, 0.4], wide)).toBeLessThan(keepAlpha([0.4, 0.7, 0.4], k) + 1e-9);
  });
});
