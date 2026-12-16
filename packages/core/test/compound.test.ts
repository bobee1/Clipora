import { describe, expect, it } from 'vitest';
import {
  addClip,
  breakApart,
  clipById,
  clipsOnTrack,
  compoundBlocker,
  compoundProject,
  createClip,
  createProject,
  innerScene,
  mainTrack,
  makeCompound,
  sceneClips,
  sceneVisibleAt,
  splitClip,
  storeCompound,
  trimClip,
  type Project,
} from '../src';

/** Main: A 0-4, B 4-7, C 7-10. Overlay: title 1-3. Audio: music 0-6. */
function setup(): { p: Project; a: string; b: string; c: string; title: string; music: string } {
  const p = createProject();
  const a = addClip(p, createClip('video', { mediaId: 'm1', duration: 4 }), { at: 0 });
  const b = addClip(p, createClip('video', { mediaId: 'm2', duration: 3 }), { at: 10 });
  const c = addClip(p, createClip('image', { mediaId: 'm3', duration: 3 }), { at: 20 });
  const title = addClip(p, createClip('text', { duration: 2 }), { at: 1, toMain: false });
  const music = addClip(p, createClip('audio', { mediaId: 'm4', duration: 6 }), { at: 0 });
  return { p, a: a.id, b: b.id, c: c.id, title: title.id, music: music.id };
}
const nofs = () => 10;

describe('compound clips', () => {
  it('says why clips cannot be put together', () => {
    const { p, a, c, title } = setup();
    expect(compoundBlocker(p, [a])).toMatch(/two or more/);
    // A and C leave B in between on the main track.
    expect(compoundBlocker(p, [a, c])).toMatch(/in between/);
    expect(compoundBlocker(p, [a, title])).toBeNull();
  });

  it('puts the clips in one compound where they were, keeping their tracks inside', () => {
    const { p, a, b, c, title, music } = setup();
    const k = makeCompound(p, [a, b, title, music])!;
    expect(k.kind).toBe('compound');
    expect(k.start).toBe(0);
    expect(k.duration).toBe(7);
    expect(k.trackId).toBe(mainTrack(p).id);
    expect(k.name).toBe('Compound clip 1');
    // The rest of the main track follows it; the empty overlay and audio tracks are gone.
    expect(clipsOnTrack(p, mainTrack(p).id).map((x) => x.id)).toEqual([k.id, c]);
    expect(p.tracks.length).toBe(1);
    // Inside: three tracks, clips timed from the compound's start.
    expect(k.compound!.tracks.map((t) => t.kind)).toEqual(['overlay', 'main', 'audio']);
    expect(k.compound!.clips.find((x) => x.id === title)!.start).toBe(1);
    expect(k.compound!.clips.find((x) => x.id === b)!.start).toBe(4);
    // A second one gets the next number.
    const p2 = setup();
    makeCompound(p2.p, [p2.a, p2.b]);
    expect(makeCompound(p2.p, [p2.title, p2.music])!.name).toBe('Compound clip 2');
  });

  it('keeps an overlay-only compound on its track, with an empty main track inside', () => {
    const { p, title, music } = setup();
    const k = makeCompound(p, [title, music])!;
    expect(p.tracks.find((t) => t.id === k.trackId)!.kind).toBe('overlay');
    expect(k.compound!.tracks.map((t) => t.kind)).toEqual(['overlay', 'main', 'audio']);
    expect(k.start).toBe(0);
    expect(k.duration).toBe(6);
  });

  it('plays its contents at its place on the timeline, through trims', () => {
    const { p, a, b, title } = setup();
    const k = makeCompound(p, [a, b, title])!;
    let s = innerScene(p, k);
    expect(s.clips.find((x) => x.id === `${k.id}/${b}`)!.start).toBe(4);
    // Trim one second off the front: the contents move back by one second, the compound stays at 0.
    expect(trimClip(p, k.id, 'start', 1, nofs)).toBe(true);
    const k2 = clipById(p, k.id)!;
    expect(k2.inPoint).toBeCloseTo(1);
    expect(k2.start).toBe(0);
    s = innerScene(p, k2);
    expect(s.clips.find((x) => x.id === `${k.id}/${b}`)!.start).toBeCloseTo(3);
    // It can't be stretched past its contents.
    trimClip(p, k.id, 'end', 20, nofs);
    expect(clipById(p, k.id)!.duration).toBeCloseTo(6);
    // Every clip at every depth, with its compound around it.
    const all = sceneClips(p);
    const inner = all.find((x) => x.clip.id === `${k.id}/${a}`)!;
    expect(inner.parents.map((x) => x.clip.id)).toEqual([k.id]);
    expect(sceneVisibleAt(inner, 0.5)).toBe(true);
    // A starts at 0 inside but is cut off by the trim until it ends at 3 on the outer timeline.
    expect(sceneVisibleAt(inner, 3.5)).toBe(false);
  });

  it('splits like any clip, each half showing its part', () => {
    const { p, a, b } = setup();
    const k = makeCompound(p, [a, b])!;
    const r = splitClip(p, k.id, 5)!;
    expect(r.inPoint).toBeCloseTo(5);
    expect(r.compound!.clips.length).toBe(2);
    expect(innerScene(p, r).clips.find((x) => x.id.endsWith(b))!.start).toBeCloseTo(4);
  });

  it('writes edits back and fits itself to shorter contents', () => {
    const { p, a, b } = setup();
    const k = makeCompound(p, [a, b])!;
    const inner = compoundProject(p, k);
    expect(inner.clips.length).toBe(2);
    inner.clips = inner.clips.filter((x) => x.id !== b);
    expect(storeCompound(p, k.id, inner)).toBe(true);
    expect(clipById(p, k.id)!.duration).toBe(4);
    // The next main clip moves up.
    expect(clipsOnTrack(p, mainTrack(p).id)[1]!.start).toBe(4);
    // Emptied, the compound goes.
    inner.clips = [];
    storeCompound(p, k.id, inner);
    expect(clipById(p, k.id)).toBeUndefined();
  });

  it('breaks apart into the part it shows, back on the right tracks', () => {
    const { p, a, b, c, title, music } = setup();
    const k = makeCompound(p, [a, b, title, music])!;
    trimClip(p, k.id, 'start', 2, nofs);
    const placed = breakApart(p, k.id);
    expect(clipById(p, k.id)).toBeUndefined();
    // A was cut to its last 2 s, the title to its last second, the music to 4 s.
    const main = clipsOnTrack(p, mainTrack(p).id);
    expect(main.length).toBe(3);
    expect(main[0]!.duration).toBeCloseTo(2);
    expect(main[0]!.inPoint).toBeCloseTo(2);
    expect(main[2]!.id).toBe(c);
    const t = placed.find((x) => x.kind === 'text')!;
    expect(t.start).toBeCloseTo(0);
    expect(t.duration).toBeCloseTo(1);
    expect(p.tracks.find((x) => x.id === t.trackId)!.kind).toBe('overlay');
    const m = placed.find((x) => x.kind === 'audio')!;
    expect(m.duration).toBeCloseTo(4);
    expect(m.inPoint).toBeCloseTo(2);
    expect(p.tracks.find((x) => x.id === m.trackId)!.kind).toBe('audio');
    expect([title, music].every((id) => !!clipById(p, id) || placed.some((x) => x.kind !== 'video'))).toBe(true);
  });
});
