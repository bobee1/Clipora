import type { Animated, Clip } from './types';
import { valueAt } from './keyframes';

export type MaskShape = 'linear' | 'mirror' | 'circle' | 'rect' | 'heart' | 'star' | 'pen';

/** A point of a drawn (pen) mask, in its box: -0.5 to 0.5 across its width and down its height. */
export interface PenPoint {
  x: number;
  y: number;
}

/** The mask values that can move over time. */
export type MaskKey = 'maskX' | 'maskY' | 'maskRotation' | 'maskWidth' | 'maskHeight' | 'maskFeather' | 'maskRound';
export const MASK_KEYS: MaskKey[] = ['maskX', 'maskY', 'maskRotation', 'maskWidth', 'maskHeight', 'maskFeather', 'maskRound'];
export const isMaskKey = (k: string): k is MaskKey => (MASK_KEYS as string[]).includes(k);

/**
 * A mask on a video or photo clip, in the clip's own frame so it moves, scales and turns with the clip.
 * x and y: the mask's centre, as a share of the clip's width and height from its middle.
 * width and height: as a share of the clip's shorter side (for mirror, height is the band's thickness).
 * feather: soft edge as a share of the shorter side (0 to 1). round: rectangle corner rounding (0 to 1).
 */
export interface ClipMask {
  shape: MaskShape;
  invert: boolean;
  maskX: Animated;
  maskY: Animated;
  maskRotation: Animated;
  maskWidth: Animated;
  maskHeight: Animated;
  maskFeather: Animated;
  maskRound: Animated;
  /**
   * For the pen shape: the corners of the shape drawn on the preview, in order, in the mask's box (so Mask X, Y,
   * width, height and rotation still move, size and turn it). Round smooths the corners into curves.
   */
  points?: PenPoint[];
}

export interface MaskDef {
  id: MaskShape;
  name: string;
  /** Shapes with a width and height; linear has neither, mirror has only a thickness. */
  sized: boolean;
}

export const MASKS: MaskDef[] = [
  { id: 'linear', name: 'Linear', sized: false },
  { id: 'mirror', name: 'Mirror', sized: false },
  { id: 'circle', name: 'Circle', sized: true },
  { id: 'rect', name: 'Rectangle', sized: true },
  { id: 'heart', name: 'Heart', sized: true },
  { id: 'star', name: 'Star', sized: true },
  { id: 'pen', name: 'Pen', sized: true },
];

/** The fewest points a drawn shape can have. */
export const PEN_MIN = 3;
export const maskById = (id: string | undefined): MaskDef | undefined => MASKS.find((m) => m.id === id);

export const canMask = (c: Clip): boolean => c.kind === 'video' || c.kind === 'image';

const DEFAULTS: Record<MaskKey, number> = {
  maskX: 0,
  maskY: 0,
  maskRotation: 0,
  maskWidth: 0.6,
  maskHeight: 0.6,
  maskFeather: 0,
  maskRound: 0,
};
export const maskDefault = (k: MaskKey): number => DEFAULTS[k];

/** A new mask of a shape, with sizes that suit it. */
export function newMask(shape: MaskShape): ClipMask {
  const v = (n: number): Animated => ({ value: n });
  const h = shape === 'mirror' ? 0.35 : shape === 'rect' ? 0.45 : 0.6;
  const w = shape === 'rect' ? 0.8 : 0.6;
  return {
    shape,
    invert: false,
    maskX: v(0),
    maskY: v(0),
    maskRotation: v(0),
    maskWidth: v(w),
    maskHeight: v(h),
    maskFeather: v(0),
    maskRound: v(0),
  };
}

/**
 * Sets the clip's mask shape. Switching between shapes keeps the position, angle and feather; None removes the mask.
 */
export function setMaskShape(c: Clip, shape: MaskShape | null): void {
  if (!shape) {
    delete c.mask;
    return;
  }
  if (c.mask?.shape === shape) return;
  const fresh = newMask(shape);
  if (c.mask) {
    fresh.maskX = c.mask.maskX;
    fresh.maskY = c.mask.maskY;
    fresh.maskRotation = c.mask.maskRotation;
    fresh.maskFeather = c.mask.maskFeather;
    fresh.invert = c.mask.invert;
    // Sized shapes keep their size when going from one to another.
    if (maskById(c.mask.shape)?.sized && maskById(shape)?.sized) {
      fresh.maskWidth = c.mask.maskWidth;
      fresh.maskHeight = c.mask.maskHeight;
    }
  }
  c.mask = fresh;
}

