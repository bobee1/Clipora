import type { Clip, ClipStylize } from './types';

/**
 * Stylize: turns a video or photo into a drawing or painting, on the device, with shader passes of Clipora's own
 * (no model). Each style has a number the shader picks its branch by; strength mixes it with the original picture.
 */
export interface StyleDef {
  id: string;
  name: string;
  /** Picks the shader branch. Never reuse a number: saved projects keep the id, the shader keys on this. */
  code: number;
  /** What it does, for the tile's tooltip. */
  hint: string;
  /** Two colours for the tile. */
  swatch: [string, string];
}

export const STYLES: StyleDef[] = [
  { id: 'cartoon', name: 'Cartoon', code: 1, hint: 'Flat colours with dark outlines', swatch: ['#ffb347', '#2b2b2b'] },
  { id: 'comic', name: 'Comic', code: 2, hint: 'Bold colours, thick ink lines and print dots', swatch: ['#ffe14d', '#e63946'] },
  { id: 'oil', name: 'Oil paint', code: 3, hint: 'Soft brush strokes that keep the shapes', swatch: ['#b5651d', '#3d5a80'] },
  { id: 'watercolour', name: 'Watercolour', code: 4, hint: 'Pale washes with darker edges on paper', swatch: ['#a8dadc', '#f4a6c1'] },
  { id: 'pencil', name: 'Pencil', code: 5, hint: 'A grey pencil drawing', swatch: ['#f1f1f1', '#555555'] },
  { id: 'colour-pencil', name: 'Colour pencil', code: 6, hint: 'A pencil drawing with soft colour', swatch: ['#f6efe4', '#7aa95c'] },
  { id: 'pop', name: 'Pop art', code: 7, hint: 'Four bright inks by light and dark', swatch: ['#ff2d95', '#00c2ff'] },
  { id: 'neon', name: 'Neon', code: 8, hint: 'Glowing outlines on black', swatch: ['#0b0b14', '#39ff14'] },
];

export const styleById = (id: string | undefined) => STYLES.find((s) => s.id === id);

export const STYLE_DEFAULT_STRENGTH = 1;
export const STYLE_DEFAULT_DETAIL = 0.5;

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

/** Puts a style on a video or photo clip, keeping its strength and detail; null takes it off. */
export function setStylize(c: Clip, id: string | null): boolean {
  if (c.kind !== 'video' && c.kind !== 'image') return false;
  if (!id) {
    if (!c.stylize) return false;
    delete c.stylize;
    return true;
  }
  const def = styleById(id);
  if (!def) return false;
  c.stylize = { id: def.id, strength: c.stylize?.strength ?? STYLE_DEFAULT_STRENGTH, detail: c.stylize?.detail ?? STYLE_DEFAULT_DETAIL };
  return true;
}

export function setStylizeValue(c: Clip, key: 'strength' | 'detail', v: number): boolean {
  if (!c.stylize) return false;
  c.stylize[key] = Math.round(clamp01(v) * 100) / 100;
  return true;
}

/** What the shader needs for a clip, or null when it has no style (or none that shows). */
export function stylizeOf(c: Pick<Clip, 'stylize' | 'kind'>): { code: number; strength: number; detail: number } | null {
  const s: ClipStylize | undefined = c.stylize;
  if (!s || (c.kind !== 'video' && c.kind !== 'image')) return null;
  const def = styleById(s.id);
  const strength = clamp01(s.strength ?? STYLE_DEFAULT_STRENGTH);
  if (!def || strength <= 0.001) return null;
  return { code: def.code, strength, detail: clamp01(s.detail ?? STYLE_DEFAULT_DETAIL) };
}

/** Rounds a 0-1 value down to one of `levels` steps, as the flat-colour styles do. */
export function posterize(v: number, levels: number): number {
  const n = Math.max(2, Math.round(levels));
  return Math.min(n - 1, Math.floor(clamp01(v) * n)) / (n - 1);
}

/** Pop art's four inks, darkest to lightest, and which one a brightness gets. Same bands as the shader. */
export const POP_INKS: [number, number, number][] = [
  [0.1, 0.05, 0.35],
  [0.95, 0.1, 0.55],
  [0.0, 0.75, 1.0],
  [1.0, 0.92, 0.2],
];
export function popInk(luma: number): number {
  return luma < 0.25 ? 0 : luma < 0.5 ? 1 : luma < 0.72 ? 2 : 3;
}
