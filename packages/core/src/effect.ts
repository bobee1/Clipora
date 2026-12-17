import type { Clip, EffectArea } from './types';

export type EffectCategory = 'Basic' | 'Motion' | 'Lens' | 'Retro' | 'Light' | 'Split' | 'Particles';
export const EFFECT_CATEGORIES: EffectCategory[] = ['Basic', 'Motion', 'Lens', 'Retro', 'Light', 'Split', 'Particles'];

export interface EffectDef {
  id: string;
  name: string;
  category: EffectCategory;
  /** False for effects that hold still, so the panel hides the speed slider. */
  moves: boolean;
}

const e = (id: string, name: string, category: EffectCategory, moves = true): EffectDef => ({ id, name, category, moves });

/** Our video effects, each a full-frame pass over everything below the effect clip. Order is panel order. */
export const EFFECTS: EffectDef[] = [
  e('blur', 'Blur', 'Basic', false),
  e('invert', 'Invert', 'Basic', false),
  e('mono-flash', 'Mono flash', 'Basic'),
  e('strobe', 'Strobe', 'Basic'),
  e('letterbox', 'Cinema bars', 'Basic', false),
  e('vignette-pulse', 'Vignette pulse', 'Basic'),

  e('shake', 'Shake', 'Motion'),
  e('zoom-pulse', 'Zoom pulse', 'Motion'),
  e('heartbeat', 'Heartbeat', 'Motion'),
  e('motion-blur', 'Motion blur', 'Motion', false),
  e('wave', 'Wave', 'Motion'),
  e('glitch', 'Glitch', 'Motion'),

  e('fisheye', 'Fisheye', 'Lens', false),
  e('swirl', 'Swirl', 'Lens'),
  e('rgb-split', 'RGB split', 'Lens'),
  e('pixelate', 'Pixelate', 'Lens', false),
  e('kaleidoscope', 'Kaleidoscope', 'Lens'),

  e('vhs', 'VHS', 'Retro'),
  e('old-film', 'Old film', 'Retro'),
  e('crt', 'CRT screen', 'Retro'),
  e('halftone', 'Halftone', 'Retro', false),
  e('sketch', 'Sketch', 'Retro', false),

  e('light-leak', 'Light leak', 'Light'),
  e('glow', 'Dreamy glow', 'Light', false),
  e('flare', 'Sun flare', 'Light'),

  e('mirror', 'Mirror', 'Split', false),
  e('split-3', 'Three panels', 'Split', false),
  e('split-4', 'Four panels', 'Split', false),

  e('snow', 'Snow', 'Particles'),
  e('rain', 'Rain', 'Particles'),
  e('sparkle', 'Sparkle', 'Particles'),
];

const BY_ID = new Map(EFFECTS.map((x) => [x.id, x]));
export const effectById = (id: string | undefined): EffectDef | undefined => (id ? BY_ID.get(id) : undefined);
export const DEFAULT_EFFECT_SECONDS = 3;

/** What the effect pass needs for an effect clip at clip-local time lt, or null. */
export function effectAt(c: Clip, lt: number): { id: string; index: number; intensity: number; speed: number; time: number } | null {
  if (c.kind !== 'effect' || !c.effect) return null;
  const index = EFFECTS.findIndex((x) => x.id === c.effect!.id);
  if (index < 0) return null;
  const intensity = Math.max(0, Math.min(1, c.effect.intensity));
  if (intensity <= 1e-4) return null;
  return { id: c.effect.id, index, intensity, speed: Math.max(0, Math.min(1, c.effect.speed)), time: lt };
}

/** True for an effect clip that shows only inside an area. */
export const hasArea = (c: Clip | undefined): boolean => !!c && c.kind === 'effect' && !!c.effect?.area;

/** A starting area: a square a third of the frame's short side, at the centre. */
export function defaultArea(width: number, height: number, shape: EffectArea['shape'] = 'rect'): EffectArea {
  const side = Math.min(width, height) / 3;
  return { shape, w: side / width, h: side / height, feather: shape === 'ellipse' ? 0.3 : 0.1 };
}

/** The soft edge in pixels for an area drawn `w` by `h` pixels. */
export function featherPixels(a: EffectArea, w: number, h: number): number {
  return Math.max(0, Math.min(1, a.feather)) * 0.5 * Math.max(0, Math.min(w, h));
}

/** Limits an area's stored size so it stays usable: between 2% and 100% of the canvas each way. */
export function tidyArea(a: EffectArea): EffectArea {
  const k = (v: number) => Math.max(0.02, Math.min(1, Number.isFinite(v) ? v : 0.3));
  return { shape: a.shape === 'ellipse' ? 'ellipse' : 'rect', w: k(a.w), h: k(a.h), feather: Math.max(0, Math.min(1, a.feather || 0)) };
}

/** What the two area presets add: the effect, its strength and its shape. */
export const AREA_PRESETS = [
  { id: 'mosaic', name: 'Mosaic', effect: 'pixelate', intensity: 0.6, shape: 'rect' as const },
  { id: 'blur-area', name: 'Blur area', effect: 'blur', intensity: 0.7, shape: 'ellipse' as const },
];
