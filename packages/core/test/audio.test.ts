import { describe, expect, it } from 'vitest';
import {
  addBeat,
  addClip,
  allBeats,
  beatTimes,
  clearBeats,
  createClip,
  createProject,
  detectBeats,
  extractAudio,
  normalizeGain,
  presetCurve,
  removeBeat,
  setAutoBeats,
  setSpeed,
  setSpeedCurve,
  setVoice,
  snapPoints,
  sourceTime,
  splitClip,
  timelineTimeOf,
  voicePitch,
} from '../src';

const md = () => 20;

function withVideo() {
  const p = createProject();
  const v = addClip(p, createClip('video', { mediaId: 'm1', duration: 8, inPoint: 1 }), { at: 0 });
  v.volume = { value: 0.7 };
  v.fadeIn = 0.5;
  return { p, v };
}

describe('audio tools', () => {
  it('separates a video clip’s sound onto an audio track under the main track, lined up, and mutes the video', () => {
    const { p, v } = withVideo();
    setSpeed(p, v.id, 2, md);
    const a = extractAudio(p, v.id)!;
    expect(a.kind).toBe('audio');
    expect(a.mediaId).toBe('m1');
    expect([a.start, a.duration, a.inPoint, a.speed, a.volume.value, a.fadeIn]).toEqual([v.start, v.duration, v.inPoint, 2, 0.7, 0.5]);
    expect(p.clips.find((c) => c.id === v.id)!.muted).toBe(true);
    const mi = p.tracks.findIndex((t) => t.kind === 'main');
    expect(p.tracks[mi + 1]!.id).toBe(a.trackId);
    expect(p.tracks[mi + 1]!.kind).toBe('audio');
    expect(extractAudio(p, v.id)).toBeNull();
  });

  it('keeps beat marks in source time, so they follow speed changes and splits', () => {
    const { p, v } = withVideo();
    expect(addBeat(p, v.id, 2)).toBe(true);
    expect(addBeat(p, v.id, 2.02)).toBe(false);
    expect(addBeat(p, v.id, 5)).toBe(true);
    let c = p.clips.find((x) => x.id === v.id)!;
    expect(c.beats).toEqual([3, 6]);
    expect(beatTimes(c)).toEqual([2, 5]);
    setSpeed(p, v.id, 2, md);
    c = p.clips.find((x) => x.id === v.id)!;
    expect(beatTimes(c).map((t) => +t.toFixed(4))).toEqual([1, 2.5]);
    expect(snapPoints(p, [], 0)).toContain(1);
    const right = splitClip(p, v.id, 1.5)!;
    c = p.clips.find((x) => x.id === v.id)!;
    expect(beatTimes(c).map((t) => +t.toFixed(4))).toEqual([1]);
    expect(beatTimes(right).map((t) => +t.toFixed(4))).toEqual([2.5]);
    expect(allBeats(p).map((t) => +t.toFixed(4))).toEqual([1, 2.5]);
    expect(removeBeat(p, right.id, 2.45)).toBe(true);
    expect(beatTimes(p.clips.find((x) => x.id === right.id)!)).toEqual([]);
    expect(clearBeats(p, v.id)).toBe(true);
    expect(p.clips.find((x) => x.id === v.id)!.beats).toBeUndefined();
  });

  it('maps source time back to timeline time on a speed curve', () => {
    const { p, v } = withVideo();
    setSpeedCurve(p, v.id, presetCurve('montage'));
    const c = p.clips.find((x) => x.id === v.id)!;
    for (const t of [0.3, 1.7, 3.2, c.duration - 0.1]) {
      expect(timelineTimeOf(c, sourceTime(c, t))!).toBeCloseTo(t, 3);
    }
    expect(timelineTimeOf(c, 0.2)).toBeNull();
  });

  it('finds beats in a steady pulse, more of them at level 2', () => {
    const sr = 22050;
    const s = new Float32Array(sr * 4);
    // Strong kicks every 0.5 s, softer ones in between.
    for (let k = 0; k < 8; k++) {
      for (const [at, amp] of [[k * 0.5 + 0.1, 0.9], [k * 0.5 + 0.35, 0.35]] as const) {
        const o = Math.round(at * sr);
        for (let i = 0; i < sr * 0.08 && o + i < s.length; i++) s[o + i] = s[o + i]! + amp * Math.sin((2 * Math.PI * 70 * i) / sr) * Math.exp(-i / (sr * 0.02));
      }
    }
    const b1 = detectBeats(s, sr, 1);
    const b2 = detectBeats(s, sr, 2);
    expect(b1.length).toBeGreaterThanOrEqual(7);
    expect(b1.length).toBeLessThanOrEqual(9);
    for (const t of b1) {
      const d = (((t - 0.1) % 0.5) + 0.5) % 0.5;
      expect(Math.min(d, 0.5 - d)).toBeLessThan(0.04);
    }
    expect(b2.length).toBeGreaterThan(b1.length + 4);
    expect(detectBeats(new Float32Array(sr), sr, 1)).toEqual([]);
  });

  it('stores voice effects and their pitch, auto beats and loudness gain', () => {
    const { p, v } = withVideo();
    expect(setVoice(p, v.id, 'chipmunk')).toBe(true);
    const c = p.clips.find((x) => x.id === v.id)!;
    expect(c.voice).toEqual({ id: 'chipmunk', amount: 0.8 });
    expect(voicePitch(c)).toBeCloseTo(1.6 ** 0.8);
    setVoice(p, v.id, 'echo');
    expect(voicePitch(c)).toBe(1);
    expect(c.voice!.amount).toBe(0.8);
    setVoice(p, v.id, null);
    expect(c.voice).toBeUndefined();
    setAutoBeats(p, v.id, 2, [1.23456, 2]);
    expect(c.beats).toEqual([1.2346, 2]);
    expect(c.autoBeats).toBe(2);
    addBeat(p, v.id, 4);
    expect(c.autoBeats).toBeUndefined();
    expect(normalizeGain(0.0158)).toBeCloseTo(10 > 8 ? 8 : 10);
    expect(normalizeGain(0.316)).toBeCloseTo(0.5);
    expect(normalizeGain(0)).toBe(1);
  });
});
