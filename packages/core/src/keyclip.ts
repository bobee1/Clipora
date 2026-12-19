import { getAnimated, setAnimated, ANIMATED_PROPS } from './timeline';
import { isAdjustKey } from './grade';
import { isMaskKey } from './mask';
import type { AnimatedProp, Clip, Keyframe } from './types';

/**
 * Copying and pasting keyframes: a clip's keyframes (all of them, or those at chosen times) are copied with their
 * values and easing, timed from the first one copied. Pasting puts that first key at a chosen time on another clip
 * (or the same one), and the rest after it, as they were spaced. Keys that would land past the clip's end are left
 * out, and properties the clip can't use (a mask it doesn't have, sound on a clip without any) are skipped.
 */
export interface KeyClipboard {
  props: Partial<Record<AnimatedProp, Keyframe[]>>;
  /** From the first key copied to the last, in seconds. */
  span: number;
  /** How many keyframe times were copied (a time may hold keys of several properties). */
  times: number;
  /** The kind of clip it came from, for a word in the paste message. */
  from: Clip['kind'];
}

const TOL = 1 / 120;

/** Copies a clip's keyframes; with `times`, only the keys at those clip-local times. Null when there are none. */
export function copyKeys(c: Clip, times?: number[]): KeyClipboard | null {
  const pick = (t: number) => !times || times.some((x) => Math.abs(x - t) <= TOL);
  const found: { prop: AnimatedProp; k: Keyframe }[] = [];
  for (const prop of ANIMATED_PROPS) for (const k of getAnimated(c, prop).keys ?? []) if (pick(k.t)) found.push({ prop, k });
  if (!found.length) return null;
  const t0 = Math.min(...found.map((f) => f.k.t));
  const t1 = Math.max(...found.map((f) => f.k.t));
  const props: KeyClipboard['props'] = {};
  for (const { prop, k } of found) {
    const copy: Keyframe = { ...k, t: Math.round((k.t - t0) * 1e6) / 1e6 };
    if (k.curve) copy.curve = [...k.curve] as Keyframe['curve'];
    (props[prop] ??= []).push(copy);
  }
  const stamps = new Set(found.map((f) => Math.round(f.k.t / TOL)));
  return { props, span: t1 - t0, times: stamps.size, from: c.kind };
}

/** True when a clip can take keys of this property. */
export function takesProp(c: Clip, prop: AnimatedProp): boolean {
  const picture = c.kind === 'video' || c.kind === 'image' || c.kind === 'compound';
  if (prop === 'volume') return c.kind === 'audio' || c.kind === 'video' || c.kind === 'compound';
  if (prop === 'filter') return !!c.filter;
  if (isMaskKey(prop)) return !!c.mask;
  if (isAdjustKey(prop)) return picture || c.kind === 'adjust';
  // Position, size, turn and opacity: anything drawn.
  return c.kind !== 'audio' && c.kind !== 'filter' && c.kind !== 'adjust' && c.kind !== 'effect';
}

export interface PasteResult {
  /** Keyframe times placed, and properties pasted or skipped. */
  placed: number;
  props: AnimatedProp[];
  skipped: AnimatedProp[];
  /** Keyframe times that fell past the clip's end. */
  dropped: number;
}

/**
 * Pastes copied keyframes onto a clip with the first key at clip-local time `at`. A key already at a pasted time is
 * replaced; other keys stay.
 */
export function pasteKeys(c: Clip, cb: KeyClipboard, at: number): PasteResult {
  const start = Math.max(0, at);
  const placedTimes = new Set<number>();
  const droppedTimes = new Set<number>();
  const props: AnimatedProp[] = [];
  const skipped: AnimatedProp[] = [];
  for (const [prop, keys] of Object.entries(cb.props) as [AnimatedProp, Keyframe[]][]) {
    if (!takesProp(c, prop)) {
      skipped.push(prop);
      continue;
    }
    const a = getAnimated(c, prop);
    let list = [...(a.keys ?? [])];
    let any = false;
    for (const k of keys) {
      const t = Math.round((start + k.t) * 1e6) / 1e6;
      if (t > c.duration + TOL) {
        droppedTimes.add(Math.round(k.t / TOL));
        continue;
      }
      list = list.filter((x) => Math.abs(x.t - t) > TOL);
      const nk: Keyframe = { ...k, t: Math.min(t, c.duration) };
      if (k.curve) nk.curve = [...k.curve] as Keyframe['curve'];
      list.push(nk);
      placedTimes.add(Math.round(k.t / TOL));
      any = true;
    }
    if (!any) continue;
    list.sort((x, y) => x.t - y.t);
    setAnimated(c, prop, { value: a.value, keys: list });
    props.push(prop);
  }
  return { placed: placedTimes.size, props, skipped, dropped: droppedTimes.size };
}
