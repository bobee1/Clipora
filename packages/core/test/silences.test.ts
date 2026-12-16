import { describe, expect, it } from 'vitest';
import { addClip, clipPauses, createClip, createProject, findPauses, mainTrack, removeRanges, clipsOnTrack, type Activity } from '../src';

const HOP = 0.02;
/** Activity that is on in the given source seconds. */
function act(len: number, on: [number, number][]): Activity {
  const a = new Uint8Array(Math.round(len / HOP));
  for (const [s, e] of on) a.fill(1, Math.round(s / HOP), Math.round(e / HOP));
  return { hop: HOP, on: a };
}
const near = (x: number[][], y: number[][]) => {
  expect(x.length).toBe(y.length);
  x.forEach((r, i) => r.forEach((v, j) => expect(v).toBeCloseTo(y[i]![j]!, 3)));
};

describe('remove silences', () => {
  // Speech at 1-3, 3.3-5, 6.5-8; the clip's media is 10 s.
  const a = act(10, [[1, 3], [3.3, 5], [6.5, 8]]);

  it('finds pauses at least as long as asked, keeping a little around speech', () => {
    near(findPauses(a, 0, 10, { minPause: 0.5, keep: 0.1 }), [[0, 0.9], [5.1, 6.4], [8.1, 10]]);
    // A 0.3 s gap counts when the shortest pause is 0.2 s.
    near(findPauses(a, 0, 10, { minPause: 0.2, keep: 0 }), [[0, 1], [3, 3.3], [5, 6.5], [8, 10]]);
    // Only inside the range asked for.
    near(findPauses(a, 2, 7, { minPause: 0.5, keep: 0.1 }), [[5.1, 6.4]]);
    // Nothing found in a sound that never stops.
    expect(findPauses(act(5, [[0, 5]]), 0, 5, { minPause: 0.3, keep: 0.1 })).toEqual([]);
  });

  it('maps pauses to the timeline through trims and speed', () => {
    const c = createClip('video', { mediaId: 'm', duration: 8 });
    c.inPoint = 1;
    c.start = 2;
    c.speed = 1;
    near(clipPauses(c, a, { minPause: 0.5, keep: 0.1 }), [[6.1, 7.4], [9.1, 10]]);
    c.speed = 2;
    c.duration = 4.5; // source 1 to 10
    near(clipPauses(c, a, { minPause: 0.5, keep: 0.1 }), [[4.05, 4.7], [5.55, 6.5]]);
  });

  it('cuts the pauses out and closes the gaps on the main track', () => {
    const p = createProject();
    const c = createClip('video', { mediaId: 'm', duration: 10 });
    addClip(p, c, { at: 0 });
    const after = createClip('image', { duration: 2 });
    addClip(p, after, { at: 10 });
    const pauses = clipPauses(c, a, { minPause: 0.5, keep: 0.1 });
    const r = removeRanges(p, c.id, pauses);
    expect(r.kept).toHaveLength(2);
    expect(r.cuts).toBe(3);
    expect(r.removed).toBeCloseTo(0.9 + 1.3 + 1.9, 3);
    const main = clipsOnTrack(p, mainTrack(p).id);
    expect(main.map((x) => x.id)).toEqual([...r.kept, after.id]);
    expect(main[0]!.start).toBeCloseTo(0);
    expect(main[0]!.inPoint).toBeCloseTo(0.9);
    expect(main[0]!.duration).toBeCloseTo(4.2);
    expect(main[1]!.start).toBeCloseTo(4.2);
    expect(main[1]!.inPoint).toBeCloseTo(6.4);
    expect(main[2]!.start).toBeCloseTo(4.2 + 1.7);
  });

  it('closes the gaps on an audio track too, and leaves a clip with no pauses alone', () => {
    const p = createProject();
    const c = createClip('audio', { mediaId: 'm', duration: 10 });
    addClip(p, c, { at: 1, toMain: false });
    const next = createClip('audio', { mediaId: 'n', duration: 3 });
    addClip(p, next, { at: 12, trackId: c.trackId, toMain: false });
    const r = removeRanges(p, c.id, clipPauses(c, a, { minPause: 0.5, keep: 0.1 }));
    expect(r.removed).toBeCloseTo(4.1, 3);
    expect(p.clips.find((x) => x.id === next.id)!.start).toBeCloseTo(12 - 4.1, 3);
    const solo = createClip('audio', { mediaId: 'o', duration: 2 });
    addClip(p, solo, { at: 30, toMain: false });
    expect(removeRanges(p, solo.id, [])).toEqual({ kept: [solo.id], removed: 0, cuts: 0 });
    expect(removeRanges(p, solo.id, [[29, 33]])).toEqual({ kept: [solo.id], removed: 0, cuts: 0 });
  });
});

describe('steady sound', () => {
  it('finds no pauses in music that never goes quiet', async () => {
    const { soundActivity } = await import('../src/ducking');
    const { findPauses } = await import('../src/silences');
    const sr = 8000;
    const x = new Float32Array(sr * 5);
    for (let i = 0; i < x.length; i++) {
      const t = i / sr;
      x[i] = 0.3 * Math.sin(2 * Math.PI * 220 * t) * (0.6 + 0.4 * Math.exp(-(t % 2) * 0.6));
    }
    const a = soundActivity(x, sr);
    expect(findPauses(a, 0, 5, { minPause: 0.6, keep: 0.15 })).toEqual([]);
  });
  it('still finds the gap in music that stops', async () => {
    const { soundActivity } = await import('../src/ducking');
    const { findPauses } = await import('../src/silences');
    const sr = 8000;
    const x = new Float32Array(sr * 5);
    for (let i = 0; i < x.length; i++) {
      const t = i / sr;
      x[i] = t > 2 && t < 3 ? 0.0005 * Math.sin(i) : 0.3 * Math.sin(2 * Math.PI * 220 * t);
    }
    const p = findPauses(soundActivity(x, sr), 0, 5, { minPause: 0.6, keep: 0.15 });
    expect(p.length).toBe(1);
    expect(p[0]![0]).toBeCloseTo(2.15, 1);
    expect(p[0]![1]).toBeCloseTo(2.85, 1);
  });
});
