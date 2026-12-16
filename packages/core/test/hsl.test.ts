import { describe, expect, it } from 'vitest';
import {
  HSL_COLORS,
  createClip,
  createProject,
  addClip,
  gradeAt,
  hasHsl,
  hslApply,
  hslArray,
  hslToRgb,
  hslWeights,
  resetHsl,
  rgbToHsl,
  setHsl,
  splitClip,
} from '../src';

const video = () => createClip('video', { name: 'v', mediaId: 'm', duration: 4 });
const arrFor = (color: string, h: number, s: number, l: number) => {
  const a = new Array(24).fill(0);
  const i = HSL_COLORS.indexOf(color as never);
  a[i * 3] = h;
  a[i * 3 + 1] = s;
  a[i * 3 + 2] = l;
  return a;
};

describe('HSL', () => {
  it('has eight bands', () => {
    expect(HSL_COLORS).toEqual(['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'magenta']);
  });

  it('shares each hue between two neighbouring bands, adding up to 1', () => {
    for (let h = 0; h < 360; h += 7) {
      const w = hslWeights(h);
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
      expect(w.filter((x) => x > 1e-9).length).toBeLessThanOrEqual(2);
    }
    expect(hslWeights(0)[0]).toBe(1);
    expect(hslWeights(120)[3]).toBe(1);
    expect(hslWeights(240)[5]).toBe(1);
    const mid = hslWeights(150);
    expect(mid[3]).toBeCloseTo(0.5);
    expect(mid[4]).toBeCloseTo(0.5);
    // Between magenta and red it wraps round.
    const wrap = hslWeights(340);
    expect(wrap[7]! + wrap[0]!).toBeCloseTo(1);
    expect(wrap[0]).toBeGreaterThan(0);
  });

  it('turns colours to HSL and back', () => {
    for (const c of [[1, 0, 0], [0.2, 0.7, 0.3], [0.1, 0.2, 0.9], [0.5, 0.5, 0.5], [0.9, 0.4, 0.8]] as [number, number, number][]) {
      const [h, s, l] = rgbToHsl(...c);
      const back = hslToRgb(h, s, l);
      back.forEach((v, i) => expect(v).toBeCloseTo(c[i]!, 3));
    }
    expect(rgbToHsl(1, 0, 0)[0]).toBeCloseTo(0);
    expect(rgbToHsl(0, 1, 0)[0]).toBeCloseTo(120);
  });

  it('changes only the chosen colour', () => {
    const a = arrFor('green', 0, -1, 0);
    const green = hslApply([0.2, 0.7, 0.25], a);
    const [, s] = rgbToHsl(...green);
    expect(s).toBeLessThan(0.02);
    const red = hslApply([0.8, 0.15, 0.15], a);
    expect(red[0]).toBeCloseTo(0.8, 4);
    expect(red[1]).toBeCloseTo(0.15, 4);
    const blue = hslApply([0.15, 0.2, 0.85], a);
    expect(blue[2]).toBeCloseTo(0.85, 4);
  });

  it('turns the hue by up to 40 degrees', () => {
    const out = hslApply([1, 0, 0], arrFor('red', 1, 0, 0));
    expect(rgbToHsl(...out)[0]).toBeCloseTo(40, 0);
    const back = hslApply([1, 0, 0], arrFor('red', -0.5, 0, 0));
    expect(rgbToHsl(...back)[0]).toBeCloseTo(340, 0);
  });

  it('lightens and darkens a colour', () => {
    const [, , l0] = rgbToHsl(0.2, 0.3, 0.8);
    expect(rgbToHsl(...hslApply([0.2, 0.3, 0.8], arrFor('blue', 0, 0, 1)))[2]).toBeGreaterThan(l0 + 0.1);
    expect(rgbToHsl(...hslApply([0.2, 0.3, 0.8], arrFor('blue', 0, 0, -1)))[2]).toBeLessThan(l0 - 0.1);
  });

  it('leaves greys, black and white alone', () => {
    const a = HSL_COLORS.flatMap(() => [1, 1, 1]);
    for (const c of [[0.5, 0.5, 0.5], [0, 0, 0], [1, 1, 1], [0.51, 0.5, 0.5]] as [number, number, number][]) {
      hslApply(c, a).forEach((v, i) => expect(v).toBeCloseTo(c[i]!, 3));
    }
  });

  it('stores only what changed, and drops bands back at 0', () => {
    const c = video();
    expect(hslArray(c)).toBeNull();
    setHsl(c, 'orange', 's', 0.4);
    expect(c.hsl).toEqual({ orange: { h: 0, s: 0.4, l: 0 } });
    expect(hasHsl(c, 'orange')).toBe(true);
    expect(hasHsl(c, 'red')).toBe(false);
    setHsl(c, 'orange', 's', 5);
    expect(c.hsl!.orange!.s).toBe(1);
    setHsl(c, 'orange', 's', 0);
    expect(c.hsl).toBeUndefined();
    setHsl(c, 'blue', 'h', -0.3);
    setHsl(c, 'cyan', 'l', 0.2);
    resetHsl(c, 'blue');
    expect(Object.keys(c.hsl!)).toEqual(['cyan']);
    resetHsl(c);
    expect(hasHsl(c)).toBe(false);
  });

  it('makes the grading pass run, and gives it 24 numbers', () => {
    const c = video();
    expect(gradeAt(c, 0)).toBeNull();
    setHsl(c, 'yellow', 'h', 0.5);
    const g = gradeAt(c, 0)!;
    expect(g).not.toBeNull();
    expect(g.hsl).toHaveLength(24);
    expect(g.hsl![2 * 3]).toBe(0.5);
    const layer = createClip('adjust', { name: 'a', duration: 2 });
    setHsl(layer, 'red', 's', -1);
    expect(gradeAt(layer, 0)?.hsl).toHaveLength(24);
  });

  it('keeps HSL on both pieces after a split', () => {
    const p = createProject();
    const c = video();
    setHsl(c, 'green', 'l', 0.3);
    addClip(p, c, { at: 0 });
    const right = splitClip(p, c.id, 2)!;
    expect(right).not.toBeNull();
    expect(p.clips.find((x) => x.id === c.id)?.hsl?.green?.l).toBe(0.3);
    expect(right.hsl?.green?.l).toBe(0.3);
    right.hsl!.green!.l = 0.1;
    expect(p.clips.find((x) => x.id === c.id)?.hsl?.green?.l).toBe(0.3);
  });
});
