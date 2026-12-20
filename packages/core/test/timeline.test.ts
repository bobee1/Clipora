import { describe, expect, it } from 'vitest';
import {
  addClip,
  clipsOnTrack,
  createClip,
  createProject,
  deleteClips,
  duplicateClip,
  mainTrack,
  moveClip,
  projectDuration,
  setKey,
  setSpeed,
  snap,
  snapPoints,
  splitClip,
  trimClip,
  valueAt,
  visualStackAt,
} from '../src';

const media: Record<string, number> = { m1: 10, m2: 6, a1: 20 };
const dur = (id: string) => media[id];

function setup() {
  const p = createProject();
  const a = addClip(p, createClip('video', { mediaId: 'm1', duration: 5 }), { at: 0 });
  const b = addClip(p, createClip('video', { mediaId: 'm2', duration: 6 }), { at: 99 });
  return { p, a, b };
}

describe('main track', () => {
  it('packs clips end to end', () => {
    const { p, a, b } = setup();
    expect([a.start, b.start]).toEqual([0, 5]);
    expect(projectDuration(p)).toBe(11);
  });

  it('inserts by drop position', () => {
    const { p, a, b } = setup();
    const c = addClip(p, createClip('image', { duration: 2 }), { at: 1 });
    expect(clipsOnTrack(p, mainTrack(p).id).map((x) => x.id)).toEqual([c.id, a.id, b.id]);
    expect(b.start).toBe(7);
  });

  it('reorders when a clip is moved', () => {
    const { p, a, b } = setup();
    moveClip(p, a.id, 9, mainTrack(p).id);
    expect(clipsOnTrack(p, mainTrack(p).id).map((x) => x.id)).toEqual([b.id, a.id]);
    expect(a.start).toBe(6);
  });

  it('trimming the start keeps the clip in place and moves the source in-point', () => {
    const { p, a, b } = setup();
    trimClip(p, a.id, 'start', 2, dur);
    expect(a.start).toBe(0);
    expect(a.duration).toBe(3);
    expect(a.inPoint).toBe(2);
    expect(b.start).toBe(3);
  });

  it('cannot trim past the source media', () => {
    const { p, a } = setup();
    trimClip(p, a.id, 'end', 50, dur);
    expect(a.duration).toBe(10);
    trimClip(p, a.id, 'start', -5, dur);
    expect(a.inPoint).toBe(0);
  });

  it('splits into two clips with the right in-points', () => {
    const { p, a } = setup();
    const r = splitClip(p, a.id, 2)!;
    expect(a.duration).toBe(2);
    expect(r.start).toBe(2);
    expect(r.duration).toBe(3);
    expect(r.inPoint).toBe(2);
  });

  it('carries keyframes across a split', () => {
    const { p, a } = setup();
    a.transform.x = setKey(setKey({ value: 0 }, 0, 0), 4, 0.4);
    const r = splitClip(p, a.id, 1)!;
    expect(valueAt(a.transform.x, 1)).toBeCloseTo(0.1);
    expect(valueAt(r.transform.x, 0)).toBeCloseTo(0.1);
    expect(valueAt(r.transform.x, 3)).toBeCloseTo(0.4);
  });

  it('closes the gap on delete', () => {
    const { p, a, b } = setup();
    deleteClips(p, [a.id]);
    expect(b.start).toBe(0);
  });

  it('duplicates right after the original', () => {
    const { p, a, b } = setup();
    const d = duplicateClip(p, a.id)!;
    expect(d.start).toBe(5);
    expect(b.start).toBe(10);
  });

  it('speed changes the length and ripples', () => {
    const { p, a, b } = setup();
    setSpeed(p, a.id, 2, dur);
    expect(a.duration).toBe(2.5);
    expect(b.start).toBe(2.5);
    setSpeed(p, a.id, 0.25, dur);
    expect(a.duration).toBe(20);
  });
});

