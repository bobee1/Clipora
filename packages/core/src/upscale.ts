import type { Clip, ClipUpscale } from './types';

/**
 * Upscale: a sharper way to enlarge a video or photo that is smaller than where it is drawn, such as a 480p clip in a
 * 1080p project or a zoomed-in photo. Instead of the usual smooth stretch, the picture is enlarged with a Lanczos
 * filter that keeps edges crisp (held between its nearest pixels, so edges don't ring), then each edge is smoothed
 * along itself (which takes out the steps of the source pixel grid on curves) and sharpened across itself, held
 * between the two sides so it never gets a halo; flat areas and faint noise are left alone. It runs as GPU passes in the preview and the
 * export alike; a clip drawn at its own size or smaller is left as it is.
 */

export const UPSCALE_DEFAULT_SHARPNESS = 0.5;
/** Enlarging by less than this is left to the plain stretch: nothing to gain. */
export const UPSCALE_MIN_FACTOR = 1.05;
/** The largest side the passes draw at; a bigger target is drawn at this size and stretched the rest. */
export const UPSCALE_MAX_SIDE = 4096;
/** How far out, in source pixels, the sharpening pass looks for the mean it pushes away from. */
export const UPSCALE_REACH = 0.75;

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

export function setUpscale(c: Clip, on: boolean): boolean {
  if (c.kind !== 'video' && c.kind !== 'image') return false;
  if (!on) {
    if (!c.upscale) return false;
    delete c.upscale;
    return true;
  }
  if (c.upscale) return false;
  c.upscale = { sharpness: UPSCALE_DEFAULT_SHARPNESS };
  return true;
}

export function setUpscaleSharpness(c: Clip, v: number): boolean {
  if (!c.upscale) return false;
  c.upscale.sharpness = Math.round(clamp01(v) * 100) / 100;
  return true;
}

export function upscaleOf(c: Pick<Clip, 'upscale' | 'kind'>): { sharpness: number } | null {
  const u: ClipUpscale | undefined = c.upscale;
  if (!u || (c.kind !== 'video' && c.kind !== 'image')) return null;
  return { sharpness: clamp01(u.sharpness ?? UPSCALE_DEFAULT_SHARPNESS) };
}

/** How many times larger a picture is drawn than it is (the smaller of the two sides' ratios). */
export function upscaleFactor(srcW: number, srcH: number, outW: number, outH: number): number {
  if (!(srcW > 0 && srcH > 0 && outW > 0 && outH > 0)) return 0;
  return Math.min(outW / srcW, outH / srcH);
}

/** The size the passes draw at, or null when the picture isn't enlarged enough for them to help. */
export function upscaleTarget(srcW: number, srcH: number, outW: number, outH: number, maxSide = UPSCALE_MAX_SIDE): { w: number; h: number; factor: number } | null {
  const f = upscaleFactor(srcW, srcH, outW, outH);
  if (f < UPSCALE_MIN_FACTOR) return null;
  const cap = Math.min(1, maxSide / Math.max(outW, outH));
  return { w: Math.max(1, Math.round(outW * cap)), h: Math.max(1, Math.round(outH * cap)), factor: f };
}

/** The Lanczos kernel with two lobes, as the shader uses. */
export function lanczos2(x: number): number {
  const a = Math.abs(x);
  if (a < 1e-6) return 1;
  if (a >= 2) return 0;
  const px = Math.PI * a;
  return (2 * Math.sin(px) * Math.sin(px / 2)) / (px * px);
}

/**
 * Enlarges one row of values the way the first pass does along each side: Lanczos-weighted, then held between the
 * two nearest source values so an edge never overshoots. Used by the tests and as the reference for the shader.
 */
export function lanczosRow(src: ArrayLike<number>, outLen: number): number[] {
  const n = src.length;
  const out: number[] = [];
  const at = (i: number) => src[Math.max(0, Math.min(n - 1, i))]!;
  for (let o = 0; o < outLen; o++) {
    const x = ((o + 0.5) * n) / outLen - 0.5;
    const i0 = Math.floor(x);
    let s = 0, ws = 0;
    for (let k = -1; k <= 2; k++) {
      const w = lanczos2(x - (i0 + k));
      s += at(i0 + k) * w;
      ws += w;
    }
    const a = at(i0), b = at(i0 + 1);
    out.push(Math.max(Math.min(a, b), Math.min(Math.max(a, b), s / ws)));
  }
  return out;
}

/** How strongly the second pass pushes detail for a sharpness of 0 to 1. */
export const sharpenGain = (sharpness: number) => 0.6 + 3.4 * clamp01(sharpness);

/**
 * The second pass, for one value (0 to 1): the enlarged value is pushed away from the mean of samples about three quarters of a
 * source pixel around it, which steepens a soft edge, and then held between the lowest and highest of those samples,
 * so the edge gets steeper but never overshoots into a bright or dark halo. Tiny differences (faint noise) are let
 * through less.
 */
export function sharpenValue(c: number, around: ArrayLike<number>, sharpness: number): number {
  let sum = 0, mn = c, mx = c;
  for (let i = 0; i < around.length; i++) {
    const v = around[i]!;
    sum += v;
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  }
  const mean = sum / Math.max(1, around.length);
  const d = c - mean;
  const calm = Math.min(1, Math.abs(d) / 0.02);
  return Math.max(mn, Math.min(mx, c + sharpenGain(sharpness) * d * calm));
}

/** Both passes along one row: Lanczos, then the sharpening with samples UPSCALE_REACH source pixels out. */
export function upscaleRow(src: ArrayLike<number>, outLen: number, sharpness: number): number[] {
  const up = lanczosRow(src, outLen);
  const d = Math.max(1, Math.round((outLen / src.length) * UPSCALE_REACH));
  const at = (i: number) => up[Math.max(0, Math.min(outLen - 1, i))]!;
  return up.map((c, o) => sharpenValue(c, [at(o - d), at(o + d)], sharpness));
}
