/**
 * Scene detection: finds where a video cuts from one shot to the next, so a clip can be split there.
 * Each frame is reduced to a small colour histogram and a tiny grey picture. A cut changes both at once and much more
 * than the frames around it do; movement inside a shot changes the grey picture but keeps the colours, and a slow
 * camera move changes a little on every frame, which the comparison with the neighbouring frames sees past.
 */

/** A frame, reduced: a colour histogram (4 × 4 × 4 bins, summing to 1) and a grey picture of SIG_W × SIG_H. */
export interface FrameSig {
  hist: Float32Array;
  gray: Float32Array;
}

export const SIG_W = 32;
export const SIG_H = 18;

/** A frame's signature from RGBA pixels of any size (sampled to SIG_W × SIG_H for the grey picture). */
export function frameSignature(rgba: ArrayLike<number>, w: number, h: number): FrameSig {
  const hist = new Float32Array(64);
  const gray = new Float32Array(SIG_W * SIG_H);
  const cnt = new Float32Array(SIG_W * SIG_H);
  let n = 0;
  for (let y = 0; y < h; y++) {
    const gy = Math.min(SIG_H - 1, Math.floor((y * SIG_H) / h));
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = rgba[i]!, g = rgba[i + 1]!, b = rgba[i + 2]!;
      hist[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)]! += 1;
      const k = gy * SIG_W + Math.min(SIG_W - 1, Math.floor((x * SIG_W) / w));
      gray[k] = gray[k]! + (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      cnt[k] = cnt[k]! + 1;
      n++;
    }
  }
  for (let k = 0; k < 64; k++) hist[k] = hist[k]! / Math.max(1, n);
  for (let k = 0; k < gray.length; k++) gray[k] = cnt[k] ? gray[k]! / cnt[k]! : 0;
  return { hist, gray };
}

/** How different two frames look, 0 (the same) to 1 (nothing in common). */
export function frameDistance(a: FrameSig, b: FrameSig): number {
  let h = 0;
  for (let k = 0; k < 64; k++) h += Math.abs(a.hist[k]! - b.hist[k]!);
  h /= 2;
  let m = 0;
  for (let k = 0; k < a.gray.length; k++) m += Math.abs(a.gray[k]! - b.gray[k]!);
  m /= a.gray.length;
  return 0.6 * h + 0.4 * Math.min(1, m * 3);
}

export interface CutOptions {
  /** A change at least this big can be a cut. */
  threshold?: number;
  /** Cuts closer than this many steps keep only the stronger. */
  minGap?: number;
  /** Steps either side compared with, to tell a cut from steady movement. */
  window?: number;
}

function median(v: number[]): number {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[s.length >> 1]!;
}

/**
 * Where the cuts are in a run of changes between neighbouring frames: `d[i]` is the change from frame i to i+1.
 * Returns the indices i with a cut between frame i and i+1.
 */
export function findCuts(d: number[], o: CutOptions = {}): number[] {
  const th = o.threshold ?? 0.3;
  const gap = o.minGap ?? 4;
  const win = o.window ?? 6;
  const cand: number[] = [];
  for (let i = 0; i < d.length; i++) {
    const v = d[i]!;
    if (v < th) continue;
    const around: number[] = [];
    for (let j = Math.max(0, i - win); j <= Math.min(d.length - 1, i + win); j++) if (j !== i) around.push(d[j]!);
    // Clearly above what the neighbours change by, so steady movement or a slow fade isn't taken for a cut.
    if (v < median(around) * 2.5 + 0.08) continue;
    cand.push(i);
  }
  // Close together: keep the strongest.
  const out: number[] = [];
  for (const i of cand) {
    const last = out[out.length - 1];
    if (last !== undefined && i - last < gap) {
      if (d[i]! > d[last]!) out[out.length - 1] = i;
    } else out.push(i);
  }
  return out;
}