export interface MaskState {
  shape: MaskShape;
  invert: boolean;
  x: number;
  y: number;
  rotation: number;
  width: number;
  height: number;
  feather: number;
  round: number;
  points?: PenPoint[];
}

/** The mask at clip-local time lt, with values held to their ranges, or null when the clip has none. */
export function maskAt(c: Clip, lt: number): MaskState | null {
  const m = c.mask;
  if (!m || !canMask(c)) return null;
  // A pen mask with no shape drawn yet leaves the clip whole.
  if (m.shape === 'pen' && (m.points?.length ?? 0) < PEN_MIN) return null;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  return {
    shape: m.shape,
    invert: m.invert,
    x: valueAt(m.maskX, lt),
    y: valueAt(m.maskY, lt),
    rotation: valueAt(m.maskRotation, lt),
    width: clamp(valueAt(m.maskWidth, lt), 0.01, 5),
    height: clamp(valueAt(m.maskHeight, lt), 0.005, 5),
    feather: clamp(valueAt(m.maskFeather, lt), 0, 1),
    round: clamp(valueAt(m.maskRound, lt), 0, 1),
    ...(m.shape === 'pen' ? { points: m.points } : {}),
  };
}

/**
 * Turns the corners of a shape drawn on a clip into its pen mask. Points are in project pixels, in the clip's own
 * frame (from its middle, before it is turned), for a clip drawn W by H. The mask's box is the shape's bounds, so
 * the usual position and size settings work on it straight away.
 */
export function penFromPoints(c: Clip, pts: { x: number; y: number }[], W: number, H: number): boolean {
  if (!canMask(c) || pts.length < PEN_MIN) return false;
  const S = Math.min(W, H);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const bw = Math.max(x1 - x0, S * 0.02);
  const bh = Math.max(y1 - y0, S * 0.02);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const v = (n: number): Animated => ({ value: Math.round(n * 10000) / 10000 });
  const prev = c.mask;
  c.mask = {
    shape: 'pen',
    invert: prev?.invert ?? false,
    maskX: v(cx / W),
    maskY: v(cy / H),
    maskRotation: v(0),
    maskWidth: v(bw / S),
    maskHeight: v(bh / S),
    maskFeather: prev?.maskFeather ?? v(0),
    maskRound: prev?.shape === 'pen' ? prev.maskRound : v(0),
    points: pts.map((p) => ({ x: Math.round(((p.x - cx) / bw) * 10000) / 10000, y: Math.round(((p.y - cy) / bh) * 10000) / 10000 })),
  };
  return true;
}

/** Moves one corner of a pen mask, in its box (-0.5 to 0.5 is inside the box; it may go beyond). */
export function setPenPoint(c: Clip, i: number, p: PenPoint): boolean {
  const pts = c.mask?.shape === 'pen' ? c.mask.points : undefined;
  if (!pts || i < 0 || i >= pts.length) return false;
  c.mask = { ...c.mask!, points: pts.map((q, j) => (j === i ? { x: Math.round(p.x * 10000) / 10000, y: Math.round(p.y * 10000) / 10000 } : q)) };
  return true;
}

/** Takes a corner out of a pen mask, as long as the shape keeps at least PEN_MIN corners. */
export function removePenPoint(c: Clip, i: number): boolean {
  const pts = c.mask?.shape === 'pen' ? c.mask.points : undefined;
  if (!pts || pts.length <= PEN_MIN || i < 0 || i >= pts.length) return false;
  c.mask = { ...c.mask!, points: pts.filter((_, j) => j !== i) };
  return true;
}

/** Adds a corner halfway along the side after corner i. */
export function insertPenPoint(c: Clip, i: number): boolean {
  const pts = c.mask?.shape === 'pen' ? c.mask.points : undefined;
  if (!pts || i < 0 || i >= pts.length) return false;
  const a = pts[i]!;
  const b = pts[(i + 1) % pts.length]!;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  c.mask = { ...c.mask!, points: [...pts.slice(0, i + 1), mid, ...pts.slice(i + 1)] };
  return true;
}