describe('overlay and audio tracks', () => {
  it('places overlapping clips on new tracks above main and audio below', () => {
    const { p } = setup();
    const t1 = addClip(p, createClip('text'), { at: 1 });
    const t2 = addClip(p, createClip('text'), { at: 2 });
    const au = addClip(p, createClip('audio', { mediaId: 'a1', duration: 8 }), { at: 0 });
    expect(t1.trackId).not.toBe(t2.trackId);
    const order = p.tracks.map((t) => t.kind);
    expect(order).toEqual(['overlay', 'overlay', 'main', 'audio']);
    expect(p.tracks.find((t) => t.id === au.trackId)!.kind).toBe('audio');
    // the later one is on the higher track
    expect(p.tracks.findIndex((t) => t.id === t2.trackId)).toBeLessThan(p.tracks.findIndex((t) => t.id === t1.trackId));
  });

  it('cannot trim an overlay clip into its neighbour', () => {
    const p = createProject();
    const a = addClip(p, createClip('text', { duration: 2 }), { at: 0 });
    const b = addClip(p, createClip('text', { duration: 2 }), { at: 3, trackId: a.trackId });
    expect(b.trackId).toBe(a.trackId);
    trimClip(p, a.id, 'end', 10, dur);
    expect(a.duration).toBe(3);
    trimClip(p, b.id, 'start', 0, dur);
    expect(b.start).toBe(3);
  });

  it('moving onto an occupied spot finds a free track, and empty tracks are removed', () => {
    const p = createProject();
    const a = addClip(p, createClip('text', { duration: 2 }), { at: 0 });
    const b = addClip(p, createClip('text', { duration: 2 }), { at: 5, trackId: a.trackId });
    moveClip(p, b.id, 1, a.trackId);
    expect(b.trackId).not.toBe(a.trackId);
    moveClip(p, b.id, 4, a.trackId);
    expect(b.trackId).toBe(a.trackId);
    expect(p.tracks.length).toBe(2);
  });

  it('refuses audio on a visual track and edits on locked tracks', () => {
    const { p } = setup();
    const au = addClip(p, createClip('audio', { mediaId: 'a1', duration: 4 }), { at: 0 });
    expect(moveClip(p, au.id, 0, mainTrack(p).id)).toBe(false);
    p.tracks.find((t) => t.id === au.trackId)!.locked = true;
    expect(trimClip(p, au.id, 'end', 2, dur)).toBe(false);
    expect(deleteClips(p, [au.id])).toBe(0);
  });

  it('stacks visual clips main first, then overlays upward, skipping hidden tracks', () => {
    const { p, a } = setup();
    const t1 = addClip(p, createClip('text'), { at: 0 });
    const t2 = addClip(p, createClip('text'), { at: 0 });
    expect(visualStackAt(p, 1).map((c) => c.id)).toEqual([a.id, t1.id, t2.id]);
    p.tracks.find((t) => t.id === t2.trackId)!.hidden = true;
    expect(visualStackAt(p, 1).map((c) => c.id)).toEqual([a.id, t1.id]);
  });
});

describe('snapping', () => {
  it('snaps to the nearest edge within the threshold', () => {
    const { p, a } = setup();
    const pts = snapPoints(p, [a.id], 7.3);
    expect(snap(5.05, pts, 0.1)).toEqual({ t: 5, to: 5 });
    expect(snap(7.25, pts, 0.1)).toEqual({ t: 7.3, to: 7.3 });
    expect(snap(8, pts, 0.1)).toEqual({ t: 8 });
  });
});

describe('clips on whole frames', () => {
  it('cuts a file length to its last whole frame', async () => {
    const { wholeFrames } = await import('../src/index');
    expect(wholeFrames(5.02, 30) * 30).toBeCloseTo(150, 9);
    expect(wholeFrames(15.04, 30) * 30).toBeCloseTo(451, 9);
    expect(wholeFrames(5, 30)).toBe(5);
    expect(wholeFrames(2.5, 24) * 24).toBeCloseTo(60, 9);
    expect(wholeFrames(0.01, 30)).toBe(0.01);
  });
});

describe('main track drag', () => {
  it('a clip dragged to the very start goes first, even next to a clip of the same length', async () => {
    const { createProject, createClip, addClip, moveClip, mainTrack, clipsOnTrack } = await import('../src/index');
    const p = createProject();
    const a = addClip(p, createClip('video', { mediaId: 'a', duration: 5 }), { at: 0 });
    const b = addClip(p, createClip('video', { mediaId: 'b', duration: 5 }), { at: 1e9 });
    moveClip(p, b.id, 0, mainTrack(p).id);
    const order = clipsOnTrack(p, mainTrack(p).id).map((c) => c.id);
    expect(order).toEqual([b.id, a.id]);
  });
});
