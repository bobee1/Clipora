/**
 * Video quality: noise reduction, flicker removal and enhance. They work on RGBA frames and are used when a clip's
 * processed copy is made, so playback stays as light as for any other clip.
 */

export interface ClipQuality {
  /** Noise reduction, 0 (off) to 100. */
  denoise: number;
  /** Evens out brightness that pulses from frame to frame. */
  deflicker: boolean;
  /** Sharper detail and a little more local contrast and colour. */
  enhance: boolean;
}

export const NO_QUALITY: ClipQuality = { denoise: 0, deflicker: false, enhance: false };

export function qualityOn(q: ClipQuality | undefined): q is ClipQuality {
  return !!q && (q.denoise > 0 || q.deflicker || q.enhance);
}

export function sameQuality(a: ClipQuality | undefined, b: ClipQuality | undefined): boolean {
  const x = qualityOn(a) ? a : undefined;
  const y = qualityOn(b) ? b : undefined;
  if (!x || !y) return !x && !y;
  return x.denoise === y.denoise && x.deflicker === y.deflicker && x.enhance === y.enhance;
}

/**
 * Motion-aware noise reduction across three frames. Each pixel is averaged with the same pixel in the frames before
 * and after, weighted by how alike they are, so still parts lose their grain and moving parts don't smear.
 * Then a light edge-keeping blur in the frame cleans what is left. `strength` is 0 to 100.
 */
export function denoiseFrame(prev: ArrayLike<number>, cur: ArrayLike<number>, next: ArrayLike<number>, w: number, h: number, strength: number, out: Uint8ClampedArray): void {
  const s = Math.max(0, Math.min(100, strength)) / 100;
  if (s <= 0) {
    for (let i = 0; i < out.length; i++) out[i] = cur[i]!;
    return;
  }
  // Differences under about sigma count as noise.
  const sigma = 6 + 26 * s;
  const inv = 1 / (sigma * sigma);
  // Weights by rounded difference, looked up instead of worked out for every pixel.
  const tw = new Float32Array(256);
  for (let d = 0; d < 256; d++) tw[d] = Math.exp(-d * d * inv) * s;
  const tmp = new Float32Array(w * h * 3);
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    const cr = cur[i]!, cg = cur[i + 1]!, cb = cur[i + 2]!;
    const dp = (Math.abs(prev[i]! - cr) + Math.abs(prev[i + 1]! - cg) + Math.abs(prev[i + 2]! - cb)) / 3;
    const dn = (Math.abs(next[i]! - cr) + Math.abs(next[i + 1]! - cg) + Math.abs(next[i + 2]! - cb)) / 3;
    const wp = tw[Math.round(dp)]!;
    const wn = tw[Math.round(dn)]!;
    const t = 1 / (1 + wp + wn);
    tmp[p * 3] = (cr + prev[i]! * wp + next[i]! * wn) * t;
    tmp[p * 3 + 1] = (cg + prev[i + 1]! * wp + next[i + 1]! * wn) * t;
    tmp[p * 3 + 2] = (cb + prev[i + 2]! * wp + next[i + 2]! * wn) * t;
  }
  // Edge-keeping 3x3 blur: neighbours count only when they are close in value.
  const ss = 3 + 14 * s;
  const sinv = 1 / (ss * ss);
  const sw8 = new Float32Array(256);
  for (let d = 0; d < 256; d++) sw8[d] = Math.exp(-d * d * sinv);
  const mix = 0.35 + 0.65 * s;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const r0 = tmp[p * 3]!, g0 = tmp[p * 3 + 1]!, b0 = tmp[p * 3 + 2]!;
      let sr = r0, sg = g0, sb = b0, sw = 1;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const q = (yy * w + xx) * 3;
          const d = (Math.abs(tmp[q]! - r0) + Math.abs(tmp[q + 1]! - g0) + Math.abs(tmp[q + 2]! - b0)) / 3;
          const ww = sw8[Math.min(255, Math.round(d))]!;
          sr += tmp[q]! * ww;
          sg += tmp[q + 1]! * ww;
          sb += tmp[q + 2]! * ww;
          sw += ww;
        }
      }
      const i = p * 4;
      out[i] = r0 + (sr / sw - r0) * mix;
      out[i + 1] = g0 + (sg / sw - g0) * mix;
      out[i + 2] = b0 + (sb / sw - b0) * mix;
      out[i + 3] = cur[i + 3]!;
    }
  }
}

/** The average brightness of a frame, 0 to 255. */
export function frameLuma(rgba: ArrayLike<number>): number {
  let s = 0;
  let n = 0;
  for (let i = 0; i < rgba.length; i += 16) {
    s += 0.2126 * rgba[i]! + 0.7152 * rgba[i + 1]! + 0.0722 * rgba[i + 2]!;
    n++;
  }
  return n ? s / n : 0;
}

/**
 * Flicker removal: a gain for each frame that brings its brightness to the average of the frames around it
 * (about half a second either way), so slow changes like a fade stay and quick pulses go.
 */
export function deflickerGains(lumas: number[], fps: number, seconds = 0.5): number[] {
  const r = Math.max(1, Math.round(fps * seconds));
  const n = lumas.length;
  // A tent-weighted average of the frames around: quick pulses cancel out, slow changes pass.
  return lumas.map((l, i) => {
    let sum = 0;
    let wsum = 0;
    for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) {
      const w = r + 1 - Math.abs(j - i);
      sum += lumas[j]! * w;
      wsum += w;
    }
    const smooth = sum / wsum;
    if (l < 2) return 1;
    return Math.max(0.75, Math.min(1.33, smooth / l));
  });
}

/** Multiplies a frame's colours by a gain, in place. */
export function applyGain(rgba: Uint8ClampedArray, gain: number): void {
  if (Math.abs(gain - 1) < 1e-3) return;
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = rgba[i]! * gain;
    rgba[i + 1] = rgba[i + 1]! * gain;
    rgba[i + 2] = rgba[i + 2]! * gain;
  }
}

/**
 * Enhance: an unsharp mask over a small radius (clearer detail), a gentle local contrast lift over a wider one,
 * and a touch more colour. Edges that are already hard are sharpened less, so they don't ring.
 */
export function enhanceFrame(rgba: Uint8ClampedArray, w: number, h: number, amount = 1): void {
  const n = w * h;
  const lum = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) lum[p] = 0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!;
  const small = boxBlur(lum, w, h, 1);
  const wide = boxBlur(lum, w, h, Math.max(4, Math.round(Math.min(w, h) / 60)));
  const sharp = 0.9 * amount;
  const local = 0.25 * amount;
  const sat = 1 + 0.12 * amount;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const l = lum[p]!;
    let d = l - small[p]!;
    // Hard edges get less, so they don't get halos.
    d *= 1 / (1 + Math.abs(d) / 40);
    const target = l + d * sharp + (l - wide[p]!) * local;
    const k = target - l;
    for (let c = 0; c < 3; c++) {
      const v = rgba[i + c]! + k;
      rgba[i + c] = l + k + (v - l - k) * sat;
    }
  }
}

/** A box blur of a single-channel picture, `r` pixels each way, edges clamped. */
export function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[row + Math.max(0, Math.min(w - 1, x))]!;
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc * k;
      acc += src[row + Math.min(w - 1, x + r + 1)]! - src[row + Math.max(0, x - r)]!;
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.max(0, Math.min(h - 1, y)) * w + x]!;
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc * k;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x]! - tmp[Math.max(0, y - r) * w + x]!;
    }
  }
  return out;
}
