/**
 * Chroma key: takes one colour out of a video or photo, as with a green screen. The settings are plain numbers,
 * from 0 to 1, and apply for the whole clip.
 */
import type { Clip } from './types';

export interface ClipChroma {
  /** The colour to take out, as #rrggbb. */
  color: string;
  /** How far from that colour still counts as it. 0 takes nothing out. */
  intensity: number;
  /** How much of the shadows that fall on the key colour to keep, as dark see-through shade. */
  shadow: number;
  /** How soft the cut edge is. */
  feather: number;
  /** How much of the key colour's tint to take off the edges and reflections that stay. */
  spill: number;
}

export type ChromaKey = Exclude<keyof ClipChroma, 'color'>;
export const CHROMA_KEYS: readonly ChromaKey[] = ['intensity', 'shadow', 'feather', 'spill'];

/** A green that suits most green screens; the picker is the usual way to set it. */
export const DEFAULT_KEY_COLOR = '#00b140';

export function newChroma(color = DEFAULT_KEY_COLOR): ClipChroma {
  return { color: normalizeHex(color) ?? DEFAULT_KEY_COLOR, intensity: 0.3, shadow: 0, feather: 0.15, spill: 0.5 };
}

/** Only pictures can be keyed. */
export function canKey(c: Clip): boolean {
  return c.kind === 'video' || c.kind === 'image';
}

/** #rgb or #rrggbb, any case, to #rrggbb; anything else to null. */
export function normalizeHex(s: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s.trim());
  if (!m) return null;
  let h = (m[1] ?? "").toLowerCase();
  if (h.length === 3) h = h.replace(/./g, (x) => x + x);
  return '#' + h;
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = normalizeHex(hex) ?? DEFAULT_KEY_COLOR;
  return [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const p = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
  return '#' + p(r) + p(g) + p(b);
}

/** The key as it should be drawn, or null when nothing would be taken out. */
export function chromaAt(c: Clip): ClipChroma | null {
  const k = c.chroma;
  if (!k || !canKey(c) || k.intensity <= 0) return null;
  const cl = (v: number) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
  return { color: normalizeHex(k.color) ?? DEFAULT_KEY_COLOR, intensity: cl(k.intensity), shadow: cl(k.shadow), feather: cl(k.feather), spill: cl(k.spill) };
}

/** Turns the key on with a colour, keeping the other settings when it was already on. */
export function setChromaColor(c: Clip, color: string): void {
  const hex = normalizeHex(color);
  if (!hex || !canKey(c)) return;
  c.chroma = c.chroma ? { ...c.chroma, color: hex } : newChroma(hex);
}

export function setChromaValue(c: Clip, key: ChromaKey, v: number): void {
  if (!c.chroma) return;
  c.chroma = { ...c.chroma, [key]: Math.max(0, Math.min(1, v)) };
}

/** A colour's place in the CbCr plane, which leaves out how light it is. */
export function cbcr(c: [number, number, number]): [number, number] {
  return [-0.1146 * c[0] - 0.3854 * c[1] + 0.5 * c[2], 0.5 * c[0] - 0.4542 * c[1] - 0.0458 * c[2]];
}

/**
 * The numbers the key works from, shared by the GPU pass and the CPU stand-in: a pixel is taken out when its hue
 * points the same way as the key's (angle band) and it is colourful enough not to be a grey (strength band).
 */
export function keyBands(k: ClipChroma): { angle: number; angleSoft: number; minStrength: number; strengthSoft: number } {
  return {
    angle: 0.02 + k.intensity * 0.3,
    angleSoft: 0.02 + k.feather * 0.2,
    minStrength: 0.35 - k.intensity * 0.25,
    strengthSoft: 0.08 + k.feather * 0.2,
  };
}

/** How much of a pixel to keep, from 0 to 1. Colours are 0 to 1. */
export function keepAlpha(px: [number, number, number], k: ClipChroma): number {
  const [kb, kr] = cbcr(hexToRgb(k.color));
  const kl = Math.hypot(kb, kr);
  if (kl < 0.05) return 1; // a grey can't be keyed by hue
  const [pb, pr] = cbcr(px);
  const pl = Math.hypot(pb, pr);
  const b = keyBands(k);
  const cos = pl > 1e-6 ? (pb * kb + pr * kr) / (pl * kl) : 0;
  const byHue = smooth(b.angle, b.angle + b.angleSoft, 1 - cos);
  const byStrength = 1 - smooth(b.minStrength, b.minStrength + b.strengthSoft, pl / kl);
  return Math.max(byHue, byStrength);
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
