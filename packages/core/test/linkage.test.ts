import { describe, expect, it } from 'vitest';
import { addClip, clipById, createClip, createProject, deleteClips, followMain, linkedTo, mainTrack, moveClip, setLinkClips, trimClip, fits, clipEnd, type Project } from '../src';

const media: Record<string, number> = { m1: 10, m2: 10, m3: 10 };
const dur = (id: string) => media[id];

function setup(link = true) {
  const p = createProject();
  if (link) setLinkClips(p, true);
  const a = addClip(p, createClip('video', { mediaId: 'm1', duration: 3 }), { at: 0 });
  const b = addClip(p, createClip('video', { mediaId: 'm2', duration: 4 }), { at: 99 });
  const c = addClip(p, createClip('video', { mediaId: 'm3', duration: 3 }), { at: 99 });
  const t = addClip(p, createClip('text', { duration: 2 }), { at: 4, toMain: false });
  const s = addClip(p, createClip('sticker', { duration: 1 }), { at: 8, toMain: false });
  const au = addClip(p, createClip('audio', { mediaId: 'm1', duration: 1 }), { at: 0.5 });
  return { p, a, b, c, t, s, au };
}
const run = (p: Project, fn: (d: Project) => void) => {
  const d = structuredClone(p);
  fn(d);
  followMain(p, d);
  return d;
};

describe('linked clips', () => {
  it('knows which main clip each clip sits on', () => {
    const { p, a, b, c, t, s, au } = setup();
    expect([b.start, c.start]).toEqual([3, 7]);
    const l = linkedTo(p);
    expect(l.get(t.id)).toBe(b.id);
    expect(l.get(s.id)).toBe(c.id);
    expect(l.get(au.id)).toBe(a.id);
  });

  it('moves clips with their main clip when the main track is reordered or trimmed', () => {
    const { p, b, t, s, au } = setup();
    // b to the front: b 0-4, a 4-7, c 7-10
    const d = run(p, (d) => moveClip(d, b.id, -2, mainTrack(d).id));
    expect(clipById(d, b.id)!.start).toBe(0);
    expect(clipById(d, t.id)!.start).toBeCloseTo(1, 6); // kept 1 s into b
    expect(clipById(d, au.id)!.start).toBeCloseTo(4.5, 6); // a moved to 4
    expect(clipById(d, s.id)!.start).toBeCloseTo(8, 6); // c didn't move
    // trimming a shorter by 1 s pulls the later ones (and what sits on them) 1 s left
    const e = run(p, (d) => trimClip(d, p.clips.find((x) => x.mediaId === 'm1' && x.kind === 'video')!.id, 'end', 2, dur));
    expect(clipById(e, t.id)!.start).toBeCloseTo(3, 6);
    expect(clipById(e, s.id)!.start).toBeCloseTo(7, 6);
    expect(clipById(e, au.id)!.start).toBeCloseTo(0.5, 6);
  });

  it('a deleted main clip leaves its clips with the flow of the video', () => {
    const { p, a, t, s, au } = setup();
    const d = run(p, (d) => deleteClips(d, [a.id]));
    expect(clipById(d, t.id)!.start).toBeCloseTo(1, 6);
    expect(clipById(d, s.id)!.start).toBeCloseTo(5, 6);
    expect(clipById(d, au.id)!.start).toBeCloseTo(0, 6); // 0.5 - 3, kept at 0
  });

  it('leaves clips alone when linking is off, when the edit moved them itself and on locked tracks', () => {
    const off = setup(false);
    const d = run(off.p, (d) => deleteClips(d, [off.a.id]));
    expect(clipById(d, off.t.id)!.start).toBe(4);
    const { p, a, b, t, s } = setup();
    const e = run(p, (d) => {
      deleteClips(d, [a.id]);
      clipById(d, t.id)!.start = 9;
    });
    expect(clipById(e, t.id)!.start).toBe(9);
    p.tracks.find((x) => x.id === clipById(p, s.id)!.trackId)!.locked = true;
    const f = run(p, (d) => deleteClips(d, [a.id]));
    expect(clipById(f, s.id)!.start).toBe(8);
    expect(clipById(f, b.id)!.start).toBe(0);
  });

  it('moves a clip to a free track rather than overlap', () => {
    const { p, b, t } = setup();
    // a second text on the same track, sitting on the first main clip at 1-3
    const t2 = addClip(p, createClip('text', { duration: 2.5 }), { at: 1, trackId: clipById(p, t.id)!.trackId });
    expect(clipById(p, t2.id)!.trackId).toBe(clipById(p, t.id)!.trackId);
    // b to the front: t lands at 1-3 and t2 (with a, now at 4) at 5-7.5: no overlap
    const d = run(p, (d) => moveClip(d, b.id, -2, mainTrack(d).id));
    for (const c of d.clips) if (c.trackId !== mainTrack(d).id) expect(fits(d, c.trackId, c.start, clipEnd(c), [c.id])).toBe(true);
    // delete b: t would sit at 0-2 over nothing else; t2 moves from 1 to 1 (a didn't move)… then delete a: both pile up at 0
    const e = run(p, (d) => deleteClips(d, [b.id, p.clips.find((x) => x.mediaId === 'm1' && x.kind === 'video')!.id]));
    const tt = [clipById(e, t.id)!, clipById(e, t2.id)!];
    expect(tt[0]!.trackId).not.toBe(tt[1]!.trackId);
  });
});
