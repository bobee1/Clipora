import { describe, expect, it } from 'vitest';
import { addClip, canSwitchTrack, createClip, createProject, mainTrack, setKey, switchTrack } from '../src';

function proj() {
  const p = createProject('s', '16:9');
  const a = addClip(p, createClip('video', { duration: 4, mediaId: 'a' }), { at: 0 });
  const b = addClip(p, createClip('image', { duration: 3, mediaId: 'b' }), { at: 4 });
  const c = addClip(p, createClip('video', { duration: 5, mediaId: 'c' }), { at: 7 });
  const o = addClip(p, createClip('image', { duration: 2, mediaId: 'o' }), { at: 9, toMain: false });
  const t = addClip(p, createClip('text', { duration: 2 }), { at: 1, toMain: false });
  return { p, a, b, c, o, t };
}

describe('switching between the main track and an overlay', () => {
  it('moves a main-track clip up, keeping its time and edits, and closes the gap', () => {
    const { p, a, b, c } = proj();
    b.transform.scale = setKey(b.transform.scale, 1, 0.5);
    a.transition = { id: 'mix', duration: 0.5 };
    b.transition = { id: 'mix', duration: 0.5 };
    expect(switchTrack(p, [b.id])).toEqual({ toOverlay: 1, toMain: 0 });
    const main = mainTrack(p);
    expect(b.trackId).not.toBe(main.id);
    expect(p.tracks.find((t) => t.id === b.trackId)!.kind).toBe('overlay');
    expect([b.start, b.duration]).toEqual([4, 3]);
    expect(b.transform.scale.keys!.length).toBe(1);
    expect(b.transition).toBeUndefined();
    expect(c.start).toBe(4);
    expect(a.transition).toBeTruthy();
  });

  it('moves an overlay clip into the main track at its place, and only picture clips switch', () => {
    const { p, a, b, c, o, t } = proj();
    expect(canSwitchTrack(p, t)).toBe(false);
    expect(switchTrack(p, [o.id, t.id])).toEqual({ toOverlay: 0, toMain: 1 });
    const main = mainTrack(p);
    expect(o.trackId).toBe(main.id);
    // Its middle (10 s) falls in clip c (7 to 12), past c's middle? c's middle is 9.5, so o goes after c.
    expect(o.start).toBe(12);
    expect([a.start, b.start, c.start]).toEqual([0, 4, 7]);
    expect(p.tracks.filter((x) => x.kind === 'overlay').length).toBe(1);
    // And back again.
    expect(switchTrack(p, [o.id])).toEqual({ toOverlay: 1, toMain: 0 });
    expect(o.start).toBe(12);
  });
});
