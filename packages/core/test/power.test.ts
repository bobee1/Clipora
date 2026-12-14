import { describe, expect, it } from 'vitest';
import {
  addClip,
  clone,
  addMarker,
  clipsOnTrack,
  createClip,
  createProject,
  deleteClips,
  mainTrack,
  moveClip,
  moveClips,
  moveMarker,
  pasteClips,
  removeMarker,
  rippleDelete,
  setMainMagnet,
  snapPoints,
  trimClip,
  trimToTime,
  type Project,
} from '../src';

const md = () => 100;
function setup(): Project {
  const p = createProject('t', '16:9');
  for (const n of [4, 3, 5]) addClip(p, createClip('color', { duration: n }), { at: 1e9 });
  return p;
}
const starts = (p: Project) => clipsOnTrack(p, mainTrack(p).id).map((c) => +c.start.toFixed(3));

describe('main track magnet', () => {
  it('keeps gaps when off and closes them when turned back on', () => {
    const p = setup();
    expect(starts(p)).toEqual([0, 4, 7]);
    setMainMagnet(p, false);
    const [a, b] = clipsOnTrack(p, mainTrack(p).id);
    deleteClips(p, [a!.id]);
    expect(starts(p)).toEqual([4, 7]);
    moveClip(p, b!.id, 13, mainTrack(p).id);
    expect(starts(p)).toEqual([7, 13]);
    setMainMagnet(p, true);
    expect(starts(p)).toEqual([0, 5]);
    expect(p.mainMagnet).toBeUndefined();
  });
  it('pushes a clip that lands on another to the right when off', () => {
    const p = setup();
    setMainMagnet(p, false);
    const list = clipsOnTrack(p, mainTrack(p).id);
    moveClip(p, list[2]!.id, 1, mainTrack(p).id);
    const after = clipsOnTrack(p, mainTrack(p).id);
    for (let i = 1; i < after.length; i++) expect(after[i]!.start).toBeGreaterThanOrEqual(after[i - 1]!.start + after[i - 1]!.duration - 1e-9);
  });
  it('trims the start in place when off', () => {
    const p = setup();
    setMainMagnet(p, false);
    const b = clipsOnTrack(p, mainTrack(p).id)[1]!;
    trimClip(p, b.id, 'start', 5, md);
    expect(b.start).toBeCloseTo(5);
    expect(starts(p)).toEqual([0, 5, 7]);
  });
});

describe('ripple edits', () => {
  it('ripple delete closes the gap on an overlay track only', () => {
    const p = setup();
    const t1 = addClip(p, createClip('text', { duration: 2 }), { at: 0, toMain: false });
    const t2 = addClip(p, createClip('text', { duration: 2 }), { at: 3, toMain: false, trackId: t1.trackId });
    const t3 = addClip(p, createClip('text', { duration: 1 }), { at: 8, toMain: false, trackId: t1.trackId });
    expect(rippleDelete(p, [t1.id])).toBe(1);
    expect(t2.start).toBeCloseTo(1);
    expect(t3.start).toBeCloseTo(6);
    expect(starts(p)).toEqual([0, 4, 7]);
  });
  it('delete left and right keep the clip in place and pull later clips in', () => {
    const p = setup();
    const t1 = addClip(p, createClip('text', { duration: 4 }), { at: 1, toMain: false });
    const t2 = addClip(p, createClip('text', { duration: 2 }), { at: 6, toMain: false, trackId: t1.trackId });
    expect(trimToTime(p, t1.id, 2, 'left', md)).toBe(true);
    expect(t1.start).toBeCloseTo(1);
    expect(t1.duration).toBeCloseTo(3);
    expect(t2.start).toBeCloseTo(5);
    expect(trimToTime(p, t1.id, 3, 'right', md)).toBe(true);
    expect(t1.duration).toBeCloseTo(2);
    expect(t2.start).toBeCloseTo(4);
    const m = clipsOnTrack(p, mainTrack(p).id)[0]!;
    expect(trimToTime(p, m.id, 1, 'left', md)).toBe(true);
    expect(starts(p)).toEqual([0, 3, 6]);
    expect(trimToTime(p, m.id, 9, 'left', md)).toBe(false);
  });
});

describe('groups and paste', () => {
  it('moves a group keeping its spacing and reorders main clips as a block', () => {
    const p = setup();
    const [a, b, c] = clipsOnTrack(p, mainTrack(p).id);
    const t = addClip(p, createClip('text', { duration: 1 }), { at: 1, toMain: false });
    moveClips(p, [a!.id, t.id], 9);
    expect(clipsOnTrack(p, mainTrack(p).id).map((x) => x.id)).toEqual([b!.id, c!.id, a!.id]);
    expect(t.start).toBeCloseTo(10);
    moveClips(p, [t.id], -50);
    expect(t.start).toBe(0);
  });
  it('pastes copies at the playhead with new ids', () => {
    const p = setup();
    const [a] = clipsOnTrack(p, mainTrack(p).id);
    const t = addClip(p, createClip('text', { duration: 1 }), { at: 1, toMain: false });
    const made = pasteClips(p, [clone(a!), clone(t)], 4, [a!.id]);
    expect(made).toHaveLength(2);
    expect(new Set(p.clips.map((c) => c.id)).size).toBe(p.clips.length);
    const main = clipsOnTrack(p, mainTrack(p).id);
    expect(main).toHaveLength(4);
    expect(main[1]!.id).toBe(made[0]!.id);
    expect(made[1]!.start).toBeCloseTo(5);
    expect(made[1]!.trackId).not.toBe(mainTrack(p).id);
  });
});

describe('markers', () => {
  it('adds, moves, snaps and removes markers', () => {
    const p = setup();
    const m = addMarker(p, 2.5);
    expect(addMarker(p, 2.5001).id).toBe(m.id);
    addMarker(p, 1);
    expect(p.markers!.map((x) => x.t)).toEqual([1, 2.5]);
    moveMarker(p, m.id, 0.5);
    expect(p.markers![0]!.id).toBe(m.id);
    expect(snapPoints(p, [], 0)).toContain(0.5);
    removeMarker(p, m.id);
    removeMarker(p, p.markers![0]!.id);
    expect(p.markers).toBeUndefined();
  });
});
