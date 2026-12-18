import { describe, expect, it } from 'vitest';
import { bladeTime } from '../src/blade';

describe('split tool', () => {
  it('lands on a whole frame', () => {
    expect(bladeTime(1.017, 30, 100)).toBeCloseTo(1, 6);
    expect(bladeTime(1.04, 30, 100)).toBeCloseTo(31 / 30, 6);
    expect(bladeTime(-3, 30, 100)).toBe(0);
  });
  it('jumps to a nearby playhead or edge within 8 px', () => {
    // 100 px a second: 8 px is 0.08 s.
    expect(bladeTime(2.05, 30, 100, [2])).toBe(2);
    expect(bladeTime(2.2, 30, 100, [2])).toBeCloseTo(66 / 30, 6);
    // the nearest of two wins
    expect(bladeTime(3.05, 30, 100, [3, 92 / 30])).toBeCloseTo(92 / 30, 6);
    // zoomed out, the same distance is closer in pixels
    expect(bladeTime(2.2, 30, 10, [2])).toBe(2);
  });
});
