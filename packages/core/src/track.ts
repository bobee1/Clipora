/**
 * Motion tracking: follows a box around something in a video from frame to frame, so text, stickers or other clips
 * can be pinned to it. Works on small grey frames. The box's picture is sampled on a grid and matched by normalized
 * cross-correlation (so a change of light doesn't throw it), searched coarse to fine with sub-pixel refinement. Its size
 * is followed too, so the match stays true when something comes closer or goes away.
 */
import type { Gray } from './flow';
import type { Clip, Keyframe } from './types';

/** A box in grey-frame pixels: centre and size. */
export interface TrackBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

export interface TrackState {
  /** Grid points per side. */
  g: number;
  /** The first frame's picture in the box, zero mean and unit length. */
  first: Float32Array;
  /** What is matched now: a mix of the first picture and the latest match, so slow changes are followed without drifting. */
  tmpl: Float32Array;
  box: TrackBox;
  /** Size now compared with the first frame. */
  s: number;
}

export interface TrackStep {
  cx: number;
  cy: number;
  /** Size compared with the first frame. */
  s: number;
  /** Match quality, -1 to 1; below about 0.4 the object is probably hidden or lost, and the box stays put. */
  score: number;
}

function bilinear(g: Gray, x: number, y: number): number {
  x = x < 0 ? 0 : x > g.w - 1 ? g.w - 1 : x;
  y = y < 0 ? 0 : y > g.h - 1 ? g.h - 1 : y;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = x0 + 1 < g.w ? x0 + 1 : x0, y1 = y0 + 1 < g.h ? y0 + 1 : y0;
  const fx = x - x0, fy = y - y0;
  const r0 = g.d[y0 * g.w + x0]! * (1 - fx) + g.d[y0 * g.w + x1]! * fx;
  const r1 = g.d[y1 * g.w + x0]! * (1 - fx) + g.d[y1 * g.w + x1]! * fx;
  return r0 * (1 - fy) + r1 * fy;
}

/** The box's picture on a g × g grid, zero mean and unit length (all zeros when the box is flat). */
function patch(img: Gray, cx: number, cy: number, w: number, h: number, g: number, out = new Float32Array(g * g)): Float32Array {
  let m = 0;
  for (let j = 0, k = 0; j < g; j++) {
    const y = cy + ((j + 0.5) / g - 0.5) * h;
    for (let i = 0; i < g; i++, k++) {
      const v = bilinear(img, cx + ((i + 0.5) / g - 0.5) * w, y);
      out[k] = v;
      m += v;
    }
  }
  m /= g * g;
  let n = 0;
  for (let k = 0; k < out.length; k++) {
    out[k] = out[k]! - m;
    n += out[k]! * out[k]!;
  }
  n = Math.sqrt(n);
  if (n < 1e-6) out.fill(0);
  else for (let k = 0; k < out.length; k++) out[k] = out[k]! / n;
  return out;
}

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let k = 0; k < a.length; k++) s += a[k]! * b[k]!;
  return s;
}

function grid(box: TrackBox): number {
  // Enough points to see the detail in the box, without sampling finer than a pixel.
  return Math.max(8, Math.min(28, Math.round(Math.max(box.w, box.h))));
}

export function startTrack(img: Gray, box: TrackBox): TrackState {
  const g = grid(box);
  const first = patch(img, box.cx, box.cy, box.w, box.h, g);
  return { g, first, tmpl: first.slice(), box: { ...box }, s: 1 };
}

/** True when the first frame's box has enough detail to follow. */
export function trackable(st: TrackState): boolean {
  return st.first.some((v) => v !== 0);
}

export interface TrackOptions {
  /** How far it may move between frames, in pixels; defaults to most of the box's size. */
  reach?: number;
}

/** Finds the box in the next frame and moves the tracker on. */
export function trackNext(st: TrackState, img: Gray, o: TrackOptions = {}): TrackStep {
  const { g, box } = st;
  const buf = new Float32Array(g * g);
  const w = () => (box.w * st.s);
  const h = () => (box.h * st.s);
  const score = (cx: number, cy: number, s = st.s) => dot(patch(img, cx, cy, box.w * s, box.h * s, g, buf), st.tmpl);
  const size = Math.max(w(), h());
  const reach = o.reach ?? Math.max(6, Math.min(64, size * 0.75));
  // Coarse: a grid over the reach, no finer than the sample spacing.
  const spacing = Math.max(1, Math.min(w(), h()) / g);
  let step = Math.max(1, Math.min(spacing, reach / 10));
  let bx = box.cx, by = box.cy, best = score(bx, by);
  const n = Math.ceil(reach / step);
  for (let j = -n; j <= n; j++)
    for (let i = -n; i <= n; i++) {
      if (i * i + j * j > n * n + 1) continue;
      const x = box.cx + i * step, y = box.cy + j * step;
      const c = score(x, y);
      if (c > best) {
        best = c;
        bx = x;
        by = y;
      }
    }
  // Fine: halve the step around the best until a quarter pixel.
  const refine = () => {
    let st2 = step;
    while (st2 > 0.25) {
      st2 /= 2;
      let mx = bx, my = by;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          if (!i && !j) continue;
          const c = score(bx + i * st2, by + j * st2);
          if (c > best) {
            best = c;
            mx = bx + i * st2;
            my = by + j * st2;
          }
        }
      bx = mx;
      by = my;
    }
  };
  refine();
  // Size: compared with the first frame's picture, which is fixed, so the estimate can't creep. A parabola through
  // the match at slightly smaller, the same and slightly larger sizes gives the size between steps.
  let s = st.s;
  const sizeScore = (f: number) => dot(patch(img, bx, by, box.w * s * f, box.h * s * f, g, buf), st.first);
  for (let round = 0; round < 3; round++) {
    const d = 0.015;
    const lo = sizeScore(1 - d), mid = sizeScore(1), hi = sizeScore(1 + d);
    const den = lo - 2 * mid + hi;
    let shift = 0;
    if (den < -1e-6) shift = Math.max(-1, Math.min(1, (0.5 * (lo - hi)) / den));
    else if (hi > mid || lo > mid) shift = hi > lo ? 1 : -1;
    if (Math.abs(shift) < 0.05) break;
    s *= 1 + shift * d;
    // The box's centre may sit a little differently at the new size.
    best = score(bx, by, s);
    step = 1;
    const keep = st.s;
    st.s = s;
    refine();
    st.s = keep;
  }
  s = Math.max(0.2, Math.min(5, s));
  if (best < 0.4) return { cx: box.cx, cy: box.cy, s: st.s, score: best };
  box.cx = bx;
  box.cy = by;
  st.s = s;
  // Keep half of the first picture in what is matched, so the box can't wander off the object bit by bit.
  const cur = patch(img, bx, by, box.w * s, box.h * s, g);
  for (let k = 0; k < cur.length; k++) st.tmpl[k] = st.first[k]! * 0.5 + cur[k]! * 0.5;
  let nrm = Math.sqrt(dot(st.tmpl, st.tmpl));
  if (nrm < 1e-6) nrm = 1;
  for (let k = 0; k < cur.length; k++) st.tmpl[k] = st.tmpl[k]! / nrm;
  return { cx: bx, cy: by, s, score: best };
}

