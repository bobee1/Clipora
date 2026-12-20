import type { Clip, Id } from './types';

/**
 * AI remove: brush over something in a photo or video and it is taken out, the gap filled from what is around it.
 * The brush marks are kept on the clip in shares of the whole source picture, so they stay put when the clip is
 * cropped, moved or resized. The filling itself is done on the device by a model and made into a copy of the photo,
 * or into the video's processed copy, which the clip then shows.
 */
export interface EraseStroke {
  /** The brush's path: x, y, x, y ... in shares of the whole source picture (0 to 1). */
  pts: number[];
  /** Brush width as a share of the source picture's shorter side. */
  size: number;
  /** A stroke that takes marks away again (the eraser), rather than adding to what is removed. */
  keep?: true;
}

export interface ClipErase {
  strokes: EraseStroke[];
  /** Video: the marks follow the object under them as it moves, rather than staying in one spot. */
  follow?: true;
  /** Video: the time in the source file of the frame the marks were drawn on. */
  at?: number;
  /**
   * Video, with follow: where the marked object is through the clip, found by following it from the frame the marks
   * were drawn on. Flat: time in the source file, then how far the marks' middle has moved across and down (shares of
   * the picture) and their size compared with the drawn frame. Missing until it has been worked out.
   */
  path?: number[];
}

/** For a photo: the file the cleaned copy was made from, and the marks the copy holds. */
export interface ClipErased {
  mediaId: Id;
  erase: ClipErase;
}

export const ERASE_DEFAULT_SIZE = 0.06;
export const ERASE_MIN_SIZE = 0.01;
export const ERASE_MAX_SIZE = 0.3;
/** At most this many points are kept per stroke; longer paths are thinned. */
const MAX_POINTS = 400;
/** At most this many strokes per clip. */
export const ERASE_MAX_STROKES = 60;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : isFinite(v) ? v : a);

export function canErase(c: Pick<Clip, 'kind'>): boolean {
  return c.kind === 'image' || c.kind === 'video';
}

/** The clip's marks, when it has any that remove something. */
export function eraseOf(c: Pick<Clip, 'erase'>): ClipErase | null {
  const e = c.erase;
  return e && e.strokes.some((s) => !s.keep && s.pts.length >= 2) ? e : null;
}

/** A stroke cleaned up: points inside the picture, thinned when very long, a sensible width. */
export function cleanStroke(s: EraseStroke): EraseStroke | null {
  const raw: number[] = [];
  for (let i = 0; i + 1 < s.pts.length; i += 2) {
    const x = s.pts[i]!;
    const y = s.pts[i + 1]!;
    if (!isFinite(x) || !isFinite(y)) continue;
    raw.push(Math.round(clamp(x, -0.2, 1.2) * 1e4) / 1e4, Math.round(clamp(y, -0.2, 1.2) * 1e4) / 1e4);
  }
  if (raw.length < 2) return null;
  let pts = raw;
  if (raw.length / 2 > MAX_POINTS) {
    const n = raw.length / 2;
    pts = [];
    for (let k = 0; k < MAX_POINTS; k++) {
      const i = Math.round((k * (n - 1)) / (MAX_POINTS - 1));
      pts.push(raw[2 * i]!, raw[2 * i + 1]!);
    }
  }
  const out: EraseStroke = { pts, size: Math.round(clamp(s.size, ERASE_MIN_SIZE, ERASE_MAX_SIZE) * 1e4) / 1e4 };
  if (s.keep) out.keep = true;
  return out;
}

/**
 * Adds a stroke. On a video, `at` is the time in the source file of the frame it was drawn on: with follow on, the
 * marks are then followed from that frame again (a stroke on another frame moves the starting frame there).
 */
export function addEraseStroke(c: Clip, s: EraseStroke, at?: number): boolean {
  if (!canErase(c)) return false;
  const st = cleanStroke(s);
  if (!st) return false;
  // An eraser stroke with nothing to take away does nothing.
  if (st.keep && !c.erase?.strokes.length) return false;
  let old = c.erase?.strokes ?? [];
  // On a followed object, the marks so far are first moved to where the object is on this frame, so they stay on it.
  if (c.kind === 'video' && at !== undefined && c.erase?.follow && c.erase.path?.length) {
    const mid = eraseBox(c.erase);
    const m = eraseMotionAt(c.erase, at);
    if (mid) old = old.map((o) => cleanStroke({ ...o, pts: o.pts.map((v, i) => (i % 2 ? mid.cy + m.dy + (v - mid.cy) * m.s : mid.cx + m.dx + (v - mid.cx) * m.s)), size: o.size * m.s })!);
  }
  const strokes = [...old, st].slice(-ERASE_MAX_STROKES);
  c.erase = withStrokes(c.erase, strokes, c.kind === 'video' ? at : undefined);
  return true;
}

