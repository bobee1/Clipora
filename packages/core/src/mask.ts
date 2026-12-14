import type { Animated, Clip } from './types';
import { valueAt } from './keyframes';

export type MaskShape = 'linear' | 'mirror' | 'circle' | 'rect' | 'heart' | 'star';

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
];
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
}

/** The mask at clip-local time lt, with values held to their ranges, or null when the clip has none. */
export function maskAt(c: Clip, lt: number): MaskState | null {
  const m = c.mask;
  if (!m || !canMask(c)) return null;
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
  };
}
