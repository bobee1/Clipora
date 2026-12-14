import { getAnimated, setAnimated, setValue, type AnimatedProp, type Clip } from '@clipora/core';

/** Clip-local key time for timeline time t, on the frame grid, or null when t is outside the clip. */
export function keyTime(c: Clip, t: number, fps: number): number | null {
  const lt = t - c.start;
  if (lt < -1e-6 || lt > c.duration + 1e-6) return null;
  return Math.min(c.duration, Math.max(0, Math.round(lt * fps) / fps));
}

/**
 * Sets an animatable value as seen at timeline time t. When the property has keyframes this adds or updates the
 * key at t; otherwise it changes the constant value.
 */
export function setPropAt(c: Clip, prop: AnimatedProp, t: number, fps: number, v: number): void {
  const at = keyTime(c, t, fps) ?? Math.min(c.duration, Math.max(0, t - c.start));
  setAnimated(c, prop, setValue(getAnimated(c, prop), at, v));
}
