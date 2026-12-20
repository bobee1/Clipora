import { describe, expect, it } from 'vitest';
import { addClip, applyFit, createClip, createProject, gridFromBeats, planFit, setKey, videoLengthFrom } from '../src';

const BAR = 2; // 120 bpm, 4 beats a bar

describe('fitting a song to a length', () => {
  it('finds the beat grid from detected beats', () => {
    const beats = Array.from({ length: 40 }, (_, i) => 0.25 + i * 0.5 + (i % 3 === 0 ? 0.01 : -0.005));
    const g = gridFromBeats(beats)!;
    expect(g.period).toBeCloseTo(0.5, 2);
    expect(g.phase).toBeCloseTo(0.25, 1);
    expect(gridFromBeats([1, 2])).toBeNull();
  });

  it('cuts whole bars out of the middle, at downbeats, keeping the start and the ending', () => {
    const plan = planFit(0, 64, 40, BAR, 0);
    expect(plan.bars).toBe(12);
    expect(plan.parts.length).toBe(2);
    const [a, b] = plan.parts;
    expect(a!.from).toBe(0);
    expect(b!.to).toBe(64);
    expect(a!.to % BAR).toBeCloseTo(0, 9);
    expect(b!.from - a!.to).toBeCloseTo(24, 9);
    expect(plan.length).toBeCloseTo(40, 9);
    expect(plan.endFade).toBe(0);
    // A target between whole bars: the extra beat or so fades out at the end.
    const p2 = planFit(0, 64, 41, BAR, 0);
    expect(p2.length).toBeCloseTo(41, 9);
    expect(p2.bars).toBe(11);
    expect(p2.endFade).toBeGreaterThan(0);
  });

  it('plays a run of bars twice to make it longer, and picks the best join', () => {
    const plan = planFit(0, 30, 40, BAR, 0.5, (a, b) => Math.abs(a - 16) + Math.abs(b - 6));
    expect(plan.bars).toBe(-5);
    expect(plan.parts[0]!.to).toBeCloseTo(16.5, 9);
    expect(plan.parts[1]!.from).toBeCloseTo(6.5, 9);
    expect(plan.length).toBeCloseTo(40, 9);
    // Too short a song to move bars in: it stays as it is.
    expect(planFit(0, 5, 20, BAR, 0).parts).toEqual([{ from: 0, to: 5 }]);
  });

  it('lays the parts out side by side on the track with fades at the joins', () => {
    const p = createProject('m', '16:9');
    addClip(p, createClip('video', { duration: 40, mediaId: 'v' }), { at: 0 });
    const song = addClip(p, createClip('audio', { duration: 64, mediaId: 's' }), { at: 0 });
    song.fadeIn = 1;
    song.volume = setKey(setKey(song.volume, 10, 1), 30, 0.5);
    expect(videoLengthFrom(p, 0)).toBe(40);
    const plan = planFit(0, 64, 40, BAR, 0);
    const ids = applyFit(p, song.id, plan)!;
    expect(ids.length).toBe(2);
    const [x, y] = ids.map((id) => p.clips.find((c) => c.id === id)!);
    expect([x!.start, x!.inPoint, x!.fadeIn, x!.fadeOut]).toEqual([0, 0, 1, 0.03]);
    expect(y!.start).toBeCloseTo(x!.duration, 9);
    expect(y!.inPoint).toBeCloseTo(plan.parts[1]!.from, 9);
    expect(y!.start + y!.duration).toBeCloseTo(40, 9);
    expect(y!.fadeIn).toBe(0.03);
    expect(x!.volume.keys!.every((k) => k.t <= x!.duration + 1e-6)).toBe(true);
    // A clip played at another speed is left alone.
    const q = createProject('m', '16:9');
    const s2 = addClip(q, createClip('audio', { duration: 64, mediaId: 's' }), { at: 0 });
    s2.speed = 1.5;
    expect(applyFit(q, s2.id, plan)).toBeNull();
  });
});

describe('beats that are not steady', () => {
  it('give no grid', () => {
    expect(gridFromBeats([0.1, 0.9, 1.3, 2.9, 3.1, 4.7, 5.0, 7.3, 8.2, 9.9])).toBeNull();
  });
});
