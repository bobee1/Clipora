/**
 * Fitting a song to a length: whole bars are cut out of the middle (or a run of bars is played twice) at downbeats, so
 * the song keeps its start and its own ending and the joins fall on the beat. The result is a few clips side by side
 * on the song's track, with short fades at each join.
 */
import { clipById, clipEnd, mainTrack, trackById } from './timeline';
import { clone, uid } from './time';
import type { Animated, Clip, Id, Project } from './types';

/** Regular beats: beat k is at phase + k * period seconds into the file. */
export interface BeatGrid {
  period: number;
  phase: number;
}

/** One stretch of the file, in seconds of the file. */
export interface FitPart {
  from: number;
  to: number;
}

export interface FitPlan {
  parts: FitPart[];
  /** Seconds the fitted song lasts. */
  length: number;
  /** Whole bars taken out (negative when bars were played again). */
  bars: number;
  /** Seconds of fade-out at the end, when the song had to stop a little before its own ending. */
  endFade: number;
}

/** Fade at each join, so no click is heard. */
export const JOIN_FADE = 0.03;
/** The shortest a fitted song may be. */
export const FIT_MIN = 2;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 0;
};

/**
 * A regular beat grid from detected beat times: the typical gap between beats (folded into 0.3 to 1.2 s), and the
 * phase that lines up best with the beats found.
 */
export function gridFromBeats(beats: number[]): BeatGrid | null {
  if (beats.length < 8) return null;
  const gaps: number[] = [];
  for (let i = 1; i < beats.length; i++) {
    const g = beats[i]! - beats[i - 1]!;
    if (g > 0.15 && g < 2.5) gaps.push(g);
  }
  if (gaps.length < 3) return null;
  let period = median(gaps);
  while (period < 0.3) period *= 2;
  while (period > 1.2) period /= 2;
  // Refine the period and find the phase by averaging each beat's offset from the grid, as an angle.
  let sx = 0;
  let sy = 0;
  for (const b of beats) {
    const a = (2 * Math.PI * b) / period;
    sx += Math.cos(a);
    sy += Math.sin(a);
  }
  // Beats that don't line up with one steady pulse are not a beat to cut on.
  if (Math.hypot(sx, sy) / beats.length < 0.6) return null;
  let phase = ((Math.atan2(sy, sx) / (2 * Math.PI)) * period + period) % period;
  if (phase > period - 1e-6) phase = 0;
  const near = beats.filter((b) => {
    const o = (((b - phase) % period) + period) % period;
    return Math.min(o, period - o) < period * 0.12;
  }).length;
  if (near < beats.length * 0.6) return null;
  return { period, phase };
}

/**
 * Plans the fit of a song (the part of the file from `start` to `end`) to `target` seconds. `bar` is seconds per bar
 * and `downbeat` one downbeat time; `seam(a, b)` scores how well the music at file time a joins on to file time b
 * (lower is better). The song keeps at least its first and last bars; with no room for that, it just ends early with
 * a fade.
 */
