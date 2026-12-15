/**
 * Motion between two frames, measured on small grey pictures.
 * Used by stabilize (how the whole picture moved), smooth slow motion (in-between frames) and motion blur.
 * Block matching, coarse to fine over a picture pyramid, with sub-pixel refinement and a median clean-up.
 */

/** A grey picture: brightness 0 to 1, row by row. */
export interface Gray {
  w: number;
  h: number;
  d: Float32Array;
}

/** Motion on a grid: block (i, j) at grid point (i·step + step/2, j·step + step/2) moved by (vx, vy) pixels. */
export interface FlowField {
  w: number;
  h: number;
  step: number;
  gw: number;
  gh: number;
  vx: Float32Array;
  vy: Float32Array;
  /** How much detail each block has (its brightness spread). Flat blocks say little about motion. */
  detail: Float32Array;
}

export function grayFromRgba(rgba: ArrayLike<number>, w: number, h: number): Gray {
  const d = new Float32Array(w * h);
  for (let i = 0, k = 0; k < d.length; i += 4, k++) d[k] = (0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!) / 255;
  return { w, h, d };
}

/** Half the size, each pixel the average of four. */
export function halve(g: Gray): Gray {
  const w = Math.max(1, g.w >> 1);
  const h = Math.max(1, g.h >> 1);
  const d = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = Math.min(g.w - 1, x * 2), x1 = Math.min(g.w - 1, x * 2 + 1);
      const y0 = Math.min(g.h - 1, y * 2), y1 = Math.min(g.h - 1, y * 2 + 1);
      d[y * w + x] = (g.d[y0 * g.w + x0]! + g.d[y0 * g.w + x1]! + g.d[y1 * g.w + x0]! + g.d[y1 * g.w + x1]!) / 4;
    }
  return { w, h, d };
}

function px(g: Gray, x: number, y: number): number {
  x = x < 0 ? 0 : x >= g.w ? g.w - 1 : x;
  y = y < 0 ? 0 : y >= g.h ? g.h - 1 : y;
  return g.d[y * g.w + x]!;
}

function sad(a: Gray, b: Gray, x0: number, y0: number, dx: number, dy: number, B: number, stop: number): number {
  let s = 0;
  const inside = x0 >= 0 && y0 >= 0 && x0 + B <= a.w && y0 + B <= a.h && x0 + dx >= 0 && y0 + dy >= 0 && x0 + dx + B <= b.w && y0 + dy + B <= b.h;
  for (let y = 0; y < B; y++) {
    if (inside) {
      let ia = (y0 + y) * a.w + x0;
      let ib = (y0 + dy + y) * b.w + x0 + dx;
      for (let x = 0; x < B; x++) s += Math.abs(a.d[ia++]! - b.d[ib++]!);
    } else for (let x = 0; x < B; x++) s += Math.abs(px(a, x0 + x, y0 + y) - px(b, x0 + dx + x, y0 + dy + y));
    if (s > stop) return s;
  }
  return s;
}

function sample(f: Float32Array, gw: number, gh: number, x: number, y: number): number {
  x = Math.max(0, Math.min(gw - 1, x));
  y = Math.max(0, Math.min(gh - 1, y));
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(gw - 1, x0 + 1), y1 = Math.min(gh - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  return (f[y0 * gw + x0]! * (1 - fx) + f[y0 * gw + x1]! * fx) * (1 - fy) + (f[y1 * gw + x0]! * (1 - fx) + f[y1 * gw + x1]! * fx) * fy;
}

function median9(v: number[]): number {
  v.sort((p, q) => p - q);
  return v[v.length >> 1]!;
}

/** Replaces each vector by the median of it and its neighbours, which removes lone wrong matches. */
function medianClean(vx: Float32Array, vy: Float32Array, gw: number, gh: number): void {
  const ox = vx.slice(), oy = vy.slice();
  const bx: number[] = [], by: number[] = [];
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      bx.length = by.length = 0;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const a = i + di, b = j + dj;
          if (a < 0 || b < 0 || a >= gw || b >= gh) continue;
          bx.push(ox[b * gw + a]!);
          by.push(oy[b * gw + a]!);
        }
      vx[j * gw + i] = median9(bx);
      vy[j * gw + i] = median9(by);
    }
}

