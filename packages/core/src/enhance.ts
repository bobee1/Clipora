/**
 * Enhance voice: makes speech clearer and steadier in one switch. It takes out rumble below the voice, thins the
 * boxy low middle, brings forward the part of the voice that carries the words, adds a little air, evens out loud
 * and quiet words with gentle compression, brings the result to a standard loudness and, unless noise reduction is
 * set by hand, turns down steady background noise a little. Plain numbers here; the web app builds the sound.
 */
import type { Clip } from './types';
import { bandCoefficients } from './equalizer';

export const ENHANCE_DEFAULT = 0.7;

export interface EnhanceFilter {
  type: 'highpass' | 'peaking' | 'highshelf';
  freq: number;
  q: number;
  /** Decibels (not used by the high-pass). */
  gain: number;
}

export interface EnhanceCompressor {
  threshold: number;
  knee: number;
  ratio: number;
  attack: number;
  release: number;
}

export interface EnhancePlan {
  filters: EnhanceFilter[];
  compressor: EnhanceCompressor;
  /** Noise reduction to use when the clip has none of its own. */
  denoise: number;
}

/** The settings for a strength from 0 to 1. */
export function enhancePlan(strength: number): EnhancePlan {
  const s = Math.max(0, Math.min(1, strength));
  return {
    filters: [
      { type: 'highpass', freq: 70 + 30 * s, q: 0.707, gain: 0 },
      { type: 'peaking', freq: 280, q: 1.0, gain: -3.5 * s },
      { type: 'peaking', freq: 3200, q: 0.9, gain: 4.5 * s },
      { type: 'highshelf', freq: 9000, q: 0.707, gain: 2.5 * s },
    ],
    compressor: { threshold: -14 - 12 * s, knee: 8, ratio: 1.5 + 2.5 * s, attack: 0.004, release: 0.18 },
    denoise: +(0.2 + 0.3 * s).toFixed(2),
  };
}

/** The noise reduction a clip plays with: its own setting, or Enhance voice's. */
export function effectiveDenoise(c: Pick<Clip, 'denoise' | 'enhance'>): number {
  if (c.denoise) return c.denoise;
  return c.enhance ? enhancePlan(c.enhance).denoise : 0;
}

/** True when the clip's level is brought to a standard loudness: by hand, or by Enhance voice. */
export function levelsLoudness(c: Pick<Clip, 'normalize' | 'enhance'>): boolean {
  return !!c.normalize || !!c.enhance;
}

/** Biquad coefficients [b0, b1, b2, a0, a1, a2] for one enhance filter. */
export function enhanceCoefficients(f: EnhanceFilter, sampleRate: number): number[] {
  if (f.type !== 'highpass') return bandCoefficients(f.type, f.freq, f.gain, sampleRate, f.q);
  const w0 = (2 * Math.PI * Math.min(f.freq, sampleRate / 2 - 1)) / sampleRate;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * f.q);
  return [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha];
}

function runBiquad(d: Float32Array, c: number[]): void {
  const a0 = c[3]!;
  const b0 = c[0]! / a0, b1 = c[1]! / a0, b2 = c[2]! / a0, a1 = c[4]! / a0, a2 = c[5]! / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < d.length; i++) {
    const x = d[i]!;
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    d[i] = y;
  }
}

/** Gain reduction in decibels for an input level, with a soft knee. */
export function compressorReduction(levelDb: number, k: EnhanceCompressor): number {
  const over = levelDb - k.threshold;
  if (over <= -k.knee / 2) return 0;
  const slope = 1 - 1 / k.ratio;
  if (over >= k.knee / 2) return -slope * over;
  const x = over + k.knee / 2;
  return (-slope * x * x) / (2 * k.knee);
}

/**
 * Runs Enhance voice over the channels of a sound (each a copy is returned; the input is left alone). The channels
 * share one compressor, so a stereo voice keeps its place.
 */
export function enhanceChannels(channels: Float32Array[], sampleRate: number, strength: number): Float32Array[] {
  const plan = enhancePlan(strength);
  const out = channels.map((d) => Float32Array.from(d));
  if (strength <= 0) return out;
  for (const d of out) for (const f of plan.filters) runBiquad(d, enhanceCoefficients(f, sampleRate));
  const k = plan.compressor;
  const att = Math.exp(-1 / (k.attack * sampleRate));
  const rel = Math.exp(-1 / (k.release * sampleRate));
  const n = out[0]?.length ?? 0;
  let env = 0;
  for (let i = 0; i < n; i++) {
    let peak = 0;
    for (const d of out) peak = Math.max(peak, Math.abs(d[i]!));
    env = peak > env ? att * env + (1 - att) * peak : rel * env + (1 - rel) * peak;
    const db = env > 1e-6 ? 20 * Math.log10(env) : -120;
    const g = Math.pow(10, compressorReduction(db, k) / 20);
    for (const d of out) d[i] = d[i]! * g;
  }
  return out;
}
