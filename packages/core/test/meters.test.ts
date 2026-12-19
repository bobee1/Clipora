import { describe, expect, it } from 'vitest';
import { HOLD_SECONDS, meterFraction, meterLabel, meterZone, peakOf, quietChannel, stepChannel, toDb } from '../src';

describe('sound level meters', () => {
  it('places levels on the meter, giving the loud part more room', () => {
    expect(meterFraction(0)).toBe(1);
    expect(meterFraction(3)).toBe(1);
    expect(meterFraction(-24)).toBeCloseTo(1 / 3, 9);
    expect(meterFraction(-12)).toBeCloseTo(2 / 3, 9);
    expect(meterFraction(-60)).toBe(0);
    expect(meterFraction(-Infinity)).toBe(0);
    expect(meterFraction(-42)).toBeCloseTo(1 / 6, 9);
  });

  it('measures peaks and names levels', () => {
    expect(peakOf([0.1, -0.5, 0.25])).toBe(0.5);
    expect(toDb(0.5)).toBeCloseTo(-6.02, 2);
    expect(meterLabel(-6.0206)).toBe('-6.0');
    expect(meterLabel(-80)).toBe('-∞');
    expect(meterZone(-20)).toBe('cool');
    expect(meterZone(-6)).toBe('warm');
    expect(meterZone(-1)).toBe('hot');
  });

  it('rises at once, falls back slowly, holds the highest point, and marks full scale', () => {
    let ch = stepChannel(quietChannel(), 0.5, 0, 0.05);
    expect(ch.level).toBeCloseTo(-6.02, 2);
    expect(ch.hold).toBeCloseTo(-6.02, 2);
    ch = stepChannel(ch, 0, 0.5, 0.5);
    expect(ch.level).toBeCloseTo(-6.02 - 13, 2);
    expect(ch.hold).toBeCloseTo(-6.02, 2);
    ch = stepChannel(ch, 0, HOLD_SECONDS + 0.1, 0.5);
    expect(ch.hold).toBeLessThan(-6.03);
    for (let t = 2; t < 8; t += 0.5) ch = stepChannel(ch, 0, t, 0.5);
    expect(ch.level).toBe(-Infinity);
    expect(ch.hold).toBe(-Infinity);
    expect(ch.clipped).toBe(false);
    ch = stepChannel(ch, 1, 9, 0.05);
    expect(ch.clipped).toBe(true);
    ch = stepChannel(ch, 0.1, 9.1, 0.05);
    expect(ch.clipped).toBe(true);
  });
});
