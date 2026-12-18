/**
 * Equalizer and balance: ten bands an octave apart, from 31 Hz to 16 kHz, each raised or lowered by up to 12 dB,
 * plus ready-made settings and left/right balance. The web app builds the same filters in WebAudio; the response
 * maths here (the standard biquad formulas WebAudio uses) draws the curve and checks the sound.
 */
import type { Clip } from './types';

export const EQ_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const EQ_MAX_DB = 12;
/** Width of each middle band: about one octave. */
export const EQ_Q = 1.41;

export type EqPresetId =
  | 'bass-boost'
  | 'bass-cut'
  | 'treble-boost'
  | 'treble-cut'
  | 'voice-clear'
  | 'podcast'
  | 'warm'
  | 'bright'
  | 'loud'
  | 'lofi'
  | 'small-speaker'
  | 'acoustic';

export interface ClipEq {
  /** Decibels for each band in EQ_BANDS, -12 to 12. */
  gains: number[];
  /** The ready-made setting it started from, until a band is moved. */
  preset?: EqPresetId;
}

export interface EqPreset {
  id: EqPresetId;
  name: string;
  hint: string;
  gains: number[];
}

export const EQ_PRESETS: readonly EqPreset[] = [
  { id: 'bass-boost', name: 'Bass boost', hint: 'More low end and thump', gains: [7, 6, 4.5, 2, 0, 0, 0, 0, 0, 0] },
  { id: 'bass-cut', name: 'Less bass', hint: 'Takes out rumble and boom', gains: [-10, -8, -5, -2, 0, 0, 0, 0, 0, 0] },
  { id: 'treble-boost', name: 'Treble boost', hint: 'Crisper highs', gains: [0, 0, 0, 0, 0, 0, 1.5, 3.5, 5.5, 6.5] },
  { id: 'treble-cut', name: 'Less treble', hint: 'Softens hiss and harsh highs', gains: [0, 0, 0, 0, 0, 0, -1.5, -4, -7, -9] },
  { id: 'voice-clear', name: 'Clear voice', hint: 'Speech stands out from the rest', gains: [-6, -4, -1.5, 0, 1, 2.5, 4, 3, 1, 0] },
  { id: 'podcast', name: 'Podcast', hint: 'Full, close voice without boom', gains: [-8, -3, 2, 1.5, -1, 0, 2, 2.5, 1, -1] },
  { id: 'warm', name: 'Warm', hint: 'Rounder, softer tone', gains: [2, 3, 3, 1.5, 0, -0.5, -1, -2, -2.5, -3] },
  { id: 'bright', name: 'Bright', hint: 'Lighter, airier tone', gains: [-2, -1.5, -1, 0, 0, 1, 2, 3, 4, 4.5] },
  { id: 'loud', name: 'Loudness', hint: 'Fuller lows and highs at low volume', gains: [6, 4.5, 2, 0, -1.5, -1.5, 0, 2, 4, 5] },
  { id: 'lofi', name: 'Lo-fi', hint: 'Thin, old recording sound', gains: [-12, -10, -4, 1, 3, 3, 1, -5, -10, -12] },
  { id: 'small-speaker', name: 'Small speaker', hint: 'Like a phone or laptop speaker', gains: [-12, -12, -9, -4, 1, 4, 3, 0, -3, -8] },
  { id: 'acoustic', name: 'Acoustic', hint: 'Natural guitars and pianos', gains: [3, 2.5, 1.5, 0.5, 1, 1, 2, 2.5, 2, 1] },
];

export function eqPreset(id: string): EqPreset | undefined {
  return EQ_PRESETS.find((p) => p.id === id);
}

export function flatEq(): ClipEq {
  return { gains: EQ_BANDS.map(() => 0) };
}

export function clampDb(v: number): number {
  return Math.max(-EQ_MAX_DB, Math.min(EQ_MAX_DB, Math.round(v * 10) / 10));
}

/** True when an equalizer setting changes the sound at all. */
export function eqActive(eq: ClipEq | undefined): eq is ClipEq {
  return !!eq && eq.gains.some((g) => Math.abs(g) >= 0.05);
}

/** True when a clip's sound goes through the equalizer or balance. */
export function hasEqOrPan(c: Clip): boolean {
  return eqActive(c.eq) || Math.abs(c.pan ?? 0) >= 0.005;
}

export type BandKind = 'lowshelf' | 'peaking' | 'highshelf';
/** The lowest and highest bands are shelves, so they lift or cut everything below or above them. */
export function bandKind(i: number): BandKind {
  return i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking';
}

/** Biquad coefficients [b0, b1, b2, a0, a1, a2] for one band, as WebAudio's BiquadFilterNode defines them. */
export function bandCoefficients(kind: BandKind, f0: number, db: number, sampleRate: number, q = EQ_Q): number[] {
  const A = Math.pow(10, db / 40);
  const w0 = (2 * Math.PI * Math.min(f0, sampleRate / 2 - 1)) / sampleRate;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  if (kind === 'peaking') {
    const alpha = sin / (2 * q);
    return [1 + alpha * A, -2 * cos, 1 - alpha * A, 1 + alpha / A, -2 * cos, 1 - alpha / A];
  }
  // WebAudio's shelves have a fixed slope of 1.
  const alpha = (sin / 2) * Math.SQRT2;
  const s = 2 * Math.sqrt(A) * alpha;
  if (kind === 'lowshelf')
    return [
      A * (A + 1 - (A - 1) * cos + s),
      2 * A * (A - 1 - (A + 1) * cos),
      A * (A + 1 - (A - 1) * cos - s),
      A + 1 + (A - 1) * cos + s,
      -2 * (A - 1 + (A + 1) * cos),
      A + 1 + (A - 1) * cos - s,
    ];
  return [
    A * (A + 1 + (A - 1) * cos + s),
    -2 * A * (A - 1 + (A + 1) * cos),
    A * (A + 1 + (A - 1) * cos - s),
    A + 1 - (A - 1) * cos + s,
    2 * (A - 1 - (A + 1) * cos),
    A + 1 - (A - 1) * cos - s,
  ];
}

/** Gain in decibels of one biquad at frequency f. */
export function biquadDb(c: number[], f: number, sampleRate: number): number {
  const w = (2 * Math.PI * f) / sampleRate;
  const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = c[0]! + c[1]! * c1 + c[2]! * c2, ni = -(c[1]! * s1 + c[2]! * s2);
  const dr = c[3]! + c[4]! * c1 + c[5]! * c2, di = -(c[4]! * s1 + c[5]! * s2);
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
}

/** The whole equalizer's gain in decibels at frequency f: the bands added up. */
export function eqResponse(eq: ClipEq, f: number, sampleRate = 48000): number {
  let db = 0;
  eq.gains.forEach((g, i) => {
    if (Math.abs(g) < 0.05) return;
    db += biquadDb(bandCoefficients(bandKind(i), EQ_BANDS[i]!, g, sampleRate), f, sampleRate);
  });
  return db;
}

/**
 * Left and right levels for a balance from -1 (left) to 1 (right). The side it moves towards stays as it is and the
 * other side is turned down, so the centre is exactly the sound as recorded and nothing jumps when it is first moved.
 */
export function panGains(pan: number): [number, number] {
  const p = Math.max(-1, Math.min(1, pan));
  return p < 0 ? [1, 1 + p] : [1 - p, 1];
}

/** Label for a balance value: "Centre", "30% left", "100% right". */
export function panLabel(pan: number): string {
  const p = Math.round(Math.abs(pan) * 100);
  if (p === 0) return 'Centre';
  return `${p}% ${pan < 0 ? 'left' : 'right'}`;
}