export interface FlowOptions {
  /** Grid spacing and block size, in pixels of each level. */
  step?: number;
  /** Search reach around the guess at each level, in pixels. */
  radius?: number;
  /** Pyramid levels above the full size. */
  levels?: number;
}

/**
 * How each part of `a` moved to reach `b`: `b(p + v(p)) ≈ a(p)`.
 * Reaches about radius × 2^(levels+1) pixels of motion.
 */
export function blockFlow(a: Gray, b: Gray, o: FlowOptions = {}): FlowField {
  const S = o.step ?? 8;
  const R = o.radius ?? 3;
  const L = o.levels ?? 2;
  const pa: Gray[] = [a], pb: Gray[] = [b];
  for (let l = 1; l <= L; l++) {
    pa.push(halve(pa[l - 1]!));
    pb.push(halve(pb[l - 1]!));
  }
  let prev: { gw: number; gh: number; vx: Float32Array; vy: Float32Array } | null = null;
  let out: FlowField | null = null;
  for (let l = L; l >= 0; l--) {
    const A = pa[l]!, Bm = pb[l]!;
    const gw = Math.max(1, Math.ceil(A.w / S)), gh = Math.max(1, Math.ceil(A.h / S));
    const vx = new Float32Array(gw * gh), vy = new Float32Array(gw * gh), detail = new Float32Array(gw * gh);
    const lam = 0.0006 * S * S;
    const lamZero = 0.0009 * S * S;
    for (let j = 0; j < gh; j++)
      for (let i = 0; i < gw; i++) {
        const x0 = Math.min(A.w - S, i * S), y0 = Math.min(A.h - S, j * S);
        let gx = 0, gy = 0;
        if (prev) {
          // The coarser level's vector at this block's centre, doubled.
          const cx = (x0 + S / 2) / 2 / S - 0.5, cy = (y0 + S / 2) / 2 / S - 0.5;
          gx = Math.round(sample(prev.vx, prev.gw, prev.gh, cx, cy) * 2);
          gy = Math.round(sample(prev.vy, prev.gw, prev.gh, cx, cy) * 2);
        }
        // Detail: mean absolute difference from the block's average.
        let m = 0;
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) m += px(A, x0 + x, y0 + y);
        m /= S * S;
        let dv = 0;
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) dv += Math.abs(px(A, x0 + x, y0 + y) - m);
        detail[j * gw + i] = dv / (S * S);
        let best = Infinity, bx = gx, by = gy;
        // Search around the guess, and close to no motion: flat parts then stay still instead of copying a guess.
        const tryAt = (dx: number, dy: number) => {
          const pen = lam * (Math.abs(dx - gx) + Math.abs(dy - gy)) + lamZero * (Math.abs(dx) + Math.abs(dy));
          const c = sad(A, Bm, x0, y0, dx, dy, S, best - pen) + pen;
          if (c < best) {
            best = c;
            bx = dx;
            by = dy;
          }
        };
        for (let dy = gy - R; dy <= gy + R; dy++) for (let dx = gx - R; dx <= gx + R; dx++) tryAt(dx, dy);
        if (Math.abs(gx) > R + 1 || Math.abs(gy) > R + 1) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) tryAt(dx, dy);
        // Sub-pixel: fit a parabola through the best cost and its neighbours on each axis.
        const at = (dx: number, dy: number) => sad(A, Bm, x0, y0, dx, dy, S, Infinity);
        best = at(bx, by);
        const fit = (m1: number, c0: number, p1: number) => {
          const den = m1 - 2 * c0 + p1;
          return den > 1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (m1 - p1)) / den)) : 0;
        };
        vx[j * gw + i] = bx + fit(at(bx - 1, by), best, at(bx + 1, by));
        vy[j * gw + i] = by + fit(at(bx, by - 1), best, at(bx, by + 1));
      }
    // Clean-up: a vector that disagrees with its neighbours gives way to their median, unless it matches clearly
    // better (a small thing moving on its own, which a plain median would erase).
    const own = { vx: vx.slice(), vy: vy.slice() };
    medianClean(vx, vy, gw, gh);
    for (let j = 0; j < gh; j++)
      for (let i = 0; i < gw; i++) {
        const k = j * gw + i;
        const ox = own.vx[k]!, oy = own.vy[k]!;
        if (Math.abs(ox - vx[k]!) + Math.abs(oy - vy[k]!) < 1) continue;
        const x0 = Math.min(A.w - S, i * S), y0 = Math.min(A.h - S, j * S);
        const cOwn = sad(A, Bm, x0, y0, Math.round(ox), Math.round(oy), S, Infinity);
        const cMed = sad(A, Bm, x0, y0, Math.round(vx[k]!), Math.round(vy[k]!), S, Infinity);
        if (cOwn < cMed * 0.7 - 0.002 * S * S) {
          vx[k] = ox;
          vy[k] = oy;
        }
      }
    prev = { gw, gh, vx, vy };
    if (l === 0) out = { w: A.w, h: A.h, step: S, gw, gh, vx, vy, detail };
  }
  return out!;
}

