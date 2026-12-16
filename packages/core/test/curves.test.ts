import { describe, expect, it } from 'vitest';
import {
  CURVE_PRESETS,
  bezierAt,
  bezierOf,
  clampBezier,
  curveLabel,
  curvePoints,
  easeKey,
  presetOf,
  setAllEase,
  setKey,
  setKeyCurve,
  setKeyEase,
  splitAnimated,
  splitBezier,
  valueAt,
  type Animated,
  type Bezier,
} from '../src';

const move = (): Animated => {
  let a: Animated = setKey({ value: 0 }, 1, 0);
  a = setKey(a, 3, 100);
  return a;
};

describe('bezierAt', () => {
  it('is a straight line for a linear curve and hits both ends', () => {
    expect(bezierAt([0, 0, 1, 1], 0.3)).toBeCloseTo(0.3, 6);
    for (const p of CURVE_PRESETS) {
      expect(bezierAt(p.curve, 0)).toBeCloseTo(0, 6);
      expect(bezierAt(p.curve, 1)).toBeCloseTo(1, 6);
    }
  });

  it('matches the old cubic eases exactly', () => {
    for (const x of [0.1, 0.35, 0.5, 0.8]) {
      expect(bezierAt(bezierOf({ ease: 'easeIn' })!, x)).toBeCloseTo(x ** 3, 5);
      expect(bezierAt(bezierOf({ ease: 'easeOut' })!, x)).toBeCloseTo(1 - (1 - x) ** 3, 5);
    }
  });

  it('can overshoot and pull back', () => {
    const over = presetOf({ ease: 'custom', curve: [0.34, 1.56, 0.64, 1] })!;
    expect(over.label).toBe('Overshoot');
    expect(Math.max(...curvePoints({ ease: 'custom', curve: over.curve }).map((p) => p[1]))).toBeGreaterThan(1.05);
    const back: Bezier = [0.36, 0, 0.66, -0.56];
    expect(Math.min(...curvePoints({ ease: 'custom', curve: back }).map((p) => p[1]))).toBeLessThan(-0.05);
  });

  it('solves steep curves', () => {
    const snap: Bezier = [0.9, 0, 0.1, 1];
    expect(bezierAt(snap, 0.5)).toBeCloseTo(0.5, 4);
    expect(bezierAt(snap, 0.3)).toBeLessThan(0.1);
    expect(bezierAt(snap, 0.7)).toBeGreaterThan(0.9);
  });
});

describe('keyframe curves', () => {
  it('a custom curve changes how the value moves between keys, not where it ends', () => {
    const a = setKeyCurve(move(), 1, [0.16, 1, 0.3, 1]);
    expect(a.keys![0]!.ease).toBe('custom');
    expect(valueAt(a, 1)).toBe(0);
    expect(valueAt(a, 3)).toBe(100);
    expect(valueAt(a, 1.5)).toBeGreaterThan(60); // rushes out early
    expect(valueAt(move(), 1.5)).toBeCloseTo(25);
  });

  it('keeps handles in range', () => {
    expect(clampBezier([-0.5, 5, 1.4, -3])).toEqual([0, 2, 1, -1]);
    const a = setKeyCurve(move(), 1, [2, 0, -1, 1]);
    expect(a.keys![0]!.curve).toEqual([1, 0, 0, 1]);
  });

  it('naming a built-in ease drops the custom curve', () => {
    let a = setKeyCurve(move(), 1, [0.25, 0.1, 0.25, 1]);
    expect(curveLabel(a.keys![0]!)).toBe('Smooth');
    a = setKeyEase(a, 1, 'easeOut');
    expect(a.keys![0]).toEqual({ t: 1, v: 0, ease: 'easeOut' });
    expect(curveLabel(a.keys![0]!)).toBe('Ease out');
    a = setKeyCurve(a, 1, [0.2, 0.7, 0.4, 0.9]);
    expect(curveLabel(a.keys![0]!)).toBe('Custom');
  });

  it('can give every key one curve', () => {
    let a = move();
    a = setKey(a, 5, 20);
    a = setAllEase(a, 'custom', [0.9, 0, 0.1, 1]);
    expect(a.keys!.every((k) => k.ease === 'custom' && k.curve![0] === 0.9)).toBe(true);
    a = setAllEase(a, 'hold');
    expect(a.keys!.every((k) => k.ease === 'hold' && !k.curve)).toBe(true);
  });

  it('easeKey follows each ease', () => {
    expect(easeKey({ ease: 'hold' }, 0.9)).toBe(0);
    expect(easeKey({ ease: 'custom' }, 0.4)).toBeCloseTo(0.4);
  });
});

describe('splitting a curved move', () => {
  it('cuts a curve in two halves that trace the same path', () => {
    const b: Bezier = [0.68, -0.6, 0.32, 1.6];
    const s = 0.4;
    const { left, right, y } = splitBezier(b, s);
    expect(y).toBeCloseTo(bezierAt(b, s), 5);
    for (const x of [0.1, 0.5, 0.9]) {
      expect(y * bezierAt(left, x)).toBeCloseTo(bezierAt(b, x * s), 4);
      expect(y + (1 - y) * bezierAt(right, x)).toBeCloseTo(bezierAt(b, s + x * (1 - s)), 4);
    }
  });

  it('splitting a clip keeps a custom move exactly on its path', () => {
    for (const curve of [[0.34, 1.56, 0.64, 1], [0.9, 0, 0.1, 1], [0.7, 0, 0.84, 0]] as Bezier[]) {
      const a = setKeyCurve(move(), 1, curve);
      const [l, r] = splitAnimated(a, 1.7);
      for (const t of [1.2, 1.5, 1.69]) expect(valueAt(l, t)).toBeCloseTo(valueAt(a, t), 3);
      for (const t of [1.71, 2.2, 2.9]) expect(valueAt(r, t - 1.7)).toBeCloseTo(valueAt(a, t), 3);
    }
  });

  it('splitting the old ease in and ease out is exact too', () => {
    for (const e of ['easeIn', 'easeOut', 'linear'] as const) {
      const a = setKeyEase(move(), 1, e);
      const [l, r] = splitAnimated(a, 2.4);
      expect(valueAt(l, 1.8)).toBeCloseTo(valueAt(a, 1.8), 3);
      expect(valueAt(r, 0.3)).toBeCloseTo(valueAt(a, 2.7), 3);
    }
  });

  it('a hold stays a hold across a cut', () => {
    const a = setKeyEase(move(), 1, 'hold');
    const [l, r] = splitAnimated(a, 2);
    expect(valueAt(l, 1.9)).toBe(0);
    expect(valueAt(r, 0.5)).toBe(0);
    expect(valueAt(r, 1)).toBe(100);
  });
});
