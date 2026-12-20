import { relightOf, type GradeLight } from './relight';
import type { AdjustKey, Animated, Clip, Project } from './types';
import { valueAt } from './keyframes';
import { hslArray } from './hsl';
import { curvesLut } from './tonecurve';
import { lutById, lutData } from './lut';

/** The LUT the grading pass applies: the table, its size, its intensity and a key for the GPU upload cache. */
export interface GradeLut {
  key: string;
  size: number;
  data: Uint8Array;
  intensity: number;
}

/** The Adjust sliders in panel order, with their stored range. */
export const ADJUST_INFO: { key: AdjustKey; label: string; min: number; max: number; group: 'light' | 'color' | 'effects' }[] = [
  { key: 'exposure', label: 'Exposure', min: -1, max: 1, group: 'light' },
  { key: 'brightness', label: 'Brightness', min: -1, max: 1, group: 'light' },
  { key: 'contrast', label: 'Contrast', min: -1, max: 1, group: 'light' },
  { key: 'highlights', label: 'Highlights', min: -1, max: 1, group: 'light' },
  { key: 'shadows', label: 'Shadows', min: -1, max: 1, group: 'light' },
  { key: 'whites', label: 'Whites', min: -1, max: 1, group: 'light' },
  { key: 'blacks', label: 'Blacks', min: -1, max: 1, group: 'light' },
  { key: 'brilliance', label: 'Brilliance', min: -1, max: 1, group: 'light' },
  { key: 'saturation', label: 'Saturation', min: -1, max: 1, group: 'color' },
  { key: 'vibrance', label: 'Vibrance', min: -1, max: 1, group: 'color' },
  { key: 'temperature', label: 'Temperature', min: -1, max: 1, group: 'color' },
  { key: 'tint', label: 'Tint', min: -1, max: 1, group: 'color' },
  { key: 'fade', label: 'Fade', min: 0, max: 1, group: 'effects' },
  { key: 'vignette', label: 'Vignette', min: -1, max: 1, group: 'effects' },
  { key: 'clarity', label: 'Clarity', min: -1, max: 1, group: 'effects' },
  { key: 'sharpen', label: 'Sharpen', min: 0, max: 1, group: 'effects' },
  { key: 'grain', label: 'Grain', min: 0, max: 1, group: 'effects' },
];
export const ADJUST_KEYS: AdjustKey[] = ADJUST_INFO.map((a) => a.key);
const ADJUST_SET = new Set<string>(ADJUST_KEYS);
export const isAdjustKey = (k: string): k is AdjustKey => ADJUST_SET.has(k);

export type RGB = [number, number, number];

/** Everything the grading pass needs: the Adjust values plus split toning, which only filters use. */
export interface GradeParams extends Record<AdjustKey, number> {
  /** Colour added to the darker tones and to the lighter tones. */
  shadowTint: RGB;
  highlightTint: RGB;
}

export const NEUTRAL_GRADE: GradeParams = {
  exposure: 0,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
  fade: 0,
  vignette: 0,
  sharpen: 0,
  grain: 0,
  vibrance: 0,
  whites: 0,
  blacks: 0,
  brilliance: 0,
  clarity: 0,
  shadowTint: [0, 0, 0],
  highlightTint: [0, 0, 0],
};

export type FilterCategory = 'Life' | 'Film' | 'Retro' | 'Mono' | 'Food' | 'Scenery' | 'Night';
export const FILTER_CATEGORIES: FilterCategory[] = ['Life', 'Film', 'Retro', 'Mono', 'Food', 'Scenery', 'Night'];

export interface FilterDef {
  id: string;
  name: string;
  category: FilterCategory;
  grade: Partial<GradeParams>;
}

const f = (id: string, name: string, category: FilterCategory, grade: Partial<GradeParams>): FilterDef => ({ id, name, category, grade });