export function planFit(
  start: number,
  end: number,
  target: number,
  bar: number,
  downbeat: number,
  seam: (a: number, b: number) => number = () => 0,
): FitPlan {
  const dur = end - start;
  const T = Math.max(FIT_MIN, target);
  const fade = (len: number) => Math.min(2, Math.max(0.3, len * 0.1));
  if (Math.abs(dur - T) < 0.05) return { parts: [{ from: start, to: end }], length: dur, bars: 0, endFade: 0 };
  // Downbeats inside the song.
  const k0 = Math.ceil((start - downbeat) / bar - 1e-6);
  const downs: number[] = [];
  for (let k = k0; downbeat + k * bar < end - 1e-6; k++) downs.push(downbeat + k * bar);
  const plain = (len: number): FitPlan => ({ parts: [{ from: start, to: start + len }], length: len, bars: 0, endFade: fade(len) });
  if (downs.length < 4 || bar <= 0) return dur > T ? plain(T) : plain(dur);
  // Keep an opening and an ending of at least a bar (or 12% of the song) untouched.
  const keep = Math.max(bar, dur * 0.12);
  const shorten = dur > T;
  // Bars to take out (or put in): just enough that the song is at least as long as the target.
  const diff = shorten ? dur - T : T - dur;
  const n = shorten ? Math.floor(diff / bar + 1e-6) : Math.ceil(diff / bar - 1e-6);
  let best: { a: number; b: number; score: number } | null = null;
  if (n > 0) {
    const span = n * bar;
    for (const a of downs) {
      const b = shorten ? a + span : a - span;
      // Shorten: play start..a, then b..end. Lengthen: play start..a, then jump back to b (= a - span) and play to end.
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      if (lo < start + keep - 1e-6 || hi > end - keep + 1e-6) continue;
      // Joins nearer the middle of the song are a little better.
      const mid = Math.abs((a - start) / dur - 0.5) * 0.2;
      const score = seam(a, b) + mid;
      if (!best || score < best.score) best = { a, b, score };
    }
  }
  if (!best) {
    // No room to move whole bars: keep the song as is, ending early if it is too long.
    if (n === 0 && shorten) return plain(T);
    return dur > T ? plain(T) : plain(dur);
  }
  const parts: FitPart[] = [
    { from: start, to: best.a },
    { from: best.b, to: end },
  ];
  const len = parts.reduce((s, x) => s + x.to - x.from, 0);
  // Whatever is left over beyond the target (less than a bar when shortening) is faded out at the end.
  if (len > T + 0.05) {
    const over = len - T;
    parts[1] = { from: best.b, to: end - over };
    return { parts, length: T, bars: shorten ? n : -n, endFade: fade(T) };
  }
  return { parts, length: len, bars: shorten ? n : -n, endFade: 0 };
}

/** Shifts a volume curve so it keeps its timeline place in a part that starts `offset` seconds into the clip. */
function shiftVolume(v: Animated, offset: number, dur: number): Animated {
  if (!v.keys?.length) return { ...v };
  const keys = v.keys.map((k) => ({ ...k, t: +(k.t - offset).toFixed(6) })).filter((k) => k.t >= -1e-6 && k.t <= dur + 1e-6);
  return keys.length ? { ...v, keys } : { value: v.value };
}

/**
 * Lays the plan out on the timeline: the clip becomes its first part and the rest follow it on the same track, with
 * short fades at the joins and the end fade on the last part. Returns the ids of the parts, or null when the clip
 * can't take it (not a sound clip at normal speed, or the track has no room after it for a longer song).
 */
export function applyFit(p: Project, id: Id, plan: FitPlan): Id[] | null {
  const c = clipById(p, id);
  if (!c || (c.kind !== 'audio' && c.kind !== 'video') || !plan.parts.length) return null;
  if (trackById(p, c.trackId)?.locked) return null;
  if (c.kind === 'video' || c.speedCurve || Math.abs(c.speed - 1) > 1e-6 || c.trackId === mainTrack(p).id) return null;
  const end = c.start + plan.length;
  const blocker = p.clips.find((o) => o.id !== c.id && o.trackId === c.trackId && o.start >= clipEnd(c) - 1e-6 && o.start < end - 1e-6);
  if (blocker) return null;
  const ids: Id[] = [];
  const origFadeIn = c.fadeIn;
  const origFadeOut = c.fadeOut;
  const vol = c.volume;
  let at = c.start;
  plan.parts.forEach((part, i) => {
    const d = part.to - part.from;
    const x = i === 0 ? c : (clone(c) as Clip);
    if (i > 0) {
      x.id = uid('c');
      p.clips.push(x);
    }
    x.start = at;
    x.duration = d;
    x.inPoint = part.from;
    x.volume = shiftVolume(vol, at - c.start, d);
    const last = i === plan.parts.length - 1;
    x.fadeIn = i === 0 ? Math.min(origFadeIn, d) : JOIN_FADE;
    x.fadeOut = last ? Math.min(d, Math.max(origFadeOut, plan.endFade)) : JOIN_FADE;
    delete x.beats;
    delete x.autoBeats;
    ids.push(x.id);
    at += d;
  });
  return ids;
}

/** Seconds until the end of the main track's last clip from time t: what "fit to the video" aims at. */
export function videoLengthFrom(p: Project, t: number): number {
  const main = mainTrack(p);
  let end = 0;
  for (const c of p.clips) if (c.trackId === main.id) end = Math.max(end, clipEnd(c));
  return Math.max(0, end - t);
}
