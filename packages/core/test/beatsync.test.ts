import { describe, expect, it } from 'vitest';
import {
  addClip,
  beatSources,
  beatSpacing,
  beatSync,
  clipEnd,
  clipsOnTrack,
  createClip,
  createProject,
  mainTrack,
  musicBeats,
  placeOnBeats,
  setMainMagnet,
  splitOnBeats,
  type Project,
} from '../src';

const md = (id: string) => (id === 'short' ? 1.2 : 60);

/** A project with a music clip whose beats fall every half second from 0.5 s, and n photos of 3 s on main. */
function montage(n = 4) {
  const p = createProject();
  const music = addClip(p, createClip('audio', { mediaId: 'song', duration: 20 }), { at: 0 });
  music.beats = Array.from({ length: 38 }, (_, i) => +(0.5 + i * 0.5).toFixed(2));
  const photos = Array.from({ length: n }, (_, i) =>
    addClip(p, createClip('image', { mediaId: `img${i}`, duration: 3 }), { at: i * 3 }),
  );
  return { p, music, photos };
}

const ends = (p: Project) => clipsOnTrack(p, mainTrack(p).id).map((c) => +clipEnd(c).toFixed(3));

describe('musicBeats', () => {
  it('takes marks from music and leaves out the main track’s own sound', () => {
    const { p, music } = montage(1);
    const v = addClip(p, createClip('video', { mediaId: 'v', duration: 4 }), { at: 3 });
    v.beats = [1, 2];
    expect(musicBeats(p)).toEqual(music.beats);
    expect(musicBeats(p, v.id)).toEqual([4, 5]);
    expect(beatSources(p).map((c) => c.id)).toEqual([music.id]);
  });

  it('counts two marks on the same hit once', () => {
    const { p } = montage(1);
    const sfx = addClip(p, createClip('audio', { mediaId: 's', duration: 2 }), { at: 0 });
    sfx.beats = [1.01];
    const bs = musicBeats(p);
    expect(bs.filter((b) => Math.abs(b - 1) < 0.05)).toHaveLength(1);
  });
});

describe('beatSync', () => {
  it('cuts every photo to end on the next beat, each starting where the last ends', () => {
    const { p, music } = montage(4);
    const r = beatSync(p, null, music.beats!, 1, md);
    expect(r).toEqual({ cut: 4, shortened: 0, left: 0 });
    expect(ends(p)).toEqual([0.5, 1, 1.5, 2]);
  });

  it('steps by 2 or 4 beats', () => {
    const a = montage(3);
    beatSync(a.p, null, a.music.beats!, 2, md);
    expect(ends(a.p)).toEqual([1, 2, 3]);
    const b = montage(3);
    beatSync(b.p, null, b.music.beats!, 4, md);
    expect(ends(b.p)).toEqual([2, 4, 6]);
  });

  it('skips a beat that would leave a clip too short to see', () => {
    const { p } = montage(2);
    // First beat is 0.1 s in: too soon, so the clip ends on the one after.
    const r = beatSync(p, null, [0.1, 1, 2], 1, md);
    expect(r.cut).toBe(2);
    expect(ends(p)).toEqual([1, 2]);
  });

  it('only cuts the chosen clips, and later clips follow on', () => {
    const { p, music, photos } = montage(3);
    beatSync(p, [photos[1]!.id], music.beats!, 1, md);
    // Photo 1 starts at 3 and ends on the next beat after 3.25.
    expect(ends(p)).toEqual([3, 3.5, 6.5]);
  });

  it('ends a video that is too short for its beat on the last beat it can reach', () => {
    const p = createProject();
    const music = addClip(p, createClip('audio', { mediaId: 'song', duration: 20 }), { at: 0 });
    music.beats = [0.5, 1, 1.5, 2, 2.5];
    addClip(p, createClip('video', { mediaId: 'short', duration: 1.2 }), { at: 0 });
    const r = beatSync(p, null, music.beats, 2, md);
    // Wants beat 2 (1.0), can reach 1.2: fits. With 4 it wants 2.0, can only reach 1.0.
    expect(r.cut).toBe(1);
    expect(ends(p)).toEqual([1]);
    const q = createProject();
    const m2 = addClip(q, createClip('audio', { mediaId: 'song', duration: 20 }), { at: 0 });
    m2.beats = [0.5, 1, 1.5, 2, 2.5];
    addClip(q, createClip('video', { mediaId: 'short', duration: 1.2 }), { at: 0 });
    expect(beatSync(q, null, m2.beats, 4, md)).toEqual({ cut: 0, shortened: 1, left: 0 });
    expect(ends(q)).toEqual([1]);
  });

  it('leaves clips past the last beat as they are', () => {
    const { p } = montage(3);
    const r = beatSync(p, null, [1, 2], 1, md);
    expect(r).toEqual({ cut: 2, shortened: 0, left: 1 });
    expect(ends(p)).toEqual([1, 2, 5]);
  });

  it('works with the main track magnet off', () => {
    const { p, music } = montage(2);
    setMainMagnet(p, false);
    beatSync(p, null, music.beats!, 1, md);
    // Gaps stay: clip 2 still starts at 3.
    expect(ends(p)).toEqual([0.5, 3.5]);
  });

  it('does nothing on a locked main track', () => {
    const { p, music } = montage(2);
    mainTrack(p).locked = true;
    expect(beatSync(p, null, music.beats!, 1, md)).toEqual({ cut: 0, shortened: 0, left: 0 });
    expect(ends(p)).toEqual([3, 6]);
  });
});

describe('splitOnBeats', () => {
  it('cuts one long shot on every beat inside it, or every other beat', () => {
    const p = createProject();
    const v = addClip(p, createClip('video', { mediaId: 'v', duration: 3 }), { at: 0 });
    expect(splitOnBeats(p, [v.id], [0, 1, 2, 3], 1)).toBe(2);
    expect(ends(p)).toEqual([1, 2, 3]);
    const q = createProject();
    const w = addClip(q, createClip('video', { mediaId: 'v', duration: 4 }), { at: 0 });
    expect(splitOnBeats(q, [w.id], [0.5, 1, 1.5, 2, 2.5, 3, 3.5], 2)).toBe(3);
    expect(ends(q)).toEqual([1, 2, 3, 4]);
    // The first piece keeps the original id.
    expect(clipsOnTrack(q, mainTrack(q).id)[0]!.id).toBe(w.id);
  });
});

describe('placeOnBeats', () => {
  it('lines up stickers one per beat, starting from the beat nearest the first', () => {
    const { p, music } = montage(2);
    const s = [0, 1, 2].map((i) =>
      addClip(p, createClip('sticker', { duration: 0.4, sticker: { id: 'star' } as never }), { at: 1.1 + i * 0.1 }),
    );
    const n = placeOnBeats(p, s.map((c) => c.id), music.beats!, 1);
    expect(n).toBe(3);
    expect(s.map((c) => c.start)).toEqual([1, 1.5, 2]);
    placeOnBeats(p, s.map((c) => c.id), music.beats!, 2);
    expect(s.map((c) => c.start)).toEqual([1, 2, 3]);
  });

  it('leaves main-track clips alone', () => {
    const { p, music, photos } = montage(2);
    expect(placeOnBeats(p, [photos[1]!.id], music.beats!, 1)).toBe(0);
  });
});

describe('beatSpacing', () => {
  it('gives the usual gap between beats', () => {
    expect(beatSpacing([0, 0.5, 1, 1.5, 3])).toBe(0.5);
    expect(beatSpacing([1])).toBeUndefined();
  });
});
