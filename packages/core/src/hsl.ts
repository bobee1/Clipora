import type { Clip, HslAdjust, HslColor } from './types';

/**
 * HSL: hue, saturation and lightness for each of eight colour bands. A pixel's hue picks the two bands it sits
 * between and blends their settings, so neighbouring colours change smoothly; greys, near-black and near-white
 * are left alone. The grading shader runs the same sums, and hslApply below is the CPU copy used by tests.
 */
export const HSL_INFO: { id: HslColor; label: string; hue: number; swatch: string }[] = [
  { id: 'red', label: 'Red', hue: 0, swatch: '#e5484d' },
  { id: 'orange', label: 'Orange', hue: 30, swatch: '#f08c2e' },
  { id: 'yellow', label: 'Yellow', hue: 60, swatch: '#f1d43b' },
  { id: 'green', label: 'Green', hue: 120, swatch: '#46b85c' },
  { id: 'cyan', label: 'Cyan', hue: 180, swatch: '#3cc4d6' },
  { id: 'blue', label: 'Blue', hue: 240, swatch: '#3e6ae1' },
  { id: 'purple', label: 'Purple', hue: 280, swatch: '#8b55e0' },
  { id: 'magenta', label: 'Magenta', hue: 320, swatch: '#dc4fb5' },
];
export const HSL_COLORS: HslColor[] = HSL_INFO.map((x) => x.id);
const CENTRES = HSL_INFO.map((x) => x.hue);

/** How far the Hue slider turns a colour at its ends, in degrees. */
export const HSL_HUE_RANGE = 40;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** The weight of each of the eight bands for a hue in degrees. Two neighbours share each hue, and the weights add up to 1. */
export function hslWeights(hueDeg: number): number[] {
  const h = ((hueDeg % 360) + 360) % 360;
  const w = new Array(8).fill(0);
  for (let i = 0; i < 8; i++) {
    const a = CENTRES[i]!;
    const b = i === 7 ? 360 : CENTRES[i + 1]!;
    if (h >= a && h < b) {
      const t = (h - a) / (b - a);
      const s = t * t * (3 - 2 * t);
      w[i] = 1 - s;
      w[(i + 1) % 8] += s;
      break;
    }
  }
  return w;
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  const d = mx - mn;
  if (d < 1e-6) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1) + 1e-6);
  let h: number;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = ((h * 60) % 360 + 360) % 360;
  return [h, Math.min(1, s), l];
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return [r + m, g + m, b + m];
}

/** How strongly a pixel takes the HSL settings at all: none for greys, near-black and near-white. */
export function hslStrength(s: number, l: number): number {
  return smooth(0.03, 0.2, s) * smooth(0.0, 0.06, l) * (1 - smooth(0.94, 1.0, l));
}

/** The 24 numbers the shader takes (hue, saturation, lightness per band), or null when HSL changes nothing. */
export function hslArray(c: Pick<Clip, 'hsl'>): number[] | null {
  if (!c.hsl) return null;
  const out: number[] = [];
  let any = false;
  for (const id of HSL_COLORS) {
    const a = c.hsl[id];
    const v = a ? [a.h, a.s, a.l] : [0, 0, 0];
    if (v.some((x) => Math.abs(x) > 1e-4)) any = true;
    out.push(...v);
  }
  return any ? out : null;
}

/** One pixel through the HSL settings, the same sums as the shader. Values are 0..1. */
export function hslApply(rgb: [number, number, number], arr: number[]): [number, number, number] {
  const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  const k = hslStrength(s, l);
  if (k <= 0) return rgb;
  const w = hslWeights(h);
  let dh = 0, ds = 0, dl = 0;
  for (let i = 0; i < 8; i++) {
    dh += w[i]! * arr[i * 3]!;
    ds += w[i]! * arr[i * 3 + 1]!;
    dl += w[i]! * arr[i * 3 + 2]!;
  }
  dh *= k; ds *= k; dl *= k;
  const h2 = h + dh * HSL_HUE_RANGE;
  const s2 = clamp01(s * (1 + ds));
  const l2 = dl >= 0 ? l + (1 - l) * dl * 0.5 : l * (1 + dl * 0.5);
  const out = hslToRgb(h2, s2, clamp01(l2));
  return [clamp01(out[0]), clamp01(out[1]), clamp01(out[2])];
}

export const ZERO_HSL: HslAdjust = { h: 0, s: 0, l: 0 };

export function hslOf(c: Pick<Clip, 'hsl'>, color: HslColor): HslAdjust {
  return c.hsl?.[color] ?? ZERO_HSL;
}

/** Sets one value of one band, dropping the band, and the whole setting, once they are back at 0. */
export function setHsl(c: Clip, color: HslColor, part: keyof HslAdjust, v: number): void {
  const next = { ...hslOf(c, color), [part]: Math.max(-1, Math.min(1, v)) };
  const hsl = { ...(c.hsl ?? {}) };
  if (Math.abs(next.h) < 1e-6 && Math.abs(next.s) < 1e-6 && Math.abs(next.l) < 1e-6) delete hsl[color];
  else hsl[color] = next;
  if (Object.keys(hsl).length) c.hsl = hsl;
  else delete c.hsl;
}

/** Clears one band, or every band when none is named. */
export function resetHsl(c: Clip, color?: HslColor): void {
  if (!c.hsl) return;
  if (!color) {
    delete c.hsl;
    return;
  }
  const hsl = { ...c.hsl };
  delete hsl[color];
  if (Object.keys(hsl).length) c.hsl = hsl;
  else delete c.hsl;
}

export const hasHsl = (c: Pick<Clip, 'hsl'>, color?: HslColor): boolean =>
  color ? !!c.hsl?.[color] : !!c.hsl && Object.keys(c.hsl).length > 0;