/** Our own looks, each a recipe for the grading pass. */
export const FILTERS: FilterDef[] = [
  f('clear', 'Clear', 'Life', { contrast: 0.12, saturation: 0.1, highlights: -0.15, shadows: 0.15, sharpen: 0.25 }),
  f('bright', 'Bright', 'Life', { exposure: 0.18, shadows: 0.2, contrast: -0.05, saturation: 0.05 }),
  f('soft', 'Soft', 'Life', { contrast: -0.25, fade: 0.25, highlights: -0.2, saturation: -0.1 }),
  f('peach', 'Peach', 'Life', { temperature: 0.25, tint: 0.12, fade: 0.12, highlightTint: [0.06, 0.02, 0] }),
  f('honey', 'Honey', 'Life', { temperature: 0.38, saturation: 0.12, contrast: 0.08, shadowTint: [0.03, 0.015, -0.02] }),
  f('cool-day', 'Cool day', 'Life', { temperature: -0.3, exposure: 0.08, saturation: -0.05 }),
  f('rosy', 'Rosy', 'Life', { tint: 0.25, temperature: 0.1, highlights: -0.1, highlightTint: [0.05, 0, 0.03] }),

  f('teal-orange', 'Teal & amber', 'Film', { contrast: 0.2, saturation: 0.1, shadowTint: [-0.04, 0.03, 0.06], highlightTint: [0.07, 0.03, -0.04] }),
  f('golden-hour', 'Golden hour', 'Film', { temperature: 0.45, highlights: -0.15, contrast: 0.1, highlightTint: [0.06, 0.03, -0.03], vignette: 0.25 }),
  f('faded', 'Faded film', 'Film', { fade: 0.45, contrast: -0.15, saturation: -0.25, grain: 0.25, shadowTint: [0, 0.02, 0.04] }),
  f('moody', 'Moody', 'Film', { exposure: -0.15, contrast: 0.25, saturation: -0.3, shadowTint: [0, 0.02, 0.05], vignette: 0.4 }),
  f('matte', 'Matte', 'Film', { fade: 0.35, contrast: 0.08, highlights: -0.2, saturation: -0.08 }),
  f('cinema-green', 'Cinema green', 'Film', { tint: -0.2, contrast: 0.18, saturation: -0.15, shadowTint: [-0.02, 0.04, 0.01], fade: 0.1 }),
  f('epic', 'Epic', 'Film', { contrast: 0.35, saturation: -0.2, shadows: -0.15, highlightTint: [0.04, 0.02, -0.02], shadowTint: [-0.02, 0.01, 0.05], vignette: 0.35 }),

  f('instant', 'Instant', 'Retro', { fade: 0.3, temperature: 0.15, tint: -0.08, saturation: -0.1, highlightTint: [0.04, 0.04, -0.02], vignette: 0.3 }),
  f('seventies', 'Seventies', 'Retro', { temperature: 0.35, saturation: -0.2, fade: 0.3, shadowTint: [0.04, 0.02, -0.03], grain: 0.3 }),
  f('sepia', 'Sepia', 'Retro', { saturation: -1, shadowTint: [0.06, 0.02, -0.04], highlightTint: [0.08, 0.04, -0.04], fade: 0.15 }),
  f('postcard', 'Postcard', 'Retro', { saturation: 0.25, contrast: 0.15, fade: 0.2, temperature: 0.1, vignette: 0.45, grain: 0.15 }),
  f('tape', 'Tape', 'Retro', { saturation: 0.3, tint: 0.1, fade: 0.25, sharpen: 0, grain: 0.45, shadowTint: [0.02, -0.02, 0.06] }),
  f('lomo', 'Lomo', 'Retro', { contrast: 0.4, saturation: 0.35, vignette: 0.7, shadowTint: [-0.02, 0, 0.05] }),

  f('mono', 'Mono', 'Mono', { saturation: -1 }),
  f('noir', 'Noir', 'Mono', { saturation: -1, contrast: 0.45, shadows: -0.2, vignette: 0.45, grain: 0.2 }),
  f('silver', 'Silver', 'Mono', { saturation: -1, contrast: 0.15, highlights: 0.1, fade: 0.15, sharpen: 0.3 }),
  f('soft-mono', 'Soft mono', 'Mono', { saturation: -1, contrast: -0.25, fade: 0.3 }),
  f('blue-mono', 'Blue mono', 'Mono', { saturation: -1, shadowTint: [-0.02, 0.01, 0.07], highlightTint: [0, 0.02, 0.05] }),

  f('fresh', 'Fresh', 'Food', { saturation: 0.25, exposure: 0.1, contrast: 0.1, tint: -0.05, sharpen: 0.3 }),
  f('tasty', 'Tasty', 'Food', { temperature: 0.25, saturation: 0.3, contrast: 0.12, highlights: -0.1 }),
  f('crisp', 'Crisp', 'Food', { contrast: 0.2, sharpen: 0.55, shadows: 0.1, saturation: 0.1 }),

  f('vivid', 'Vivid', 'Scenery', { saturation: 0.45, contrast: 0.15, highlights: -0.15 }),
  f('forest', 'Forest', 'Scenery', { tint: -0.2, saturation: 0.2, shadows: 0.12, temperature: -0.05 }),
  f('ocean', 'Ocean', 'Scenery', { temperature: -0.35, saturation: 0.25, highlights: -0.1, shadowTint: [-0.02, 0.01, 0.05] }),
  f('sunset', 'Sunset', 'Scenery', { temperature: 0.5, tint: 0.15, saturation: 0.25, highlightTint: [0.06, 0.02, -0.02], vignette: 0.2 }),
  f('snow', 'Snow', 'Scenery', { exposure: 0.2, temperature: -0.25, saturation: -0.2, highlights: 0.1 }),

  f('neon-night', 'Neon night', 'Night', { saturation: 0.4, contrast: 0.25, tint: 0.2, shadowTint: [0.02, -0.02, 0.07] }),
  f('city-lights', 'City lights', 'Night', { temperature: -0.15, contrast: 0.3, highlights: 0.1, shadowTint: [-0.02, 0.02, 0.05], highlightTint: [0.05, 0.03, 0] }),
  f('midnight', 'Midnight', 'Night', { exposure: -0.25, temperature: -0.45, saturation: -0.2, contrast: 0.15, vignette: 0.5 }),
];

