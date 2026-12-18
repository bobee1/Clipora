import { describe, expect, it } from 'vitest';
import { attrGroupsOf, canTakeAttr, createClip, fitAnimated, pasteAttributes, type Clip } from '../src';

const video = (duration = 4): Clip => createClip('video', { duration, mediaId: 'm1' });

describe('copy and paste attributes', () => {
  it('lists only the groups a clip has something in', () => {
    const c = video();
    expect(attrGroupsOf(c)).toEqual([]);
    c.filter = { id: 'bright', intensity: { value: 0.8 } } as Clip['filter'];
    c.transform.scale = { value: 1.5 };
    c.fadeIn = 0.5;
    expect(attrGroupsOf(c)).toEqual(['transform', 'filter', 'audio']);
  });

  it('pastes the chosen groups and leaves the rest, the media and the timing alone', () => {
    const a = video(6), b = video(4);
    a.filter = { id: 'noir', intensity: { value: 0.5 } } as Clip['filter'];
    a.adjust = { exposure: { value: 0.3 } } as Clip['adjust'];
    a.wheels = { gain: { x: 0.2, y: 0, l: 0.1 } };
    a.chroma = { color: '#00ff00', strength: 0.4, shadow: 0 } as unknown as Clip['chroma'];
    b.mediaId = 'm2';
    b.start = 10;
    const done = pasteAttributes(a, b, ['filter', 'adjust']);
    expect(done).toEqual(['filter', 'adjust']);
    expect(b.filter).toEqual(a.filter);
    expect(b.filter).not.toBe(a.filter);
    expect(b.adjust).toEqual({ exposure: { value: 0.3 } });
    expect(b.wheels).toEqual({ gain: { x: 0.2, y: 0, l: 0.1 } });
    expect(b.wheels).not.toBe(a.wheels);
    expect(b.chroma).toBeUndefined();
    expect([b.mediaId, b.start, b.duration]).toEqual(['m2', 10, 4]);
  });

  it('a pasted group with nothing in it clears that group', () => {
    const a = video(), b = video();
    b.filter = { id: 'noir', intensity: { value: 0.5 } } as Clip['filter'];
    pasteAttributes(a, b, ['filter']);
    expect(b.filter).toBeUndefined();
  });

  it('keys past the end of a shorter clip are dropped, with a key at the end', () => {
    const a = { value: 0, keys: [{ t: 0, v: 0, ease: 'linear' as const }, { t: 4, v: 1, ease: 'linear' as const }] };
    expect(fitAnimated(a, 2)).toEqual({ value: 0, keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 2, v: 0.5, ease: 'linear' }] });
    expect(fitAnimated(a, 5)).toEqual(a);
  });

  it('animations shrink to fit, and do not cross between text and pictures', () => {
    const a = video(4), b = video(1);
    a.anim = { in: { id: 'fade', duration: 1 }, out: { id: 'fade', duration: 1 } };
    pasteAttributes(a, b, ['animation']);
    expect(b.anim).toEqual({ in: { id: 'fade', duration: 0.5 }, out: { id: 'fade', duration: 0.5 } });
    const t = createClip('text', { duration: 3 });
    expect(pasteAttributes(a, t, ['animation'])).toEqual([]);
  });

  it('text style moves between text clips and the words stay', () => {
    const a = createClip('text', { duration: 3 }), b = createClip('text', { duration: 3 });
    a.text = { ...a.text!, content: 'First', color: '#ff0000', size: 120 };
    b.text = { ...b.text!, content: 'Second' };
    pasteAttributes(a, b, ['text']);
    expect(b.text).toMatchObject({ content: 'Second', color: '#ff0000', size: 120 });
  });

  it('skips what a clip of the other kind cannot take', () => {
    expect(canTakeAttr('audio', 'filter')).toBe(false);
    expect(canTakeAttr('audio', 'audio')).toBe(true);
    expect(canTakeAttr('text', 'mask')).toBe(false);
    const a = video(), s = createClip('audio', { duration: 3 });
    a.fadeIn = 1;
    a.volume = { value: 0.5 };
    a.filter = { id: 'noir', intensity: { value: 0.5 } } as Clip['filter'];
    expect(pasteAttributes(a, s, ['filter', 'audio'])).toEqual(['audio']);
    expect([s.volume.value, s.fadeIn, s.filter]).toEqual([0.5, 1, undefined]);
  });
});
