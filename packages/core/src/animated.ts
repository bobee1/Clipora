/**
 * Animated pictures: GIF, animated WebP and APNG files. They are imported as pictures (kind 'image') whose asset
 * carries `anim`, and play their frames on the timeline, looping by default. A clip's `inPoint` says how far into
 * the animation it starts, so the halves of a split picture carry on where the first left off.
 */
import type { Clip, MediaAsset } from './types';

/** Default length of a still picture placed on the timeline, in seconds. */
export const PICTURE_LENGTH = 4;

/** Slowest and fastest an animated picture can play. */
export const PIC_RATE_MIN = 0.25;
export const PIC_RATE_MAX = 4;

/** A browser shows a GIF frame of 10 ms or less for 100 ms; Clipora does the same so files play as they do there. */
export function frameDelay(seconds: number): number {
  return !isFinite(seconds) || seconds <= 0.011 ? 0.1 : seconds;
}

/** Start time of each frame from the frames' own lengths, and the length of one loop. */
export function frameTimes(delays: number[]): { times: number[]; duration: number } {
  const times: number[] = [];
  let t = 0;
  for (const d of delays) {
    times.push(t);
    t += frameDelay(d);
  }
  return { times, duration: t };
}

/** Length of a new clip of an animated picture: whole loops, close to a still picture's length. */
export function loopLength(duration: number): number {
  if (!(duration > 0)) return PICTURE_LENGTH;
  if (duration >= PICTURE_LENGTH) return duration;
  return Math.max(1, Math.round(PICTURE_LENGTH / duration)) * duration;
}

/** Length of a new clip made from this media. */
export function mediaClipLength(a: Pick<MediaAsset, 'kind' | 'duration' | 'anim'>): number {
  if (a.kind !== 'image') return a.duration;
  return a.anim ? loopLength(a.anim.duration) : PICTURE_LENGTH;
}

/** How fast the clip plays its animation. */
export function picRate(c: Clip): number {
  const r = c.picPlay?.rate ?? 1;
  return Math.min(PIC_RATE_MAX, Math.max(PIC_RATE_MIN, r));
}

/** Time inside the animation (0 to `duration`) shown at timeline time t. */
export function picTime(c: Clip, t: number, duration: number): number {
  if (!(duration > 0)) return 0;
  const at = (c.inPoint || 0) + (t - c.start) * picRate(c);
  if (c.picPlay?.once) return Math.min(duration - 1e-6, Math.max(0, at));
  return ((at % duration) + duration) % duration;
}

/** Index of the frame showing at time t, given each frame's start time in order. */
export function frameAt(times: ArrayLike<number>, t: number): number {
  let lo = 0;
  let hi = times.length - 1;
  if (hi < 0) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((times[mid] ?? 0) <= t + 1e-9) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Length that shows the animation exactly `loops` times at the clip's speed (once: one loop). */
export function fitToLoops(c: Clip, duration: number, loops = 1): number {
  return (duration * Math.max(1, Math.round(loops))) / picRate(c);
}