const BY_ID = new Map(FILTERS.map((x) => [x.id, x]));
export const filterById = (id: string | undefined): FilterDef | undefined => (id ? BY_ID.get(id) : undefined);
export const DEFAULT_FILTER_INTENSITY = 0.8;

export function fullGrade(g: Partial<GradeParams>): GradeParams {
  return { ...NEUTRAL_GRADE, ...g, shadowTint: g.shadowTint ?? [0, 0, 0], highlightTint: g.highlightTint ?? [0, 0, 0] };
}

/** True when the clip's own picture takes a filter and Adjust: video and pictures. Filter and adjustment layers grade what is below them. */
export const canGrade = (c: Clip): boolean => c.kind === 'video' || c.kind === 'image';

/** The Adjust value of one slider at clip-local time lt. */
export function adjustValue(c: Clip, key: AdjustKey, lt: number): number {
  const a = c.adjust?.[key];
  return a ? valueAt(a, lt) : 0;
}

/** What the grading pass should do for a clip at clip-local time lt, or null when the picture is left alone. */
export function gradeAt(
  c: Clip,
  lt: number,
  p?: Project,
): { filter: GradeParams | null; intensity: number; adjust: GradeParams; hsl: number[] | null; curves: Uint8Array | null; lut: GradeLut | null; light: GradeLight | null } | null {
  if (!canGrade(c) && c.kind !== 'filter' && c.kind !== 'adjust') return null;
  const def = filterById(c.filter?.id);
  const intensity = def && c.filter ? Math.max(0, Math.min(1, valueAt(c.filter.intensity, lt))) : 0;
  const adjust: GradeParams = { ...NEUTRAL_GRADE, shadowTint: [0, 0, 0], highlightTint: [0, 0, 0] };
  let any = false;
  for (const k of ADJUST_KEYS) {
    const v = adjustValue(c, k, lt);
    adjust[k] = v;
    if (Math.abs(v) > 1e-4) any = true;
  }
  const hsl = c.kind === 'filter' ? null : hslArray(c);
  const curves = c.kind === 'filter' ? null : curvesLut(c);
  const lut = c.kind === 'filter' ? null : gradeLut(c, p);
  const light = canGrade(c) ? relightOf(c) : null;
  if (!any && intensity <= 1e-4 && !hsl && !curves && !lut && !light) return null;
  return { filter: def && intensity > 1e-4 ? fullGrade(def.grade) : null, intensity, adjust, hsl, curves, lut, light };
}

