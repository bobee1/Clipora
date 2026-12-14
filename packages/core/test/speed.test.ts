import { describe, expect, it } from 'vitest';
import {
  CURVES,
  addClip,
  createClip,
  createProject,
  curveAverage,
  curveIntegral,
  curveInverse,
  curveSpeedAt,
  presetCurve,
  setDurationBySpeed,
  setSpeed,
  setSpeedCurve,
  sliceCurve,
  sourceTime,
  speedAt,
  splitClip,
  trimClip,
  type Clip,
  type Project,
} from '../src';

const media = () => 60;
function setup(): { p: Project; c: Clip } {
  const p = createProject('t');
  const c = createClip('video', { name: 'v', mediaId: 'm', duration: 10 });
  addClip(p, c, { at: 0 });
  return { p, c: p.clips.find((x) => x.id === c.id)! };
}

describe('speed curves', () => {
  it('pass through their points without overshooting', () => {
    const c = presetCurve('hero');
    for (const p of c.points) expect(curveSpeedAt(c, p.x)).toBeCloseTo(p.y, 5);
    for (let x = 0; x <= 1; x += 0.01) {
      const s = curveSpeedAt(c, x);
      expect(s).toBeGreaterThanOrEqual(0.25 - 1e-9);
      expect(s).toBeLessThanOrEqual(1 + 1e-9);
    }
  });
  it('integrate to their average, and invert', () => {
    const flat = presetCurve('custom');
    expect(curveAverage(flat)).toBeCloseTo(1, 6);
    const c = presetCurve('montage');
    expect(curveIntegral(c, 1)).toBeCloseTo(curveAverage(c), 9);
    for (const x of [0.1, 0.37, 0.8]) expect(curveInverse(c, curveIntegral(c, x))).toBeCloseTo(x, 4);
    expect(curveIntegral(c, 1.5) - curveIntegral(c, 1)).toBeCloseTo(0.5 * curveSpeedAt(c, 1), 9);
  });
  it('every preset has points from 0 to 1 within 0.1x to 10x', () => {
    for (const d of CURVES) {
      expect(d.points[0]!.x).toBe(0);
      expect(d.points.at(-1)!.x).toBe(1);
      for (const q of d.points) expect(q.y >= 0.1 && q.y <= 10).toBe(true);
    }
  });
  it('a slice keeps the speeds at its ends', () => {
    const c = presetCurve('bullet');
    const s = sliceCurve(c, 0.4, 0.6);
    expect(curveSpeedAt(s, 0)).toBeCloseTo(curveSpeedAt(c, 0.4), 6);
    expect(curveSpeedAt(s, 1)).toBeCloseTo(curveSpeedAt(c, 0.6), 6);
  });
});

describe('speed on clips', () => {
  it('constant speed runs from 0.1x to 100x and keeps the same source', () => {
    const { p, c } = setup();
    setSpeed(p, c.id, 4, media);
    expect(c.duration).toBeCloseTo(2.5);
    expect(sourceTime(c, c.start + 2.5)).toBeCloseTo(10);
    setSpeed(p, c.id, 1000, media);
    expect(c.speed).toBe(100);
    setDurationBySpeed(p, c.id, 20, media);
    expect(c.speed).toBeCloseTo(0.5);
    expect(c.duration).toBeCloseTo(20);
  });
  it('a curve changes the length so the same part of the source still shows', () => {
    const { p, c } = setup();
    setSpeedCurve(p, c.id, presetCurve('hero'));
    expect(c.duration).toBeCloseTo(10 / curveAverage(presetCurve('hero')), 6);
    expect(c.duration).toBeGreaterThan(10);
    expect(sourceTime(c, c.start)).toBeCloseTo(0);
    expect(sourceTime(c, c.start + c.duration)).toBeCloseTo(10, 6);
    expect(speedAt(c, c.start + c.duration / 2)).toBeCloseTo(0.25, 2);
    setSpeedCurve(p, c.id, null);
    expect(c.speedCurve).toBeUndefined();
    expect(c.speed).toBe(1);
    expect(c.duration).toBeCloseTo(10, 6);
  });
  it('constant speed takes the curve off', () => {
    const { p, c } = setup();
    setSpeedCurve(p, c.id, presetCurve('montage'));
    setSpeed(p, c.id, 2, media);
    expect(c.speedCurve).toBeUndefined();
    expect(c.duration).toBeCloseTo(5, 6);
  });
  it('splitting a curved clip carries on from the same source frame', () => {
    const { p, c } = setup();
    setSpeedCurve(p, c.id, presetCurve('bullet'));
    const D = c.duration;
    const t = c.start + D * 0.3;
    const at = sourceTime(c, t);
    const end = sourceTime(c, c.start + D);
    const right = splitClip(p, c.id, t)!;
    const left = p.clips.find((x) => x.id === c.id)!;
    expect(right.inPoint).toBeCloseTo(at, 6);
    expect(sourceTime(left, t - 1e-6)).toBeCloseTo(at, 2);
    expect(sourceTime(right, right.start + right.duration)).toBeCloseTo(end, 1);
    expect(left.speedCurve && right.speedCurve).toBeTruthy();
  });
  it('trimming a curved clip keeps what is left where it was', () => {
    const { p, c } = setup();
    setSpeedCurve(p, c.id, presetCurve('flashin'));
    const D = c.duration;
    const mid = sourceTime(c, c.start + D * 0.6);
    trimClip(p, c.id, 'end', c.start + D * 0.8, media);
    expect(sourceTime(c, c.start + D * 0.6)).toBeCloseTo(mid, 2);
    const s0 = sourceTime(c, c.start + D * 0.2);
    trimClip(p, c.id, 'start', c.start + D * 0.2, media);
    expect(c.inPoint).toBeCloseTo(s0, 6);
  });
});
