import { describe, expect, it } from 'vitest';
import {
  addClip,
  clearVelocity,
  createClip,
  createProject,
  curveSpeedAt,
  hasVelocity,
  setSpeed,
  setSpeedCurve,
  presetCurve,
  setVelocity,
  sourceTime,
  speedAt,
  splitClip,
  tempoBeats,
  velocityMarks,
  velocityPoints,
  velocitySpeeds,
  type Clip,
  type Project,
} from '../src';

function setup(dur = 8): { p: Project; c: () => Clip } {
  const p = createProject('t');
  const c = createClip('video', { name: 'v', mediaId: 'm', duration: dur });
  addClip(p, c, { at: 0 });
  return { p, c: () => p.clips.find((x) => x.id === c.id)! };
}
const beats = tempoBeats(120, 0.5, 20);

describe('velocity edit', () => {
  it('maps strength to fast and slow speeds', () => {
    expect(velocitySpeeds(0)).toEqual({ fast: 1, slow: 1 });
    expect(velocitySpeeds(100).fast).toBeCloseTo(6);
    expect(velocitySpeeds(100).slow).toBeCloseTo(1 / 6);
    expect(velocitySpeeds(50).fast).toBeCloseTo(3.5);
  });
  it('makes beats at a tempo', () => {
    expect(tempoBeats(120, 1, 3)).toEqual([1, 1.5, 2, 2.5, 3]);
    expect(tempoBeats(0, 0, 1)).toEqual([0, 0.5, 1]);
  });
  it('places beats along a clip, every Nth, skipping ones too close', () => {
    expect(velocityMarks(0, 4, [0, 1, 2, 3, 4], 1)).toEqual([0.25, 0.5, 0.75]);
    expect(velocityMarks(2, 4, [1, 3, 4, 5, 9], 1)).toEqual([0.25, 0.5, 0.75]);
    expect(velocityMarks(0, 8, [1, 2, 3, 4, 5, 6, 7], 2)).toEqual([1 / 8, 3 / 8, 5 / 8, 7 / 8]);
    expect(velocityMarks(0, 4, [1, 1.1, 2], 1)).toEqual([0.25, 0.5]);
    expect(velocityMarks(0, 0, [1], 1)).toEqual([]);
  });
  it('slows on each beat and rushes between them', () => {
    const marks = velocityMarks(0, 8, beats, 1);
    const pts = velocityPoints(marks, 8, { style: 'hit', strength: 100, every: 1 });
    const curve = { id: 'velocity' as const, points: pts };
    for (const m of marks) expect(curveSpeedAt(curve, m)).toBeLessThan(0.3);
    for (let i = 0; i + 1 < marks.length; i++) {
      // Between beats it rushes.
      let top = 0;
      for (let x = marks[i]!; x < marks[i + 1]!; x += 0.001) top = Math.max(top, curveSpeedAt(curve, x));
      expect(top).toBeGreaterThan(5);
    }
    for (let i = 1; i < pts.length; i++) expect(pts[i]!.x).toBeGreaterThan(pts[i - 1]!.x);
    expect(pts[0]!.x).toBe(0);
    expect(pts[pts.length - 1]!.x).toBe(1);
  });
  it('bursts on each beat', () => {
    const marks = velocityMarks(0, 8, beats, 1);
    const curve = { id: 'velocity' as const, points: velocityPoints(marks, 8, { style: 'burst', strength: 100, every: 1 }) };
    for (const m of marks) expect(curveSpeedAt(curve, m)).toBeGreaterThan(5);
    expect(curveSpeedAt(curve, (marks[0]! + marks[1]!) / 2)).toBeLessThan(0.25);
  });
  it('builds up into each beat', () => {
    const marks = velocityMarks(0, 8, beats, 1);
    const curve = { id: 'velocity' as const, points: velocityPoints(marks, 8, { style: 'build', strength: 100, every: 1 }) };
    for (let i = 0; i + 1 < marks.length; i++) {
      const a = marks[i]!;
      const b = marks[i + 1]!;
      const early = curveSpeedAt(curve, a + (b - a) * 0.2);
      const late = curveSpeedAt(curve, a + (b - a) * 0.8);
      expect(late).toBeGreaterThan(early * 2);
    }
  });
  it('keeps the clip in place and fits its source', () => {
    const { p, c } = setup(8);
    const start = c().start;
    expect(setVelocity(p, c().id, beats, { style: 'hit', strength: 80, every: 1, source: null, bpm: 120 }, 100)).toBe(true);
    expect(c().duration).toBe(8);
    expect(c().start).toBe(start);
    expect(c().speedCurve?.id).toBe('velocity');
    expect(c().velocity).toMatchObject({ style: 'hit', strength: 80, every: 1, source: null, bpm: 120 });
    expect(hasVelocity(c())).toBe(true);
    // On the beat at 1.0 s it is slow; between beats fast.
    expect(speedAt(c(), 1.0)).toBeLessThan(0.5);
    expect(speedAt(c(), 1.32)).toBeGreaterThan(2);
    // The source it shows grows with the fast parts.
    const shown = sourceTime(c(), 8) - c().inPoint;
    expect(shown).toBeGreaterThan(8);
    // With only 9 s of source left the speeds come down to fit.
    const { p: p2, c: c2 } = setup(8);
    setVelocity(p2, c2().id, beats, { style: 'hit', strength: 100, every: 1, source: null }, 9);
    expect(sourceTime(c2(), 8) - c2().inPoint).toBeLessThanOrEqual(9 + 1e-3);
    expect(c2().duration).toBe(8);
  });
  it('needs a video and beats inside it', () => {
    const { p, c } = setup(8);
    expect(setVelocity(p, c().id, [20, 30], { style: 'hit', strength: 60, every: 1, source: null }, 100)).toBe(false);
    const p2 = createProject('t');
    const img = createClip('image', { name: 'i', mediaId: 'm', duration: 5 });
    addClip(p2, img, { at: 0 });
    expect(setVelocity(p2, img.id, beats, { style: 'hit', strength: 60, every: 1, source: null }, 100)).toBe(false);
  });
  it('comes off with the length kept, and goes when another speed is set', () => {
    const { p, c } = setup(8);
    setVelocity(p, c().id, beats, { style: 'burst', strength: 60, every: 2, source: 'music', bpm: 99 }, 100);
    expect(c().velocity?.bpm).toBeUndefined();
    expect(clearVelocity(p, c().id, 100)).toBe(true);
    expect(c().speedCurve).toBeUndefined();
    expect(c().speed).toBe(1);
    expect(c().duration).toBe(8);
    expect(clearVelocity(p, c().id, 100)).toBe(false);
    setVelocity(p, c().id, beats, { style: 'hit', strength: 60, every: 1, source: null }, 100);
    setSpeed(p, c().id, 2, () => 100);
    expect(c().velocity).toBeUndefined();
    setVelocity(p, c().id, beats, { style: 'hit', strength: 60, every: 1, source: null }, 100);
    setSpeedCurve(p, c().id, presetCurve('hero'));
    expect(c().velocity).toBeUndefined();
    // Only 5 s of source left: taking it off shortens the clip to what there is.
    setVelocity(p, c().id, beats, { style: 'hit', strength: 60, every: 1, source: null }, 100);
    clearVelocity(p, c().id, 5);
    expect(c().duration).toBe(5);
  });
  it('splits with the clip', () => {
    const { p, c } = setup(8);
    setVelocity(p, c().id, beats, { style: 'hit', strength: 60, every: 1, source: null }, 100);
    const before = sourceTime(c(), 6);
    splitClip(p, c().id, 4);
    const right = p.clips.find((x) => x.id !== c().id)!;
    expect(sourceTime(right, 6)).toBeCloseTo(before, 2);
    expect(right.speedCurve?.id).toBe('velocity');
  });
});
