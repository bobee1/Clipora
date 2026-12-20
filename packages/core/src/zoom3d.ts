import type { Clip } from './types';

/**
 * 3D zoom: a photo moves as if a camera pushed in, pulled back or slid past the scene. A depth map of the photo
 * (found on the device) says how near each part is, and near parts grow and shift more than far ones, so the picture
 * gains depth. The clip's box stays the same; only the picture inside it moves.
 */
export type Zoom3dMoveId = 'push' | 'pull' | 'left' | 'right' | 'rise' | 'orbit';

export interface ClipZoom3d {
  move: Zoom3dMoveId;
  /** How strong the move is, 0 to 1. */
  strength: number;
  /** Smooth starts and ends gently; steady moves at one speed. Absent is smooth. */
  ease?: 'smooth' | 'steady';
  /** Set on the halves of a split clip: the part of the move this clip shows, from 0 to 1. */
  span?: [number, number];
}

export interface Zoom3dMove {
  id: Zoom3dMoveId;
  name: string;
}

export const ZOOM3D_MOVES: Zoom3dMove[] = [
  { id: 'push', name: 'Push in' },
  { id: 'pull', name: 'Pull out' },
  { id: 'left', name: 'Slide left' },
  { id: 'right', name: 'Slide right' },
  { id: 'rise', name: 'Rise' },
  { id: 'orbit', name: 'Orbit' },
];

export const ZOOM3D_DEFAULT_STRENGTH = 0.6;
/** At full strength, how much more the nearest part grows than the farthest (push and pull). */
export const ZOOM3D_MAX_ZOOM = 0.3;
/** At full strength, how far the nearest part slides past the farthest, as a fraction of the picture. */
export const ZOOM3D_MAX_SHIFT = 0.07;

/**
 * The camera at one moment: every point grows by `base + zoom * depth` about the middle and shifts by
 * `(shiftX, shiftY) * (depth - 0.5)`, where depth runs from 0 (far) to 1 (near). `base` is never below the size that
 * keeps the frame covered while the picture shifts.
 */
export interface Zoom3dCamera {
  base: number;
  zoom: number;
  shiftX: number;
  shiftY: number;
}

export const zoom3dMove = (id: string | undefined) => ZOOM3D_MOVES.find((m) => m.id === id);

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : isFinite(v) ? v : 0);

export function zoom3dOf(c: Pick<Clip, 'zoom3d' | 'kind'>): ClipZoom3d | null {
  const z = c.zoom3d;
  if (!z || c.kind !== 'image' || !zoom3dMove(z.move)) return null;
  if (clamp01(z.strength) <= 0.001) return null;
  return z;
}

function ease(kind: ClipZoom3d['ease'], p: number): number {
  const u = clamp01(p);
  return kind === 'steady' ? u : u * u * (3 - 2 * u);
}

/** The camera at a fraction p (0 to 1) of the clip. */
export function zoom3dCamera(z: ClipZoom3d, p: number): Zoom3dCamera {
  const [a, b] = z.span ?? [0, 1];
  const u = ease(z.ease, a + (b - a) * clamp01(p));
  const s = clamp01(z.strength);
  const Z = ZOOM3D_MAX_ZOOM * s;
  const D = ZOOM3D_MAX_SHIFT * s;
  let zoom = 0;
  let sx = 0;
  let sy = 0;
  switch (z.move) {
    case 'push':
      zoom = Z * u;
      break;
    case 'pull':
      zoom = Z * (1 - u);
      break;
    case 'left':
      zoom = Z * 0.35;
      sx = D * (1 - 2 * u);
      break;
    case 'right':
      zoom = Z * 0.35;
      sx = -D * (1 - 2 * u);
      break;
    case 'rise':
      zoom = Z * 0.35;
      sy = D * (1 - 2 * u);
      break;
    case 'orbit': {
      const a = u * Math.PI * 2;
      zoom = Z * 0.35;
      sx = D * Math.sin(a);
      sy = D * 0.5 * (1 - Math.cos(a));
      break;
    }
  }
  // Enough base size that a half-picture shift at either depth extreme never shows the edge.
  const base = 1 + Math.max(Math.abs(sx), Math.abs(sy)) + 0.01 * s;
  return { base, zoom, shiftX: sx, shiftY: sy };
}

/**
 * Where a point of the picture at (x, y) with depth d (0 far, 1 near) is drawn, in the same 0..1 coordinates of the
 * clip's box. The renderer does the opposite (which picture point lands on each pixel) by repeating `zoom3dSource`.
 */