/**
 * Nudges the box to where it best matches the first frame's picture, within a small reach. Following an object over
 * many frames can creep a little (the matched picture changes with it); this pulls the box back onto the object as
 * it first looked, when that matches better. Used where the object keeps its shape, such as marks to remove.
 */
export function anchorToFirst(st: TrackState, img: Gray, reachShare = 0.12): TrackStep {
  const { g, box } = st;
  const w = box.w * st.s;
  const h = box.h * st.s;
  const buf = new Float32Array(g * g);
  const score = (x: number, y: number) => dot(patch(img, x, y, w, h, g, buf), st.first);
  const reach = Math.max(2, Math.max(w, h) * reachShare);
  let bx = box.cx;
  let by = box.cy;
  const here = score(bx, by);
  let best = here;
  let step = Math.max(0.5, reach / 6);
  for (let j = -6; j <= 6; j++)
    for (let i = -6; i <= 6; i++) {
      const c = score(box.cx + i * step, box.cy + j * step);
      if (c > best) {
        best = c;
        bx = box.cx + i * step;
        by = box.cy + j * step;
      }
    }
  while (step > 0.25) {
    step /= 2;
    let mx = bx;
    let my = by;
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const c = score(bx + i * step, by + j * step);
        if (c > best) {
          best = c;
          mx = bx + i * step;
          my = by + j * step;
        }
      }
    bx = mx;
    by = my;
  }
  if (best > here + 0.01 && best >= 0.4) {
    box.cx = bx;
    box.cy = by;
  }
  return { cx: box.cx, cy: box.cy, s: st.s, score: Math.max(best, here) };
}

// ---------------- from the tracked path to keyframes ----------------

/** The tracked clip's box at a moment, as the compositor places it, in project pixels. */
export interface PlacedBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number;
}

/**
 * Where a point of the source picture (shares 0 to 1 of the whole frame) lands on the canvas, given the clip's crop,
 * flips and its box there.
 */
export function sourceToCanvas(c: Pick<Clip, 'crop' | 'flipH' | 'flipV'>, b: PlacedBox, sx: number, sy: number): { x: number; y: number } {
  const cr = c.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  let u = (sx - cr.x) / cr.w - 0.5;
  let v = (sy - cr.y) / cr.h - 0.5;
  if (c.flipH) u = -u;
  if (c.flipV) v = -v;
  const lx = u * b.w, ly = v * b.h;
  const r = (b.rotation * Math.PI) / 180;
  return { x: b.cx + lx * Math.cos(r) - ly * Math.sin(r), y: b.cy + lx * Math.sin(r) + ly * Math.cos(r) };
}

/** The reverse of sourceToCanvas's crop and flips: a point in the clip's box (shares -0.5 to 0.5) to the source frame. */
export function boxToSource(c: Pick<Clip, 'crop' | 'flipH' | 'flipV'>, u: number, v: number): { x: number; y: number } {
  const cr = c.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  if (c.flipH) u = -u;
  if (c.flipV) v = -v;
  return { x: cr.x + (u + 0.5) * cr.w, y: cr.y + (v + 0.5) * cr.h };
}

/**
 * Fewest keys that keep a sampled path within `tol` of every sample (Ramer–Douglas–Peucker on time and value).
 * Keys are linear, so playback between them follows the straight line the check used.
 */
export function simplifyPath(ts: number[], vs: number[], tol: number): Keyframe[] {
  const n = ts.length;
  if (!n) return [];
  if (n === 1) return [{ t: ts[0]!, v: vs[0]!, ease: 'linear' }];
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = -1, at = -1;
    for (let i = a + 1; i < b; i++) {
      const f = (ts[i]! - ts[a]!) / Math.max(1e-9, ts[b]! - ts[a]!);
      const d = Math.abs(vs[i]! - (vs[a]! + (vs[b]! - vs[a]!) * f));
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tol && at > 0) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  const out: Keyframe[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push({ t: ts[i]!, v: vs[i]!, ease: 'linear' });
  return out;
}
