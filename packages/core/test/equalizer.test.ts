import { describe, expect, it } from 'vitest';
import { EQ_BANDS, EQ_PRESETS, bandCoefficients, biquadDb, eqActive, eqResponse, flatEq, hasEqOrPan, panGains, panLabel, clampDb } from '../src/equalizer';

describe('equalizer', () => {
  it('a flat setting changes nothing', () => {
    expect(eqActive(flatEq())).toBe(false);
    for (const f of [40, 1000, 12000]) expect(eqResponse(flatEq(), f)).toBe(0);
  });
  it('a band peaks at its own frequency by its own amount', () => {
    for (const [i, f] of EQ_BANDS.entries()) {
      if (i === 0 || i === EQ_BANDS.length - 1) continue;
      const c = bandCoefficients('peaking', f, 9, 48000);
      expect(biquadDb(c, f, 48000)).toBeCloseTo(9, 3);
      expect(Math.abs(biquadDb(c, f * 8, 48000))).toBeLessThan(1);
    }
  });
  it('the shelves lift everything past them', () => {
    const low = bandCoefficients('lowshelf', 31, 10, 48000);
    expect(biquadDb(low, 10, 48000)).toBeGreaterThan(9);
    expect(Math.abs(biquadDb(low, 2000, 48000))).toBeLessThan(0.2);
    const high = bandCoefficients('highshelf', 16000, -10, 48000);
    expect(biquadDb(high, 21000, 48000)).toBeLessThan(-8);
    expect(Math.abs(biquadDb(high, 1000, 48000))).toBeLessThan(0.2);
  });
  it('presets do what they say', () => {
    const p = (id: string) => ({ gains: EQ_PRESETS.find((x) => x.id === id)!.gains });
    expect(eqResponse(p('bass-boost'), 62)).toBeGreaterThan(6);
    expect(Math.abs(eqResponse(p('bass-boost'), 3000))).toBeLessThan(1);
    expect(eqResponse(p('treble-cut'), 8000)).toBeLessThan(-6);
    expect(eqResponse(p('voice-clear'), 2500)).toBeGreaterThan(eqResponse(p('voice-clear'), 60) + 7);
    expect(EQ_PRESETS.every((x) => x.gains.length === 10 && x.gains.every((g) => Math.abs(g) <= 12))).toBe(true);
    expect(new Set(EQ_PRESETS.map((x) => x.id)).size).toBe(EQ_PRESETS.length);
  });
  it('balance turns the far side down and names the side', () => {
    expect(panGains(0)).toEqual([1, 1]);
    expect(panGains(-1)).toEqual([1, 0]);
    expect(panGains(0.4)[0]).toBeCloseTo(0.6, 9);
    expect(panGains(0.4)[1]).toBe(1);
    expect(panGains(1)[0]).toBe(0);
    expect(panLabel(0)).toBe('Centre');
    expect(panLabel(-0.3)).toBe('30% left');
    expect(panLabel(1)).toBe('100% right');
    expect(clampDb(14)).toBe(12);
    expect(hasEqOrPan({ pan: 0.2 } as never)).toBe(true);
    expect(hasEqOrPan({ eq: flatEq() } as never)).toBe(false);
  });
});
