import type { Clip } from './types';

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
