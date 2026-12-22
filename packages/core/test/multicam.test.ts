import { describe, expect, it } from 'vitest';
import {
  addClip,
  breakMulticam,
  clipEnd,
  clipsOnTrack,
  createClip,
  createProject,
  groupTimeAt,
  initialParts,
  mainTrack,
  makeMulticam,
  matchOnsets,
  multicamBlocker,
  multicamClipAt,
  multicamClips,
  multicamSoundOf,
  projectMediaIds,
  setMulticamSound,
  soundOnsets,
  switchAngle,
  syncRecordings,
  angleTimesAt,
  type Project,
} from '../src';

/** A made-up sound: noise bursts and tones at irregular times, `seconds` long at `sr`. */
function scene(seconds: number, sr: number, seed = 7): Float32Array {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  const out = new Float32Array(Math.round(seconds * sr));
  let t = 0;
  while (t < seconds) {
    const len = 0.05 + rnd() * 0.3;
    const amp = 0.1 + rnd() * 0.8;
    const tone = rnd() < 0.5 ? 200 + rnd() * 800 : 0;
    const a = Math.round(t * sr);
    const b = Math.min(out.length, Math.round((t + len) * sr));
    for (let i = a; i < b; i++) out[i] = amp * (tone ? Math.sin((2 * Math.PI * tone * i) / sr) : rnd() * 2 - 1);
    t += len + 0.05 + rnd() * 0.6;
  }
  return out;
}

/** Part of a sound from `from` seconds, `len` long, at a level, with a little noise of its own. */
function take(src: Float32Array, sr: number, from: number, len: number, level: number, seed: number): Float32Array {
  let s = seed;
  const rnd = () => ((s = (s * 22695477 + 1) >>> 0) / 4294967296);
  const a = Math.round(from * sr);
  const out = new Float32Array(Math.round(len * sr));
  for (let i = 0; i < out.length; i++) out[i] = (src[a + i] ?? 0) * level + (rnd() - 0.5) * 0.01;
  return out;
}

describe('lining up by sound', () => {
  const sr = 8000;
  const all = scene(40, sr);
  it('finds how far apart two recordings start', () => {
    const a = soundOnsets(take(all, sr, 0, 30, 1, 1), sr);
    const b = soundOnsets(take(all, sr, 3.37, 25, 0.3, 2), sr);
    const m = matchOnsets(a, b)!;
    expect(m.lag).toBeCloseTo(3.37, 1);
    expect(Math.abs(m.lag - 3.37)).toBeLessThan(0.012);
    expect(m.score).toBeGreaterThan(0.5);
    // The other way round the lag is negative.
    const back = matchOnsets(b, a)!;
    expect(Math.abs(back.lag + 3.37)).toBeLessThan(0.012);
  });
  it('lines up three cameras, one that started first, and one with no sound by its start', () => {
    const on = [take(all, sr, 2, 20, 1, 1), take(all, sr, 0, 18, 0.5, 2), take(all, sr, 6.5, 15, 2, 3)].map((x) => soundOnsets(x, sr));
    const r = syncRecordings([...on, null]);
    expect(r.how).toEqual(['reference', 'sound', 'sound', 'start']);
    expect(Math.abs(r.offsets[1]! - 0)).toBeLessThan(0.012);
    expect(Math.abs(r.offsets[0]! - 2)).toBeLessThan(0.012);
    expect(Math.abs(r.offsets[2]! - 6.5)).toBeLessThan(0.012);
    expect(Math.abs(r.offsets[3]! - 2)).toBeLessThan(0.012);
  });
  it("doesn't line up sounds that don't match", () => {
    const a = soundOnsets(take(all, sr, 0, 20, 1, 1), sr);
    const other = soundOnsets(take(scene(30, sr, 99), sr, 0, 20, 1, 5), sr);
    const r = syncRecordings([a, other]);
    expect(r.how[1]).toBe('start');
    expect(r.offsets).toEqual([0, 0]);
  });
  it('lines all up at their starts when asked', () => {
    const a = soundOnsets(take(all, sr, 0, 20, 1, 1), sr);
    const b = soundOnsets(take(all, sr, 4, 10, 1, 2), sr);
    expect(syncRecordings([a, b], false).offsets).toEqual([0, 0]);
  });
});

