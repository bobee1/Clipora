import type { BlendMode, Clip, ClipKind, Project } from './types';

/**
 * Blend modes: how an overlay clip mixes with what is below it. Each mode works on the clip's whole finished picture
 * (outline, shadow and all), the way an editor's layer blend does, and the clip's opacity then fades the result.
 * The ids are the browser's own compositing names, so the preview and export use the browser's exact maths.
 */
export const BLEND_MODES: { id: BlendMode; label: string; group: 'normal' | 'darken' | 'lighten' | 'contrast' | 'compare' | 'colour'; hint: string }[] = [
  { id: 'normal', label: 'Normal', group: 'normal', hint: 'The clip covers what is below' },
  { id: 'darken', label: 'Darken', group: 'darken', hint: 'Keeps the darker of the two' },
  { id: 'multiply', label: 'Multiply', group: 'darken', hint: 'Darkens; white disappears' },
  { id: 'color-burn', label: 'Colour burn', group: 'darken', hint: 'Darkens with more contrast' },
  { id: 'lighten', label: 'Lighten', group: 'lighten', hint: 'Keeps the lighter of the two' },
  { id: 'screen', label: 'Screen', group: 'lighten', hint: 'Lightens; black disappears' },
  { id: 'color-dodge', label: 'Colour dodge', group: 'lighten', hint: 'Brightens with more contrast' },
  { id: 'lighter', label: 'Add', group: 'lighten', hint: 'Adds the light of both' },
  { id: 'overlay', label: 'Overlay', group: 'contrast', hint: 'Multiplies darks, screens lights of what is below' },
  { id: 'soft-light', label: 'Soft light', group: 'contrast', hint: 'A gentle overlay' },
  { id: 'hard-light', label: 'Hard light', group: 'contrast', hint: 'A strong overlay led by the clip' },
  { id: 'difference', label: 'Difference', group: 'compare', hint: 'How far apart the two are' },
  { id: 'exclusion', label: 'Exclusion', group: 'compare', hint: 'A softer difference' },
  { id: 'hue', label: 'Hue', group: 'colour', hint: 'The clip’s hue on what is below' },
  { id: 'saturation', label: 'Saturation', group: 'colour', hint: 'The clip’s saturation on what is below' },
  { id: 'color', label: 'Colour', group: 'colour', hint: 'The clip’s hue and saturation' },
  { id: 'luminosity', label: 'Luminosity', group: 'colour', hint: 'The clip’s brightness' },
];

const IDS = new Set(BLEND_MODES.map((m) => m.id));

export function isBlendMode(v: unknown): v is BlendMode {
  return typeof v === 'string' && IDS.has(v as BlendMode);
}

export function blendLabel(m: BlendMode | undefined): string {
  return BLEND_MODES.find((x) => x.id === (m ?? 'normal'))?.label ?? 'Normal';
}

/** Clip kinds that draw a picture of their own and so can blend. */
const BLENDS = new Set<ClipKind>(['video', 'image', 'text', 'sticker', 'color', 'compound', 'visualizer']);
export function canBlend(kind: ClipKind): boolean {
  return BLENDS.has(kind);
}

/** The clip's blend mode, or null when it simply covers what is below. */
export function blendOf(c: Pick<Clip, 'blend'>): Exclude<BlendMode, 'normal'> | null {
  return c.blend && c.blend !== 'normal' && IDS.has(c.blend) ? (c.blend as Exclude<BlendMode, 'normal'>) : null;
}

/** Sets the blend mode on these clips. Normal removes it. Returns how many clips changed. */
export function setBlend(p: Project, ids: string[], mode: BlendMode): number {
  let n = 0;
  for (const c of p.clips) {
    if (!ids.includes(c.id) || !canBlend(c.kind)) continue;
    if ((c.blend ?? 'normal') === mode) continue;
    if (mode === 'normal') delete c.blend;
    else c.blend = mode;
    n++;
  }
  return n;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** One colour channel (0 to 1) of the separable modes: b is below, s is the clip. As in the W3C compositing spec. */
export function blendChannel(mode: BlendMode, b: number, s: number): number {
  switch (mode) {
    case 'normal':
      return s;
    case 'multiply':
      return b * s;
    case 'screen':
      return b + s - b * s;
    case 'overlay':
      return blendChannel('hard-light', s, b);
    case 'darken':
      return Math.min(b, s);
    case 'lighten':
      return Math.max(b, s);
    case 'color-dodge':
      return b === 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s));
    case 'color-burn':
      return b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s);
    case 'hard-light':
      return s <= 0.5 ? b * 2 * s : blendChannel('screen', b, 2 * s - 1);
    case 'soft-light': {
      if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b);
      const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b);
      return b + (2 * s - 1) * (d - b);
    }
    case 'difference':
      return Math.abs(b - s);
    case 'exclusion':
      return b + s - 2 * b * s;
    case 'lighter':
      return clamp01(b + s);
    default:
      return s;
  }
}

type RGB = [number, number, number];
const lum = (c: RGB) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
function clipColor(c: RGB): RGB {
  const l = lum(c);
  const n = Math.min(...c);
  const x = Math.max(...c);
  let out = c.slice() as RGB;
  if (n < 0) out = out.map((v) => l + ((v - l) * l) / (l - n)) as RGB;
  if (x > 1) out = out.map((v) => l + ((v - l) * (1 - l)) / (x - l)) as RGB;
  return out;
}
function setLum(c: RGB, l: number): RGB {
  const d = l - lum(c);
  return clipColor([c[0] + d, c[1] + d, c[2] + d]);
}
const sat = (c: RGB) => Math.max(...c) - Math.min(...c);
function setSat(c: RGB, s: number): RGB {
  const [lo, mid, hi] = ([0, 1, 2] as const).slice().sort((a, b) => c[a] - c[b]) as [0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2];
  const out: RGB = [0, 0, 0];
  if (c[hi] > c[lo]) {
    out[mid] = ((c[mid] - c[lo]) * s) / (c[hi] - c[lo]);
    out[hi] = s;
  }
  return out;
}

/**
 * The colour (0 to 1 per channel) of an opaque clip pixel s blended onto an opaque pixel b below it, before opacity.
 * Opacity a then mixes it with b: b + (result - b) * a.
 */
export function blendPixel(mode: BlendMode, b: RGB, s: RGB): RGB {
  switch (mode) {
    case 'hue':
      return setLum(setSat(s, sat(b)), lum(b));
    case 'saturation':
      return setLum(setSat(b, sat(s)), lum(b));
    case 'color':
      return setLum(s, lum(b));
    case 'luminosity':
      return setLum(b, lum(s));
    default:
      return [blendChannel(mode, b[0], s[0]), blendChannel(mode, b[1], s[1]), blendChannel(mode, b[2], s[2])];
  }
}