function gradeLut(c: Clip, p?: Project): GradeLut | null {
  if (!c.lut || !p || c.lut.intensity <= 1e-4) return null;
  const l = lutById(p, c.lut.id);
  if (!l) return null;
  return { key: l.id, size: l.size, data: lutData(l), intensity: Math.min(1, c.lut.intensity) };
}

/** Puts a filter on a clip, keeping its intensity when it already had one. */
export function setFilter(c: Clip, id: string | null, intensity?: number): void {
  if (!id) {
    delete c.filter;
    return;
  }
  const keep = c.filter?.intensity;
  c.filter = { id, intensity: intensity !== undefined ? { value: intensity } : keep ?? { value: DEFAULT_FILTER_INTENSITY } };
}

/** Stores one Adjust slider, dropping it when it is back at 0 with no keyframes. */
export function setAdjust(c: Clip, key: AdjustKey, a: Animated): void {
  if (!a.keys?.length && Math.abs(a.value) < 1e-6) {
    if (c.adjust) {
      delete c.adjust[key];
      if (!Object.keys(c.adjust).length) delete c.adjust;
    }
    return;
  }
  c.adjust = { ...(c.adjust ?? {}), [key]: a };
}

export function resetAdjust(c: Clip): void {
  delete c.adjust;
}

export function hasAdjust(c: Clip): boolean {
  return !!c.adjust && Object.keys(c.adjust).length > 0;
}

/**
 * The new light and colour sliders on one pixel (0 to 1 per channel), the same sums the grading shader does after
 * shadows and before contrast (whites, blacks, brilliance) and after saturation (vibrance). Kept here so the
 * behaviour can be checked without a GPU.
 */
export function toneExtras(rgb: RGB, g: Pick<GradeParams, 'whites' | 'blacks' | 'brilliance' | 'vibrance'>): RGB {
  const luma = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const ss = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  let c: RGB = [...rgb];
  let l = Math.min(1, Math.max(0, luma(c)));
  // Whites stretch or pull in the brightest tones; blacks lift or deepen the darkest.
  const w = ss(0.55, 1, l);
  c = c.map((v) => v + v * g.whites * 0.35 * w) as RGB;
  const b = 1 - ss(0, 0.3, l);
  c = c.map((v) => v + g.blacks * 0.12 * b) as RGB;
  // Brilliance brightens the darker middle tones and holds the highlights back, for a lit-from-within look.
  l = Math.min(1, Math.max(0, luma(c)));
  const br = g.brilliance * (0.6 * l * (1 - l) * (1 - l) - 0.18 * ss(0.7, 1, l) * l);
  c = c.map((v) => v + br) as RGB;
  // Vibrance boosts the dull colours more than the strong ones, so skin and bright colours don't go too far.
  l = luma(c);
  const sat = Math.max(...c) - Math.min(...c);
  const k = 1 + g.vibrance * (1 - Math.min(1, sat * 1.5));
  return c.map((v) => Math.min(1, Math.max(0, l + (v - l) * k))) as RGB;
}