export function zoom3dForward(cam: Zoom3dCamera, x: number, y: number, d: number): [number, number] {
  const k = cam.base + cam.zoom * d;
  return [0.5 + (x - 0.5) * k + cam.shiftX * (d - 0.5), 0.5 + (y - 0.5) * k + cam.shiftY * (d - 0.5)];
}

/** One step of finding the picture point shown at (px, py), given the depth at the current guess. */
export function zoom3dSource(cam: Zoom3dCamera, px: number, py: number, d: number): [number, number] {
  const k = cam.base + cam.zoom * d;
  return [0.5 + (px - 0.5 - cam.shiftX * (d - 0.5)) / k, 0.5 + (py - 0.5 - cam.shiftY * (d - 0.5)) / k];
}

/** True when the move does nothing visible at this strength (the clip is then drawn as usual). */
export function zoom3dIdle(z: ClipZoom3d | undefined): boolean {
  return !z || clamp01(z.strength) <= 0.001;
}

/**
 * Smooths a depth map for drawing: near parts are spread a few pixels over their edge (so the edge of a near object
 * moves with it instead of tearing) and the result is softened. `w` x `h` bytes, 255 nearest. Returns a new array.
 */
export function prepareDepth(src: Uint8Array, w: number, h: number, spread = 3, soften = 2): Uint8Array {
  const n = w * h;
  const a = new Uint8Array(n);
  const b = new Uint8Array(n);
  // Spread: a max filter, rows then columns.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (let i = Math.max(0, x - spread); i <= Math.min(w - 1, x + spread); i++) m = Math.max(m, src[y * w + i]!);
      a[y * w + x] = m;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (let j = Math.max(0, y - spread); j <= Math.min(h - 1, y + spread); j++) m = Math.max(m, a[j * w + x]!);
      b[y * w + x] = m;
    }
  }
  // Soften: a box blur, rows then columns.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      let c = 0;
      for (let i = Math.max(0, x - soften); i <= Math.min(w - 1, x + soften); i++) (s += b[y * w + i]!), c++;
      a[y * w + x] = Math.round(s / c);
    }
  }
  const out = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      let c = 0;
      for (let j = Math.max(0, y - soften); j <= Math.min(h - 1, y + soften); j++) (s += a[j * w + x]!), c++;
      out[y * w + x] = Math.round(s / c);
    }
  }
  return out;
}

/** The size a depth map is kept at: the picture's shape, its longer side at most `max` pixels. */
export function depthSize(w: number, h: number, max = 512): { w: number; h: number } {
  const s = Math.min(1, max / Math.max(1, w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** Turns 3D zoom on (or changes it) for a photo, or off with null. Pan and zoom is turned off: a photo has one move. */
export function setZoom3d(c: Clip, z: Partial<ClipZoom3d> | null): boolean {
  if (c.kind !== 'image') return false;
  if (!z) {
    if (!c.zoom3d) return false;
    delete c.zoom3d;
    return true;
  }
  const cur = c.zoom3d;
  const move = zoom3dMove(z.move ?? cur?.move)?.id ?? 'push';
  const strength = clamp01(z.strength ?? cur?.strength ?? ZOOM3D_DEFAULT_STRENGTH);
  const out: ClipZoom3d = { move, strength: Math.round(strength * 100) / 100 };
  const e = z.ease ?? cur?.ease;
  if (e === 'steady') out.ease = 'steady';
  // A new move starts over; a change of strength or speed keeps the part a split clip shows.
  if (cur?.span && move === cur.move) out.span = [cur.span[0], cur.span[1]];
  c.zoom3d = out;
  delete c.panZoom;
  return true;
}

/** The moves used one after another when every photo gets one, so neighbouring photos move differently. */
export const ZOOM3D_ROTATION: Zoom3dMoveId[] = ['push', 'left', 'pull', 'right', 'rise', 'push', 'orbit'];

/** Gives every photo (or the photos in `ids`) a 3D zoom, each a different move from the one before. */
export function zoom3dAllPhotos(p: { clips: Clip[] }, ids?: string[], strength?: number): number {
  const photos = p.clips.filter((c) => c.kind === 'image' && (!ids || ids.includes(c.id))).sort((a, b) => a.start - b.start || a.trackId.localeCompare(b.trackId));
  photos.forEach((c, i) => {
    delete c.zoom3d;
    setZoom3d(c, { move: ZOOM3D_ROTATION[i % ZOOM3D_ROTATION.length]!, strength });
  });
  return photos.length;
}
