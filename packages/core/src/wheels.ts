import type { Clip, Wheel, WheelId } from './types';

/**
 * Colour wheels: lift moves the shadows, gamma the midtones, gain the highlights and offset everything, each toward a
 * colour (the point on the wheel) and lighter or darker (its brightness). Each wheel works on red, green and blue on
 * their own, so all four fold into the same per-channel table as the colour curves.
 */
export const WHEELS: { id: WheelId; label: string; hint: string }[] = [
  { id: 'lift', label: 'Lift', hint: 'Shadows' },
  { id: 'gamma', label: 'Gamma', hint: 'Midtones' },
  { id: 'gain', label: 'Gain', hint: 'Highlights' },
  { id: 'offset', label: 'Offset', hint: 'Whole picture' },
];

/** How far each wheel can push at full strength. */
const REACH: Record<WheelId, number> = { lift: 0.5, gamma: 1, gain: 1, offset: 0.4 };

export function isNeutralWheel(w: Wheel | undefined): boolean {
  return !w || (Math.abs(w.x) < 1e-6 && Math.abs(w.y) < 1e-6 && Math.abs(w.l) < 1e-6);
}

export function hasWheels(c: Pick<Clip, 'wheels'>): boolean {
  return !!c.wheels && Object.values(c.wheels).some((w) => !isNeutralWheel(w));
}

/** A point kept inside the circle. */
export function clampWheelPoint(x: number, y: number): [number, number] {
  const r = Math.hypot(x, y);
  return r > 1 ? [x / r, y / r] : [x, y];
}

/**
 * The push a wheel gives each of red, green and blue: the wheel's colour with its grey taken out (so a colour push
 * alone doesn't change brightness), scaled by how far out the point is, plus the brightness.
 * Angle 0 is red, then round through yellow, green, cyan, blue and magenta, as on a colour wheel.
 */
export function wheelPush(w: Wheel): [number, number, number] {
  const sat = Math.min(1, Math.hypot(w.x, w.y));
  const hue = ((Math.atan2(w.y, w.x) / (2 * Math.PI)) % 1 + 1) % 1;
  const rgb = [5, 3, 1].map((n) => {
    const k = (n + hue * 6) % 6;
    return 1 - Math.max(0, Math.min(k, 4 - k, 1));
  }) as [number, number, number];
  // hue 0 gives (1, 0, 0); take out the mean so the push is a tint, not a brightening
  const mean = (rgb[0] + rgb[1] + rgb[2]) / 3;
  return rgb.map((v) => (v - mean) * sat + w.l) as [number, number, number];
}

/** One channel (0 red, 1 green, 2 blue) through all four wheels, in 0..1. */
export function wheelsAt(wheels: Clip['wheels'], ch: 0 | 1 | 2, x: number): number {
  if (!wheels) return x;
  const p = (id: WheelId) => (isNeutralWheel(wheels[id]) ? 0 : wheelPush(wheels[id]!)[ch] * REACH[id]);
  const lift = p('lift'), gamma = p('gamma'), gain = p('gain'), offset = p('offset');
  let v = x * (1 + gain) + lift * (1 - x);
  v = Math.max(0, Math.min(1, v));
  if (gamma) v = Math.pow(v, Math.pow(2, -gamma * 1.5));
  v += offset;
  return Math.max(0, Math.min(1, v));
}

export function setWheel(c: Clip, id: WheelId, w: Wheel): void {
  const [x, y] = clampWheelPoint(w.x, w.y);
  const next = { ...(c.wheels ?? {}), [id]: { x, y, l: Math.max(-1, Math.min(1, w.l)) } };
  if (isNeutralWheel(next[id])) delete next[id];
  if (Object.keys(next).length) c.wheels = next;
  else delete c.wheels;
}

export function resetWheels(c: Clip, id?: WheelId): void {
  if (!c.wheels) return;
  if (id) setWheel(c, id, { x: 0, y: 0, l: 0 });
  else delete c.wheels;
}
