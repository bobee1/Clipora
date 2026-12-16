import { describe, expect, it } from 'vitest';
import {
  CURVE_SHAPES,
  IDENTITY_CURVE,
  addClip,
  addCurvePoint,
  cleanCurve,
  createClip,
  createProject,
  curveAt,
  curveTable,
  curvesLut,
  gradeAt,
  hasCurves,
  isIdentityCurve,
  moveCurvePoint,
  removeCurvePoint,
  resetCurves,
  setCurve,
  splitClip,
  type CurvePoint,
} from '../src';

const video = () => createClip('video', { name: 'v', mediaId: 'm', duration: 4 });

describe('colour curves', () => {
  it('starts as a straight line that changes nothing', () => {
    expect(isIdentityCurve(IDENTITY_CURVE)).toBe(true);
    for (let x = 0; x <= 1; x += 0.1) expect(curveAt(IDENTITY_CURVE, x)).toBeCloseTo(x, 6);
    expect(curvesLut(video())).toBeNull();
  });

  it('passes through every point and never swings past them', () => {
    const s: CurvePoint[] = [[0, 0], [0.25, 0.15], [0.75, 0.85], [1, 1]];
    for (const [x, y] of s) expect(curveAt(s, x)).toBeCloseTo(y, 6);
    const t = curveTable(s, 256);
    for (let i = 1; i < t.length; i++) expect(t[i]!).toBeGreaterThanOrEqual(t[i - 1]! - 1e-9);
    // A flat stretch stays flat: no bump between two equal points.
    const flat: CurvePoint[] = [[0, 0], [0.3, 0.5], [0.7, 0.5], [1, 1]];
    for (let x = 0.3; x <= 0.7; x += 0.05) expect(curveAt(flat, x)).toBeCloseTo(0.5, 6);
  });

  it('holds the end values beyond the first and last points', () => {
    const c: CurvePoint[] = [[0.1, 0.2], [0.9, 0.8]];
    expect(curveAt(c, 0)).toBeCloseTo(0.2);
    expect(curveAt(c, 1)).toBeCloseTo(0.8);
  });

  it('cleans points: sorted, in range, not too close, at least two', () => {
    expect(cleanCurve([[1, 1], [0, 0], [0.5, 1.4]])).toEqual([[0, 0], [0.5, 1], [1, 1]]);
    expect(cleanCurve([[0, 0], [0.505, 0.6], [0.5, 0.4], [1, 1]])).toHaveLength(3);
    expect(cleanCurve([])).toEqual(IDENTITY_CURVE);
    expect(cleanCurve([[0.2, 0.4]])).toEqual([[0.2, 0.4], [1, 1]]);
  });

  it('adds, moves and removes points', () => {
    const a = addCurvePoint(IDENTITY_CURVE, 0.5)!;
    expect(a.points).toEqual([[0, 0], [0.5, 0.5], [1, 1]]);
    expect(a.index).toBe(1);
    expect(addCurvePoint(a.points, 0.51)).toBeNull();
    const m = moveCurvePoint(a.points, 1, 0.99, 0.7);
    expect(m[1]![0]).toBeCloseTo(0.98);
    expect(m[1]![1]).toBeCloseTo(0.7);
    const end = moveCurvePoint(a.points, 0, 0.3, 0.1);
    expect(end[0]).toEqual([0.3, 0.1]);
    expect(removeCurvePoint(m, 1)).toEqual([[0, 0], [1, 1]]);
    expect(removeCurvePoint([[0, 0], [1, 1]], 0)).toHaveLength(2);
  });

  it('stores only channels that change something', () => {
    const c = video();
    setCurve(c, 'red', [[0, 0], [0.5, 0.6], [1, 1]]);
    expect(hasCurves(c, 'red')).toBe(true);
    expect(hasCurves(c, 'master')).toBe(false);
    setCurve(c, 'red', [[0, 0], [0.5, 0.5], [1, 1]]);
    expect(c.curves).toBeUndefined();
    setCurve(c, 'master', CURVE_SHAPES[0]!.points);
    setCurve(c, 'blue', [[0, 0.1], [1, 1]]);
    resetCurves(c, 'master');
    expect(Object.keys(c.curves!)).toEqual(['blue']);
    resetCurves(c);
    expect(hasCurves(c)).toBe(false);
  });

  it('builds the lookup table with the luminance curve first, then each channel', () => {
    const c = video();
    setCurve(c, 'master', [[0, 0], [0.5, 0.75], [1, 1]]);
    setCurve(c, 'blue', [[0, 1], [1, 0]]);
    const lut = curvesLut(c)!;
    expect(lut).toHaveLength(1024);
    const mid = 128 * 4;
    const m = curveAt([[0, 0], [0.5, 0.75], [1, 1]], 128 / 255);
    expect(lut[mid]).toBe(Math.round(m * 255));
    expect(lut[mid + 1]).toBe(Math.round(m * 255));
    expect(lut[mid + 2]).toBe(Math.round((1 - m) * 255));
    expect(lut[0]).toBe(0);
    expect(lut[2]).toBe(255);
  });

  it('makes the grading pass run, and keeps curves on both pieces of a split', () => {
    const c = video();
    expect(gradeAt(c, 0)).toBeNull();
    setCurve(c, 'green', [[0, 0], [0.5, 0.3], [1, 1]]);
    expect(gradeAt(c, 0)?.curves).toHaveLength(1024);
    const p = createProject();
    addClip(p, c, { at: 0 });
    const right = splitClip(p, c.id, 2)!;
    expect(right.curves?.green).toEqual([[0, 0], [0.5, 0.3], [1, 1]]);
    right.curves!.green![1]![1] = 0.9;
    expect(p.clips.find((x) => x.id === c.id)!.curves!.green![1]![1]).toBe(0.3);
  });
});