/** Main track: intro 0-3, then the three camera clips; camera 1 (m1) starts 2 s into the group. */
function setup(): { p: Project; ids: string[]; intro: string } {
  const p = createProject();
  const intro = addClip(p, createClip('video', { mediaId: 'intro', duration: 3 }), { at: 0 }).id;
  const ids = ['m1', 'm2', 'm3'].map((m, i) => addClip(p, createClip('video', { mediaId: m, duration: 5 }), { at: 10 + i * 10 }).id);
  return { p, ids, intro };
}
const cams = [
  { mediaId: 'm1', duration: 20 },
  { mediaId: 'm2', duration: 18 },
  { mediaId: 'm3', duration: 8 },
];

describe('the multi-camera clip', () => {
  it('needs two or more video clips from different files', () => {
    const { p, ids } = setup();
    expect(multicamBlocker(p, [ids[0]!])).toMatch(/two or more/);
    const t = addClip(p, createClip('text', { duration: 2 }), { at: 0, toMain: false });
    expect(multicamBlocker(p, [ids[0]!, t.id])).toMatch(/Only video/);
    expect(multicamBlocker(p, ids)).toBeNull();
  });
  it('starts with camera 1 wherever it has picture and the others before and after', () => {
    const angles = [
      { mediaId: 'a', name: 'Camera 1', offset: 2, duration: 20 },
      { mediaId: 'b', name: 'Camera 2', offset: 0, duration: 18 },
      { mediaId: 'c', name: 'Camera 3', offset: 6.5, duration: 18 },
    ];
    expect(initialParts(angles)).toEqual([
      { angle: 1, from: 0, to: 2 },
      { angle: 0, from: 2, to: 22 },
      { angle: 2, from: 22, to: 24.5 },
    ]);
  });
  it('replaces the clips, on the main track after what came before', () => {
    const { p, ids, intro } = setup();
    const made = makeMulticam(p, ids, cams, [2, 0, 6.5])!;
    expect(made.map((c) => c.multicam!.angle)).toEqual([1, 0]);
    const main = clipsOnTrack(p, mainTrack(p).id);
    expect(main.map((c) => c.mediaId)).toEqual(['intro', 'm2', 'm1']);
    expect(main[0]!.id).toBe(intro);
    expect(main[1]!.start).toBeCloseTo(3);
    expect(main[1]!.duration).toBeCloseTo(2);
    expect(main[2]!.duration).toBeCloseTo(20);
    expect(main[2]!.inPoint).toBeCloseTo(0);
    expect(main[1]!.multicam!.name).toBe('Multi-camera 1');
    expect(main[1]!.name).toBe('Camera 2');
    // Group time follows the timeline across the parts.
    expect(groupTimeAt(main[1]!, 4)).toBeCloseTo(1);
    expect(groupTimeAt(main[2]!, 6)).toBeCloseTo(3);
    expect(projectMediaIds(p).sort()).toEqual(['intro', 'm1', 'm2', 'm3']);
  });
  it('cuts to another camera at the playhead, in step', () => {
    const { p, ids } = setup();
    makeMulticam(p, ids, cams, [2, 0, 6.5]);
    const c1 = multicamClips(p, multicamClips(p, p.clips.find((c) => c.multicam)!.multicam!.group)[0]!.multicam!.group)[1]!;
    const g = c1.multicam!.group;
    // At timeline 10 (group 7) camera 3 is 0.5 s into its file.
    const r = switchAngle(p, c1.id, 2, 10);
    expect(r.why).toBeUndefined();
    const parts = multicamClips(p, g);
    expect(parts.map((c) => c.multicam!.angle)).toEqual([1, 0, 2, 0]);
    expect(parts[2]!.start).toBeCloseTo(10);
    expect(parts[2]!.inPoint).toBeCloseTo(0.5);
    expect(parts[2]!.mediaId).toBe('m3');
    // Camera 3 runs out at group 14.5, so camera 1 carries on after it.
    expect(clipEnd(parts[2]!)).toBeCloseTo(17.5);
    expect(parts[3]!.mediaId).toBe('m1');
    expect(groupTimeAt(parts[3]!, 17.5)).toBeCloseTo(14.5);
    expect(multicamClipAt(p, g, 12)!.id).toBe(parts[2]!.id);
    expect(angleTimesAt(parts[2]!, 12)).toEqual([7, 9, 2.5]);
  });
  it("won't cut to a camera with no picture there, and does nothing for the camera already showing", () => {
    const { p, ids } = setup();
    makeMulticam(p, ids, cams, [2, 0, 6.5]);
    const g = p.clips.find((c) => c.multicam)!.multicam!.group;
    const first = multicamClips(p, g)[0]!;
    expect(switchAngle(p, first.id, 2).why).toMatch(/Camera 3 has no picture/);
    const n = p.clips.length;
    expect(switchAngle(p, first.id, 1, 4).clip!.id).toBe(first.id);
    expect(p.clips.length).toBe(n);
  });
  it('switches a whole part', () => {
    const { p, ids } = setup();
    makeMulticam(p, ids, cams, [2, 0, 6.5]);
    const g = p.clips.find((c) => c.multicam)!.multicam!.group;
    const big = multicamClips(p, g)[1]!;
    switchAngle(p, big.id, 1);
    const parts = multicamClips(p, g);
    // Camera 2 covers group 2 to 18 of camera 1's 2 to 22.
    expect(parts.map((c) => c.multicam!.angle)).toEqual([1, 1, 0]);
    expect(parts[1]!.inPoint).toBeCloseTo(2);
    expect(parts[1]!.duration).toBeCloseTo(16);
  });
  it('plays one camera\'s sound for all of it, or each camera\'s own', () => {
    const { p, ids } = setup();
    makeMulticam(p, ids, cams, [2, 0, 6.5]);
    const g = p.clips.find((c) => c.multicam)!.multicam!.group;
    const [cam2, cam1] = multicamClips(p, g);
    expect(multicamSoundOf(cam1!)).toBeNull();
    expect(multicamSoundOf(cam2!)).toEqual({ mediaId: 'm1', shift: -2 });
    setMulticamSound(p, g, -1);
    expect(multicamSoundOf(cam2!)).toBeNull();
    setMulticamSound(p, g, 1);
    expect(multicamSoundOf(cam1!)).toEqual({ mediaId: 'm2', shift: 2 });
  });
  it('turns back into ordinary clips', () => {
    const { p, ids } = setup();
    makeMulticam(p, ids, cams, [2, 0, 6.5]);
    const g = p.clips.find((c) => c.multicam)!.multicam!.group;
    switchAngle(p, multicamClips(p, g)[1]!.id, 1, 10);
    expect(breakMulticam(p, g)).toBe(4);
    expect(p.clips.some((c) => c.multicam)).toBe(false);
    // Camera 1's sound carries on under the part showing camera 2, which is muted.
    const sound = p.clips.filter((c) => c.kind === 'audio');
    expect(sound.length).toBe(1);
    expect(sound[0]!.mediaId).toBe('m1');
    expect(sound[0]!.start).toBeCloseTo(10);
    expect(sound[0]!.duration).toBeCloseTo(11);
    expect(sound[0]!.inPoint).toBeCloseTo(5);
    expect(p.clips.filter((c) => c.mediaId === 'm2').every((c) => c.muted)).toBe(true);
    expect(p.clips.filter((c) => c.mediaId === 'm1' && c.kind === 'video').every((c) => !c.muted)).toBe(true);
  });
});
