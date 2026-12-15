/**
 * Remove background: a clip keeps only the people in its picture. The cut-out shape (the matte) is worked out per
 * source frame on the device and kept with the media; the clip holds only how the edge looks.
 */
import type { Clip } from './types';

export interface ClipCutout {
  /** How soft the edge is, 0 to 1. */
  feather: number;
  /** Moves the edge in (negative) or out (positive), -1 to 1. */
  edge: number;
  /** An outline around the cut-out: colour as #rrggbb and thickness in project pixels (short side 1080); 0 is off. */
  stroke: { color: string; width: number };
}

export const STROKE_COLORS = ['#ffffff', '#000000', '#ff4f73', '#ffd36e', '#3ccf91', '#3d8bff', '#b388ff'] as const;

/** Frames per second the matte is worked out at, for video. */
export const MATTE_FPS = 30;

export function newCutout(): ClipCutout {
  return { feather: 0.2, edge: 0, stroke: { color: '#ffffff', width: 0 } };
}

export function canCutout(c: Clip): boolean {
  return c.kind === 'video' || c.kind === 'image';
}

/** Turns remove background on or off; returns false when nothing changed. */
export function setCutout(c: Clip, on: boolean): boolean {
  if (!canCutout(c) || on === !!c.cutout) return false;
  if (on) c.cutout = newCutout();
  else delete c.cutout;
  return true;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Changes one setting, kept in range. */
export function setCutoutValue(c: Clip, key: 'feather' | 'edge' | 'strokeWidth', v: number): boolean {
  if (!c.cutout || !Number.isFinite(v)) return false;
  if (key === 'feather') c.cutout.feather = clamp(v, 0, 1);
  else if (key === 'edge') c.cutout.edge = clamp(v, -1, 1);
  else c.cutout.stroke = { ...c.cutout.stroke, width: clamp(v, 0, 60) };
  return true;
}

export function setStrokeColor(c: Clip, color: string): boolean {
  if (!c.cutout || !/^#[0-9a-f]{6}$/i.test(color)) return false;
  c.cutout.stroke = { ...c.cutout.stroke, color: color.toLowerCase() };
  return true;
}

/** The matte frame for a source time. Photos have one frame. */
export function matteIndex(sourceTime: number, isVideo: boolean): number {
  return isVideo ? Math.max(0, Math.round(sourceTime * MATTE_FPS)) : 0;
}

/** Matte frames a clip needs: from its in point to the end of the source it uses. */
export function matteRange(c: Clip, sourceEnd: number): [number, number] {
  if (c.kind !== 'video') return [0, 0];
  return [matteIndex(c.inPoint, true), matteIndex(sourceEnd, true)];
}

/**
 * How much of the matte's value is kept, as a lookup from 0..255 to 0..255: the edge setting moves the cut point and
 * the result is a smooth step around it, so a low-resolution matte still scales up without hard steps.
 */
export function matteCurve(edge: number): Uint8Array {
  const mid = clamp(0.5 - edge * 0.4, 0.05, 0.95);
  const half = 0.18;
  const out = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const x = clamp((i / 255 - (mid - half)) / (2 * half), 0, 1);
    out[i] = Math.round(255 * x * x * (3 - 2 * x));
  }
  return out;
}
