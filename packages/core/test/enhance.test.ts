import { describe, expect, it } from 'vitest';
import { biquadDb, compressorReduction, effectiveDenoise, enhanceChannels, enhanceCoefficients, enhancePlan, levelsLoudness } from '../src';

const SR = 48000;
const tone = (f: number, amp: number, secs = 1) => {
  const d = new Float32Array(SR * secs);
  for (let i = 0; i < d.length; i++) d[i] = amp * Math.sin((2 * Math.PI * f * i) / SR);
  return d;
};
const rms = (d: Float32Array, from = 0.5) => {
  let s = 0;
  const a = Math.floor(d.length * from);
  for (let i = a; i < d.length; i++) s += d[i]! ** 2;
  return Math.sqrt(s / (d.length - a));
};
const db = (a: number, b: number) => 20 * Math.log10(a / b);

describe('enhance voice', () => {
  it('scales its settings with strength', () => {
    const off = enhancePlan(0);
    const full = enhancePlan(1);
    expect(off.filters.every((f) => f.gain === 0 || f.type === 'highpass')).toBe(true);
    expect(full.filters.find((f) => f.freq === 3200)!.gain).toBeCloseTo(4.5);
    expect(full.compressor.ratio).toBeGreaterThan(off.compressor.ratio);
    expect(enhancePlan(5)).toEqual(full);
  });

  it('cuts rumble, thins the boxy middle and lifts the words', () => {
    const p = enhancePlan(1);
    const total = (f: number) => p.filters.reduce((s, x) => s + biquadDb(enhanceCoefficients(x, SR), f, SR), 0);
    expect(total(30)).toBeLessThan(-12);
    expect(total(280)).toBeLessThan(-2.5);
    expect(total(3200)).toBeGreaterThan(3.5);
    expect(Math.abs(total(1000))).toBeLessThan(1.5);
  });

  it('evens out loud and quiet words', () => {
    const k = enhancePlan(1).compressor;
    expect(compressorReduction(k.threshold - 20, k)).toBe(0);
    expect(compressorReduction(k.threshold + 20, k)).toBeCloseTo(-20 * (1 - 1 / k.ratio));
    const loud = enhanceChannels([tone(1000, 0.8)], SR, 1)[0]!;
    const quiet = enhanceChannels([tone(1000, 0.05)], SR, 1)[0]!;
    // 24 dB apart going in, much closer coming out.
    expect(db(rms(loud), rms(quiet))).toBeLessThan(14);
    expect(db(rms(loud), rms(quiet))).toBeGreaterThan(4);
  });

  it('leaves the input alone and does nothing at zero', () => {
    const d = tone(200, 0.5);
    const copy = Float32Array.from(d);
    const out = enhanceChannels([d], SR, 0)[0]!;
    expect(out).toEqual(copy);
    enhanceChannels([d], SR, 1);
    expect(d).toEqual(copy);
  });

  it('turns on noise reduction and loudness unless set by hand', () => {
    expect(effectiveDenoise({})).toBe(0);
    expect(effectiveDenoise({ enhance: 1 })).toBeCloseTo(0.5);
    expect(effectiveDenoise({ enhance: 1, denoise: 0.9 })).toBe(0.9);
    expect(levelsLoudness({ enhance: 0.5 })).toBe(true);
    expect(levelsLoudness({})).toBe(false);
  });
});
