import { describe, expect, it } from 'vitest';
import { makeFft, minus, SEP_BINS, SEP_N, SEP_RATE, SEP_SPLIT, separateVoice, sepFrames, type SeparationModel } from '../src';

const tone = (f: number, len: number, a = 0.3) => Float32Array.from({ length: len }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / SEP_RATE));
const add = (a: Float32Array, b: Float32Array) => a.map((x, i) => x + b[i]!);
const rms = (a: Float32Array, from = 0, to = a.length) => {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i]! ** 2;
  return Math.sqrt(s / (to - from));
};
/** How strong one frequency is in a sound. */
const level = (d: Float32Array, f: number) => {
  let c = 0;
  let s = 0;
  for (let i = 0; i < d.length; i++) {
    c += d[i]! * Math.cos((2 * Math.PI * f * i) / SEP_RATE);
    s += d[i]! * Math.sin((2 * Math.PI * f * i) / SEP_RATE);
  }
  return (2 * Math.hypot(c, s)) / d.length;
};
const model = (share: (k: number) => number): SeparationModel => async (x) => {
  const voice = new Float32Array(x.length);
  const music = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const k = i % SEP_BINS;
    voice[i] = x[i]! * share(k);
    music[i] = x[i]! * (1 - share(k));
  }
  return { voice, music };
};

describe('makeFft', () => {
  it('matches a plain DFT and inverts', () => {
    const n = 16;
    const fft = makeFft(n);
    const x = Array.from({ length: n }, (_, i) => Math.sin(i * 0.7) + (i % 3));
    const re = Float64Array.from(x);
    const im = new Float64Array(n);
    fft(re, im);
    for (let k = 0; k < n; k++) {
      let r = 0;
      let j = 0;
      for (let t = 0; t < n; t++) (r += x[t]! * Math.cos((2 * Math.PI * k * t) / n)), (j -= x[t]! * Math.sin((2 * Math.PI * k * t) / n));
      expect(re[k]).toBeCloseTo(r, 9);
      expect(im[k]).toBeCloseTo(j, 9);
    }
    fft(re, im, true);
    re.forEach((v, i) => expect(v).toBeCloseTo(x[i]!, 9));
  });
});

describe('separateVoice', () => {
  const len = SEP_RATE; // one second
  const mix = add(tone(440, len), tone(6000, len, 0.2));
  it('gives back the whole sound when the model hears only voice, and nothing when it hears none', async () => {
    const all = (await separateVoice([mix, mix], model(() => 1)))!;
    expect(rms(minus(all[0], mix))).toBeLessThan(1e-5);
    const none = (await separateVoice([mix, mix], model(() => 0)))!;
    expect(rms(none[1])).toBeLessThan(1e-5);
  });
  it('splits evenly when voice and music are as loud as each other', async () => {
    const half = (await separateVoice([mix, mix], model(() => 0.5)))!;
    expect(rms(minus(half[0], mix.map((v) => v / 2)))).toBeLessThan(1e-4);
  });
  it('keeps the bands the model calls voice, and the bands above share their average', async () => {
    // Voice below 2 kHz: the 440 Hz tone is voice; above the model's range the 6 kHz tone gets the average share.
    const cut = Math.round((2000 * SEP_N) / SEP_RATE);
    const v = (await separateVoice([mix, mix], model((k) => (k < cut ? 1 : 0))))!;
    expect(level(v[0], 440)).toBeGreaterThan(0.29);
    expect(level(minus(mix, v[0]), 440)).toBeLessThan(0.01);
    // 6 kHz is still inside the model's range (below about 11 kHz), so it goes to the music.
    expect(level(v[0], 6000)).toBeLessThan(0.01);
  });
  it('works through several blocks and reports progress', async () => {
    const long = tone(300, SEP_HOP_LEN());
    const seen: number[] = [];
    let calls = 0;
    const m = model(() => 1);
    const v = (await separateVoice([long, long], async (x) => (calls++, m(x)), (p) => seen.push(p)))!;
    expect(calls).toBe(Math.ceil(sepFrames(long.length) / SEP_SPLIT));
    expect(seen[seen.length - 1]).toBe(1);
    expect(rms(minus(v[1], long))).toBeLessThan(1e-5);
  });
  it('stops when asked', async () => {
    let n = 0;
    const r = await separateVoice([mix, mix], model(() => 1), undefined, () => n++ > 0);
    expect(r).toBeNull();
  });
});

function SEP_HOP_LEN() {
  return 1024 * (SEP_SPLIT + 100);
}
