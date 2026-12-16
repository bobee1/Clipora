import type { Animated, Ease, Keyframe } from './types';
import { bezierOf, clampBezier, easeKey, splitBezier, type Bezier } from './curves';

const EPS = 1e-6;

export function ease(kind: Ease, x: number): number {
  const t = Math.min(1, Math.max(0, x));
  switch (kind) {
    case 'linear':
      return t;
    case 'easeIn':
      return t * t * t;
    case 'easeOut':
      return 1 - (1 - t) ** 3;
    case 'easeInOut':
      return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    case 'hold':
      return 0;
    case 'custom':
      return t;
  }
}

export function constant(value: number): Animated {
  return { value };
}

export function hasKeys(a: Animated): boolean {
  return !!a.keys && a.keys.length > 0;
}

/** Value at clip-local time t. */
export function valueAt(a: Animated, t: number): number {
  const keys = a.keys;
  if (!keys || keys.length === 0) return a.value;
  const first = keys[0]!;
  if (t <= first.t) return first.v;
  const last = keys[keys.length - 1]!;
  if (t >= last.t) return last.v;
  // binary search for the segment
  let lo = 0;
  let hi = keys.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (keys[mid]!.t <= t) lo = mid;
    else hi = mid;
  }
  const a0 = keys[lo]!;
  const a1 = keys[hi]!;
  const span = a1.t - a0.t;
  if (span <= EPS) return a1.v;
  return a0.v + (a1.v - a0.v) * easeKey(a0, (t - a0.t) / span);
}

/** Index of a key at time t (within tolerance), or -1. */
export function keyIndexAt(a: Animated, t: number, tol = 1 / 120): number {
  if (!a.keys) return -1;
  return a.keys.findIndex((k) => Math.abs(k.t - t) <= tol);
}

/** Returns a new Animated with a key set at t. Adding the first key turns the property into an animated one. */
export function setKey(a: Animated, t: number, v: number, easing: Ease = 'linear', tol = 1 / 120): Animated {
  const keys = (a.keys ?? []).map((k) => ({ ...k }));
  const i = keys.findIndex((k) => Math.abs(k.t - t) <= tol);
  if (i >= 0) keys[i] = { ...keys[i]!, v };
  else keys.push({ t, v, ease: easing });
  keys.sort((p, q) => p.t - q.t);
  return { value: v, keys };
}

export function removeKey(a: Animated, t: number, tol = 1 / 120): Animated {
  if (!a.keys) return a;
  const at = valueAt(a, t);
  const keys = a.keys.filter((k) => Math.abs(k.t - t) > tol);
  return keys.length ? { value: a.value, keys } : { value: at };
}

/** Sets the value at t: updates or adds a key when animated, otherwise changes the constant. */
export function setValue(a: Animated, t: number, v: number): Animated {
  if (!hasKeys(a)) return { value: v };
  return setKey(a, t, v);
}

export function setKeyEase(a: Animated, t: number, easing: Ease, tol = 1 / 120): Animated {
  if (!a.keys) return a;
  return {
    ...a,
    keys: a.keys.map((k) => {
      if (Math.abs(k.t - t) > tol) return k;
      const { curve: _drop, ...rest } = k;
      return easing === 'custom' ? { ...rest, ease: easing, curve: k.curve ?? [0, 0, 1, 1] } : { ...rest, ease: easing };
    }),
  };
}

/** Gives the key at t its own speed curve (see curves.ts). */
export function setKeyCurve(a: Animated, t: number, curve: readonly number[], tol = 1 / 120): Animated {
  if (!a.keys) return a;
  const c = clampBezier(curve);
  return { ...a, keys: a.keys.map((k) => (Math.abs(k.t - t) <= tol ? { ...k, ease: 'custom', curve: c } : k)) };
}

/** Gives every key the same ease (and curve, for 'custom'). */
export function setAllEase(a: Animated, easing: Ease, curve?: readonly number[]): Animated {
  if (!a.keys) return a;
  const c = easing === 'custom' ? clampBezier(curve ?? [0, 0, 1, 1]) : undefined;
  return {
    ...a,
    keys: a.keys.map((k) => {
      const { curve: _drop, ...rest } = k;
      return c ? { ...rest, ease: easing, curve: [...c] as Bezier } : { ...rest, ease: easing };
    }),
  };
}