/** New marks keep the follow setting; where the object is has to be found again. */
function withStrokes(prev: ClipErase | undefined, strokes: EraseStroke[], at?: number): ClipErase {
  const e: ClipErase = { strokes };
  if (prev?.follow) e.follow = true;
  const t = at ?? prev?.at;
  if (t !== undefined && isFinite(t)) e.at = Math.round(Math.max(0, t) * 1e4) / 1e4;
  return e;
}

export function undoEraseStroke(c: Clip): boolean {
  if (!c.erase?.strokes.length) return false;
  const strokes = c.erase.strokes.slice(0, -1);
  if (strokes.length) c.erase = withStrokes(c.erase, strokes);
  else delete c.erase;
  return true;
}

/** Video: whether the marks follow a moving object. Turning it on (or off) means it has to be followed again. */
export function setEraseFollow(c: Clip, on: boolean): boolean {
  if (c.kind !== 'video') return false;
  const cur = !!c.erase?.follow;
  if (cur === on) return false;
  const e: ClipErase = { ...(c.erase ?? { strokes: [] }) };
  delete e.path;
  if (on) e.follow = true;
  else delete e.follow;
  c.erase = e;
  return true;
}

/** Video with follow on: the object hasn't been followed yet for these marks. */
export function needsFollowing(e: ClipErase | null | undefined): boolean {
  return !!e?.follow && !(e.path && e.path.length >= 4);
}

export interface EraseMotion {
  dx: number;
  dy: number;
  s: number;
}

const STILL: EraseMotion = { dx: 0, dy: 0, s: 1 };

/** Where the marks are at a time in the source file: how far they have moved (shares) and their size. */
export function eraseMotionAt(e: ClipErase | null | undefined, t: number): EraseMotion {
  const p = e?.follow ? e.path : undefined;
  if (!p || p.length < 4) return STILL;
  const n = p.length / 4;
  if (t <= p[0]!) return { dx: p[1]!, dy: p[2]!, s: p[3]! };
  if (t >= p[4 * (n - 1)]!) return { dx: p[4 * (n - 1) + 1]!, dy: p[4 * (n - 1) + 2]!, s: p[4 * (n - 1) + 3]! };
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (p[4 * mid]! <= t) lo = mid;
    else hi = mid;
  }
  const t0 = p[4 * lo]!;
  const t1 = p[4 * hi]!;
  const f = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
  const at = (i: number, k: number) => p[4 * i + k]!;
  return { dx: at(lo, 1) + (at(hi, 1) - at(lo, 1)) * f, dy: at(lo, 2) + (at(hi, 2) - at(lo, 2)) * f, s: at(lo, 3) + (at(hi, 3) - at(lo, 3)) * f };
}

/** Builds the path from followed samples (time, middle across, middle down, size), sorted and rounded. */
export function erasePath(samples: { t: number; dx: number; dy: number; s: number }[]): number[] {
  const out: number[] = [];
  for (const q of [...samples].filter((q) => isFinite(q.t) && isFinite(q.dx) && isFinite(q.dy) && isFinite(q.s)).sort((a, b) => a.t - b.t)) {
    out.push(Math.round(q.t * 1e4) / 1e4, Math.round(q.dx * 1e5) / 1e5, Math.round(q.dy * 1e5) / 1e5, Math.round(clamp(q.s, 0.2, 5) * 1e4) / 1e4);
  }
  return out;
}

/**
 * The mask moved with the object: each pixel takes the drawn mask's value at the point that the motion carries onto
 * it, scaled about the middle of the marks. `c` is that middle in pixels.
 */
export function moveMask(base: Uint8Array, w: number, h: number, c: { x: number; y: number }, m: EraseMotion): Uint8Array {
  if (Math.abs(m.dx * w) < 0.25 && Math.abs(m.dy * h) < 0.25 && Math.abs(m.s - 1) < 1e-3) return base;
  const out = new Uint8Array(w * h);
  const b = maskBounds(base, w, h);
  if (!b) return out;
  const tx = m.dx * w;
  const ty = m.dy * h;
  // Where the marks' box lands, so only that part is looked at.
  const x0 = Math.max(0, Math.floor(c.x + tx + (b.x - c.x) * m.s) - 1);
  const x1 = Math.min(w - 1, Math.ceil(c.x + tx + (b.x + b.w - c.x) * m.s) + 1);
  const y0 = Math.max(0, Math.floor(c.y + ty + (b.y - c.y) * m.s) - 1);
  const y1 = Math.min(h - 1, Math.ceil(c.y + ty + (b.y + b.h - c.y) * m.s) + 1);
  for (let y = y0; y <= y1; y++) {
    const sy = Math.round(c.y + (y + 0.5 - c.y - ty) / m.s - 0.5);
    if (sy < 0 || sy >= h) continue;
    for (let x = x0; x <= x1; x++) {
      const sx = Math.round(c.x + (x + 0.5 - c.x - tx) / m.s - 0.5);
      if (sx >= 0 && sx < w && base[sy * w + sx]) out[y * w + x] = 255;
    }
  }
  return out;
}

