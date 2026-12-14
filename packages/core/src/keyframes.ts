import type { Animated, Ease, Keyframe } from './types';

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
  return a0.v + (a1.v - a0.v) * ease(a0.ease, (t - a0.t) / span);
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
  return { ...a, keys: a.keys.map((k) => (Math.abs(k.t - t) <= tol ? { ...k, ease: easing } : k)) };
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
  const prev = [...keys].reverse().find((k) => k.t < t);
  const boundaryEase: Ease = prev ? prev.ease : 'linear';
  const left: Keyframe[] = keys.filter((k) => k.t < t - EPS).map((k) => ({ ...k }));
  const right: Keyframe[] = keys.filter((k) => k.t > t + EPS).map((k) => ({ ...k, t: k.t - t }));
  left.push({ t, v, ease: boundaryEase });
  right.unshift({ t: 0, v, ease: boundaryEase });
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