/** Times of the previous and next keys around t, for jump buttons. */
export function neighbourKeys(a: Animated, t: number, tol = 1 / 120): { prev?: number; next?: number } {
  const out: { prev?: number; next?: number } = {};
  for (const k of a.keys ?? []) {
    if (k.t < t - tol) out.prev = k.t;
    else if (k.t > t + tol && out.next === undefined) out.next = k.t;
  }
  return out;
}

/**
 * Splits an animation at clip-local time t. The left half keeps keys before t, the right half keys after t,
 * shifted so its clip starts at 0. Both halves get a boundary key so motion is continuous across the cut.
 */
export function splitAnimated(a: Animated, t: number): [Animated, Animated] {
  if (!hasKeys(a)) return [{ value: a.value }, { value: a.value }];
  const keys = a.keys!;
  const v = valueAt(a, t);
  const prevIdx = keys.reduce((idx, k, i) => (k.t < t - EPS ? i : idx), -1);
  const prev = prevIdx >= 0 ? keys[prevIdx]! : undefined;
  const next = keys.find((k) => k.t > t + EPS);
  const left: Keyframe[] = keys.filter((k) => k.t < t - EPS).map((k) => ({ ...k }));
  const right: Keyframe[] = keys.filter((k) => k.t > t + EPS).map((k) => ({ ...k, t: k.t - t }));
  // A cut inside a move keeps its exact path: the curve is cut in two at the same point, each half rescaled.
  const b = prev && next ? bezierOf(prev) : null;
  if (prev && next && b && next.v !== prev.v) {
    const s = (t - prev.t) / (next.t - prev.t);
    const { left: lc, right: rc } = splitBezier(b, s);
    const asKey = (k: Keyframe, c: Bezier): Keyframe => {
      const { curve: _drop, ...rest } = k;
      return c[0] === 0 && c[1] === 0 && c[2] === 1 && c[3] === 1 ? { ...rest, ease: 'linear' } : { ...rest, ease: 'custom', curve: c };
    };
    left[left.length - 1] = asKey(left[left.length - 1]!, lc);
    left.push({ t, v, ease: 'linear' });
    right.unshift(asKey({ t: 0, v, ease: 'linear' }, rc));
  } else {
    const boundary: Keyframe = prev ? { ...prev, t, v } : { t, v, ease: 'linear' };
    left.push({ ...boundary });
    right.unshift({ ...boundary, t: 0 });
  }
  return [
    { value: a.value, keys: left },
    { value: a.value, keys: right },
  ];
}

/** Shifts keys when the clip's start is trimmed by delta seconds (positive = start moved later). */
export function shiftKeys(a: Animated, delta: number): Animated {
  if (!a.keys) return a;
  return { value: a.value, keys: a.keys.map((k) => ({ ...k, t: k.t - delta })) };
}

/** Scales key times, used when a clip's speed changes and its length on the timeline changes with it. */
export function scaleKeys(a: Animated, factor: number): Animated {
  if (!a.keys) return a;
  return { value: a.value, keys: a.keys.map((k) => ({ ...k, t: k.t * factor })) };
}

/** Adds a key at t holding the current value, or removes the key at t if there is one. */
export function toggleKey(a: Animated, t: number, tol = 1 / 120): Animated {
  if (keyIndexAt(a, t, tol) >= 0) return removeKey(a, t, tol);
  return setKey(a, t, valueAt(a, t), 'linear', tol);
}

/** The ease of the key at t, if there is one. */
export function easeAt(a: Animated, t: number, tol = 1 / 120): Ease | undefined {
  const i = keyIndexAt(a, t, tol);
  return i >= 0 ? a.keys![i]!.ease : undefined;
}

/** Moves the key at time `from` to time `to`, keeping its value and ease. Keys stay sorted; a key already at `to` is replaced. */
export function moveKey(a: Animated, from: number, to: number, tol = 1 / 120): Animated {
  if (!a.keys) return a;
  const i = keyIndexAt(a, from, tol);
  if (i < 0) return a;
  const moved = { ...a.keys[i]!, t: to };
  const keys = a.keys.filter((k, j) => j !== i && Math.abs(k.t - to) > tol).map((k) => ({ ...k }));
  keys.push(moved);
  keys.sort((p, q) => p.t - q.t);
  return { value: a.value, keys };
}