/** How the whole picture moved: scale·rotation (a, b) and shift (tx, ty), about the picture's centre, in pixels. */
export interface Similarity {
  a: number;
  b: number;
  tx: number;
  ty: number;
}

/**
 * Fits one move, turn and zoom to a flow field, ignoring things that move on their own.
 * q = [a −b; b a]·p + t, with p measured from the picture's centre.
 */
export function fitSimilarity(f: FlowField): Similarity {
  const n = f.gw * f.gh;
  const P: [number, number, number, number, number][] = [];
  for (let j = 0; j < f.gh; j++)
    for (let i = 0; i < f.gw; i++) {
      const k = j * f.gw + i;
      const w = Math.min(1, f.detail[k]! / 0.02);
      if (w < 0.15) continue;
      const x = Math.min(f.w - f.step / 2, i * f.step + f.step / 2) - f.w / 2;
      const y = Math.min(f.h - f.step / 2, j * f.step + f.step / 2) - f.h / 2;
      P.push([x, y, x + f.vx[k]!, y + f.vy[k]!, w]);
    }
  if (P.length < Math.max(4, n * 0.05)) return { a: 1, b: 0, tx: 0, ty: 0 };
  let s: Similarity = { a: 1, b: 0, tx: 0, ty: 0 };
  let wts = P.map((p) => p[4]!);
  for (let it = 0; it < 4; it++) {
    let W = 0, mx = 0, my = 0, nx = 0, ny = 0;
    for (let k = 0; k < P.length; k++) {
      const w = wts[k]!;
      W += w;
      mx += w * P[k]![0]!;
      my += w * P[k]![1]!;
      nx += w * P[k]![2]!;
      ny += w * P[k]![3]!;
    }
    if (W <= 0) break;
    mx /= W; my /= W; nx /= W; ny /= W;
    let sxx = 0, sab = 0, sba = 0;
    for (let k = 0; k < P.length; k++) {
      const w = wts[k]!;
      const x = P[k]![0]! - mx, y = P[k]![1]! - my, u = P[k]![2]! - nx, v = P[k]![3]! - ny;
      sxx += w * (x * x + y * y);
      sab += w * (x * u + y * v);
      sba += w * (x * v - y * u);
    }
    const a = sxx > 1e-9 ? sab / sxx : 1, b = sxx > 1e-9 ? sba / sxx : 0;
    s = { a, b, tx: nx - (a * mx - b * my), ty: ny - (b * mx + a * my) };
    // Drop the blocks that disagree with the fit (something moving across the shot).
    const res = P.map((p) => Math.hypot(a * p[0]! - b * p[1]! + s.tx - p[2]!, b * p[0]! + a * p[1]! + s.ty - p[3]!));
    const med = [...res].sort((p, q) => p - q)[res.length >> 1]!;
    const cut = Math.max(0.75, med * 2.5);
    wts = P.map((p, k) => (res[k]! <= cut ? p[4]! : 0));
  }
  return s;
}