/** The middle of the marks' box, in shares of the picture, and its size; null with nothing marked. */
export function eraseBox(e: ClipErase | null | undefined, w = 400, h = 400): { cx: number; cy: number; w: number; h: number } | null {
  if (!e) return null;
  const m = eraseMask(e, w, h);
  const b = maskBounds(m, w, h);
  return b ? { cx: (b.x + b.w / 2) / w, cy: (b.y + b.h / 2) / h, w: b.w / w, h: b.h / h } : null;
}

export function clearErase(c: Clip): boolean {
  if (!c.erase) return false;
  delete c.erase;
  return true;
}

/** What a copy depends on: the strokes, and with follow on, where the object was followed. */
function eraseSig(e: ClipErase): string {
  return JSON.stringify(e.follow ? [e.strokes, e.path ?? null] : e.strokes);
}

export function sameErase(a: ClipErase | null | undefined, b: ClipErase | null | undefined): boolean {
  const x = a && a.strokes.length ? a : null;
  const y = b && b.strokes.length ? b : null;
  if (!x || !y) return !x && !y;
  return eraseSig(x) === eraseSig(y);
}

/** A short name for a set of marks, for caching what was made from them. */
export function eraseKey(e: ClipErase | null | undefined): string {
  if (!e || !e.strokes.length) return '-';
  const s = eraseSig(e);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36) + '.' + e.strokes.length;
}

/**
 * The marks as a mask of w x h pixels: 255 where the picture is to be removed, 0 where it is kept. Strokes are drawn
 * in order, so an eraser stroke takes back what earlier strokes marked.
 */
export function eraseMask(e: ClipErase | null | undefined, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  if (!e) return out;
  const short = Math.min(w, h);
  for (const s of e.strokes) {
    const r = Math.max(0.75, (s.size * short) / 2);
    const v = s.keep ? 0 : 255;
    const n = s.pts.length / 2;
    for (let i = 0; i < n; i++) {
      const ax = s.pts[2 * i]! * w;
      const ay = s.pts[2 * i + 1]! * h;
      const j = Math.min(n - 1, i + 1);
      const bx = s.pts[2 * j]! * w;
      const by = s.pts[2 * j + 1]! * h;
      capsule(out, w, h, ax, ay, bx, by, r, v);
    }
  }
  return out;
}

/** Fills a round-ended line from a to b, r wide on each side. */
function capsule(out: Uint8Array, w: number, h: number, ax: number, ay: number, bx: number, by: number, r: number, v: number): void {
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r));
  const x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + r));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r));
  const y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + r));
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = ax + t * dx - px;
      const qy = ay + t * dy - py;
      if (qx * qx + qy * qy <= r2) out[y * w + x] = v;
    }
  }
}

/** Grows a mask by `r` pixels (a square max filter, rows then columns), so the fill covers edges and shadows. */
export function growMask(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r < 1) return m.slice();
  const a = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    // Two passes along the row: from the left and from the right.
    let near = -1e9;
    for (let x = 0; x < w; x++) {
      if (m[y * w + x]) near = x;
      if (x - near <= r) a[y * w + x] = 255;
    }
    near = 1e9;
    for (let x = w - 1; x >= 0; x--) {
      if (m[y * w + x]) near = x;
      if (near - x <= r) a[y * w + x] = 255;
    }
  }
  const b = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    let near = -1e9;
    for (let y = 0; y < h; y++) {
      if (a[y * w + x]) near = y;
      if (y - near <= r) b[y * w + x] = 255;
    }
    near = 1e9;
    for (let y = h - 1; y >= 0; y--) {
      if (a[y * w + x]) near = y;
      if (near - y <= r) b[y * w + x] = 255;
    }
  }
  return b;
}

/** The box round the marked pixels, or null when nothing is marked. */
export function maskBounds(m: Uint8Array, w: number, h: number): { x: number; y: number; w: number; h: number } | null {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!m[y * w + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Whether the photo shows what its marks ask for (nothing marked and no copy, or a copy made from these marks). */
export function erasedUpToDate(c: Pick<Clip, 'kind' | 'erase' | 'erased'>): boolean {
  if (c.kind !== 'image') return true;
  const want = eraseOf(c);
  if (!want) return !c.erased;
  return !!c.erased && sameErase(c.erased.erase, want);
}
