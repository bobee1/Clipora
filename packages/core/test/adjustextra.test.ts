import { describe, expect, it } from 'vitest';
import { ADJUST_INFO, NEUTRAL_GRADE, toneExtras, type RGB } from '../src';

const z = { whites: 0, blacks: 0, brilliance: 0, vibrance: 0 };
const l = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

describe('vibrance, whites, blacks, clarity and brilliance', () => {
  it('are Adjust sliders that start at 0', () => {
    for (const k of ['vibrance', 'whites', 'blacks', 'brilliance', 'clarity'] as const) {
      expect(ADJUST_INFO.find((a) => a.key === k)).toMatchObject({ min: -1, max: 1 });
      expect(NEUTRAL_GRADE[k]).toBe(0);
    }
    expect(ADJUST_INFO.length).toBe(17);
    expect(toneExtras([0.3, 0.5, 0.7], z)).toEqual([0.3, 0.5, 0.7]);
  });

  it('whites move the bright tones, blacks the dark ones', () => {
    const hi: RGB = [0.85, 0.85, 0.85];
    const lo: RGB = [0.08, 0.08, 0.08];
    expect(toneExtras(hi, { ...z, whites: 1 })[0]).toBeGreaterThan(0.95);
    expect(toneExtras(hi, { ...z, whites: -1 })[0]).toBeLessThan(0.75);
    expect(toneExtras(lo, { ...z, whites: 1 })[0]).toBeCloseTo(0.08, 6);
    expect(toneExtras(lo, { ...z, blacks: 1 })[0]).toBeGreaterThan(0.15);
    expect(toneExtras(lo, { ...z, blacks: -1 })[0]).toBeLessThan(0.02);
    expect(toneExtras(hi, { ...z, blacks: 1 })[0]).toBeCloseTo(0.85, 6);
  });

  it('brilliance lifts the darker middle and holds the highlights; vibrance favours dull colours', () => {
    const mid = toneExtras([0.3, 0.3, 0.3], { ...z, brilliance: 1 });
    const top = toneExtras([0.95, 0.95, 0.95], { ...z, brilliance: 1 });
    expect(mid[0] - 0.3).toBeGreaterThan(0.05);
    expect(top[0]).toBeLessThan(0.95);
    const dull: RGB = [0.5, 0.45, 0.4];
    const vivid: RGB = [0.9, 0.2, 0.1];
    const spread = (c: RGB) => Math.max(...c) - Math.min(...c);
    const gainDull = spread(toneExtras(dull, { ...z, vibrance: 1 })) / spread(dull);
    const gainVivid = spread(toneExtras(vivid, { ...z, vibrance: 1 })) / spread(vivid);
    expect(gainDull).toBeGreaterThan(1.7);
    expect(gainVivid).toBeLessThan(1.15);
    expect(spread(toneExtras(dull, { ...z, vibrance: -1 }))).toBeLessThan(spread(dull) * 0.3);
    expect(Math.abs(l(toneExtras(dull, { ...z, vibrance: 1 })) - l(dull))).toBeLessThan(0.01);
  });
});
