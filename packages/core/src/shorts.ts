/**
 * Long video to shorts: finds the liveliest moments of a long video (loud speech or sound, and movement) and joins
 * the best of them into short videos of a set length. Moments begin and end at a change of shot or a quiet point,
 * so words and actions are not cut in half.
 */

export const SHORT_LENGTHS = [15, 30, 60] as const;
export type ShortLength = (typeof SHORT_LENGTHS)[number];

/** Seconds between the measurements in `ShortSignals`. */
export const SHORT_STEP = 0.25;
/** Shortest and longest single moment, in seconds. */
export const MOMENT_MIN = 3;
export const MOMENT_MAX = 15;

export interface ShortSignals {
  /** Loudness of the sound in each step, in dB (very quiet is about -90). */
  loud: number[];
  /** How much the picture changes in each step, 0 and up. */
  motion: number[];
  /** Changes of shot, in seconds. */
  cuts: number[];
}

export interface ShortMoment {
  from: number;
  to: number;
  /** How lively the moment is, 0 to 1. */
  score: number;
}

export interface ShortPlan {
  /** The moments used, in the order they happen in the video. */
  pieces: ShortMoment[];
  /** Total length in seconds. */
  length: number;
  /** How lively the short is overall, 0 to 1. */
  score: number;
}

/** Where each value stands among the others, 0 (lowest) to 1 (highest); ties share a rank. */
export function ranks(xs: number[]): number[] {
  const n = xs.length;
  if (n === 0) return [];
  if (n === 1) return [0.5];
  const idx = xs.map((_, i) => i).sort((a, b) => xs[a]! - xs[b]!);
  const r = new Array<number>(n);
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && xs[idx[j + 1]!] === xs[idx[i]!]) j++;
    const v = (i + j) / 2 / (n - 1);
    for (let k = i; k <= j; k++) r[idx[k]!] = v;
    i = j + 1;
  }
  return r;
}

/** How lively each step is, 0 to 1: mostly how loud it is next to the rest of the video, and how much moves. */
export function livelinessOf(s: ShortSignals): number[] {
  const n = Math.max(s.loud.length, s.motion.length);
  const loud = Array.from({ length: n }, (_, i) => s.loud[i] ?? -90);
  const motion = Array.from({ length: n }, (_, i) => s.motion[i] ?? 0);
  const silent = loud.every((x) => x <= -80);
  const still = motion.every((x) => x <= 1e-6);
  const rl = ranks(loud), rm = ranks(motion);
  const wl = silent ? 0 : still ? 1 : 0.6;
  const raw = loud.map((_, i) => wl * rl[i]! + (1 - wl) * rm[i]!);
  // a little smoothing, so one loud bang does not make a moment
  return raw.map((_, i) => {
    let sum = 0, w = 0;
    for (let k = -2; k <= 2; k++) {
      const v = raw[i + k];
      if (v === undefined) continue;
      const kw = 3 - Math.abs(k);
      sum += v * kw;
      w += kw;
    }
    return sum / w;
  });
}

/**
 * Good places to start or end a moment, in seconds: every change of shot, and quiet points (the quietest step in
 * its second, among the quieter third of the video).
 */
export function cutPoints(s: ShortSignals, duration: number): number[] {
  const out = new Set<number>([0, duration]);
  for (const c of s.cuts) if (c > 0 && c < duration) out.add(c);
  const loud = s.loud;
  if (loud.length) {
    const sorted = [...loud].sort((a, b) => a - b);
    const low = sorted[Math.floor(sorted.length * 0.35)]!;
    const half = Math.round(0.5 / SHORT_STEP);
    for (let i = 0; i < loud.length; i++) {
      const v = loud[i]!;
      if (v > low) continue;
      let min = true;
      for (let k = Math.max(0, i - half); k <= Math.min(loud.length - 1, i + half); k++) if (loud[k]! < v || (loud[k] === v && k < i)) min = false;
      if (min) out.add(Math.min(duration, (i + 0.5) * SHORT_STEP));
    }
  }
  return [...out].sort((a, b) => a - b);
}

function scoreRange(live: number[], from: number, to: number): number {
  const a = Math.max(0, Math.floor(from / SHORT_STEP)), b = Math.min(live.length, Math.ceil(to / SHORT_STEP));
  const xs = live.slice(a, b).sort((x, y) => y - x);
  if (!xs.length) return 0;
  // the livelier half counts most, so a moment with a strong peak is not pulled down by its run-up
  const top = xs.slice(0, Math.max(1, Math.ceil(xs.length / 2)));
  return 0.7 * (top.reduce((s, x) => s + x, 0) / top.length) + 0.3 * (xs.reduce((s, x) => s + x, 0) / xs.length);
}

/**
 * The video cut into moments between good cut points, each MOMENT_MIN to MOMENT_MAX seconds where it can be, with
 * the dull run-up and run-out of a lively moment left out.
 */
export function findMoments(s: ShortSignals, duration: number): ShortMoment[] {
  const live = livelinessOf(s);
  const base = cutPoints(s, duration);
  const { edges, thr } = livelyEdges(live, base, duration);
  const isEdge = new Set(edges);
  const pts = [...new Set([...base, ...edges])].sort((a, b) => a - b);
  const quietAt = (t: number) => s.loud[Math.min(s.loud.length - 1, Math.max(0, Math.floor(t / SHORT_STEP)))] ?? 0;
  const out: ShortMoment[] = [];
  let from = 0;
  for (let i = 1; i < pts.length; i++) {
    const t = pts[i]!;
    const len = t - from;
    const isLast = i === pts.length - 1;
    // where the video turns lively or dull, a moment always ends, so lively parts don't start with dull run-up
    if (len < MOMENT_MIN && !isLast && !(isEdge.has(t) && len >= 1)) continue;
    if (len <= MOMENT_MAX) {
      if (len < MOMENT_MIN && out.length && out[out.length - 1]!.to - out[out.length - 1]!.from + len <= MOMENT_MAX) out[out.length - 1]!.to = t;
      else if (len > 0.5) out.push({ from, to: t, score: 0 });
      from = t;
      continue;
    }
    // too long: split at the cut points inside it, or at the quietest steps when there are none
    let at = from;
    while (t - at > MOMENT_MAX) {
      const inside = pts.filter((p) => p >= at + MOMENT_MIN && p <= at + MOMENT_MAX);
      let cut: number;
      if (inside.length) cut = inside.reduce((b, p) => (quietAt(p) < quietAt(b) ? p : b), inside[inside.length - 1]!);
      else {
        cut = at + MOMENT_MAX;
        for (let x = at + MOMENT_MIN; x <= at + MOMENT_MAX; x += SHORT_STEP) if (quietAt(x) < quietAt(cut)) cut = x;
      }
      if (t - cut < MOMENT_MIN) cut = t - MOMENT_MIN;
      out.push({ from: at, to: cut, score: 0 });
      at = cut;
    }
    out.push({ from: at, to: t, score: 0 });
    from = t;
  }
  for (const m of out) m.score = scoreRange(live, m.from, m.to);
  // one lively stretch stays one moment where it fits, rather than several pieces of it
  for (let i = 1; i < out.length; ) {
    const a = out[i - 1]!, b = out[i]!;
    if (thr !== null && !isEdge.has(b.from) && a.score >= thr && b.score >= thr && b.to - a.from <= MOMENT_MAX + 1e-9 && Math.abs(a.to - b.from) < 1e-9) {
      a.to = b.to;
      a.score = scoreRange(live, a.from, a.to);
      out.splice(i, 1);
    } else i++;
  }
  for (const m of out) {
    trimDull(m, live, pts);
    m.score = scoreRange(live, m.from, m.to);
  }
  return out;
}

/**
 * Where the video turns clearly lively or dull again (staying so for a second or more), each moved to a cut point
 * within 0.75 s where there is one. None when the video is about as lively all through.
 */
export function livelyEdges(live: number[], pts: number[], duration: number): { edges: number[]; thr: number | null } {
  if (live.length < 8) return { edges: [], thr: null };
  const sorted = [...live].sort((a, b) => a - b);
  const p25 = sorted[Math.floor(sorted.length * 0.25)]!, p90 = sorted[Math.floor(sorted.length * 0.9)]!;
  if (p90 - p25 < 0.25) return { edges: [], thr: null };
  const thr = (p25 + p90) / 2;
  const hold = Math.round(1 / SHORT_STEP);
  const edges: number[] = [];
  let state = live[0]! >= thr;
  for (let i = 1; i < live.length; i++) {
    if (live[i]! >= thr === state) continue;
    let keeps = true;
    for (let k = i; k < Math.min(live.length, i + hold); k++) if (live[k]! >= thr === state) keeps = false;
    if (!keeps) continue;
    state = !state;
    const t = i * SHORT_STEP;
    const near = pts.reduce((b, p) => (Math.abs(p - t) < Math.abs(b - t) ? p : b), Infinity);
    const at = Math.abs(near - t) <= 0.75 ? near : t;
    if (at > 0 && at < duration) edges.push(at);
  }
  return { edges, thr };
}

/**
 * Cuts the dull run-up and run-out off a moment whose lively part clearly stands out. The new ends are cut points
 * (a change of shot or a quiet point), so nothing is cut mid-word, and the moment keeps at least MOMENT_MIN seconds.
 */
function trimDull(m: ShortMoment, live: number[], pts: number[]): void {
  const a = Math.max(0, Math.floor(m.from / SHORT_STEP)), b = Math.min(live.length, Math.ceil(m.to / SHORT_STEP));
  if (b - a < 2) return;
  let lo = Infinity, hi = -Infinity;
  for (let i = a; i < b; i++) {
    lo = Math.min(lo, live[i]!);
    hi = Math.max(hi, live[i]!);
  }
  if (hi - lo < 0.3) return;
  const thr = lo + 0.5 * (hi - lo);
  let first = a, last = b - 1;
  while (first < b && live[first]! < thr) first++;
  while (last > first && live[last]! < thr) last--;
  const onset = first * SHORT_STEP, offset = (last + 1) * SHORT_STEP;
  const from = pts.filter((p) => p >= m.from - 1e-9 && p <= onset + 1e-9).pop() ?? m.from;
  const to = pts.find((p) => p >= offset - 1e-9 && p <= m.to + 1e-9) ?? m.to;
  if (to - from < MOMENT_MIN - 1e-9) return;
  m.from = from;
  m.to = to;
}

/**
 * The liveliest stretch of about `len` seconds inside a moment that starts at a cut point and ends at one (or at
 * exactly `len` when no cut point is near the end).
 */
function bestWindow(live: number[], loud: number[], pts: number[], m: ShortMoment, len: number): { from: number; to: number } {
  const sumOf = (f: number, t: number) => {
    let x = 0;
    for (let i = Math.round(f / SHORT_STEP); i < Math.min(live.length, Math.round(t / SHORT_STEP)); i++) x += live[i]!;
    return x;
  };
  const starts = [m.from, ...pts.filter((p) => p > m.from + 1e-9 && p <= m.to - Math.min(len, MOMENT_MIN))];
  let best = { from: m.from, to: Math.min(m.to, m.from + len) }, bestSum = -Infinity;
  for (const f of starts) {
    const hard = Math.min(m.to, f + len);
    const soonest = f + Math.max(MOMENT_MIN, len - 2);
    const ends = pts.filter((p) => p >= soonest - 1e-9 && p <= hard + 1e-9);
    let to = ends.length ? ends[ends.length - 1]! : hard;
    if (!ends.length) {
      // no cut point near the end: stop at the quietest step there instead
      for (let x = hard; x >= soonest - 1e-9; x -= SHORT_STEP) {
        const q = (t: number) => loud[Math.min(loud.length - 1, Math.max(0, Math.round(t / SHORT_STEP) - 1))] ?? 0;
        if (q(x) < q(to) - 1e-9) to = x;
      }
    }
    const sum = sumOf(f, to);
    if (sum > bestSum) {
      bestSum = sum;
      best = { from: f, to };
    }
  }
  return best;
}

export interface ShortOptions {
  length: number;
  /** How many shorts to make; fewer come back if the video has too little in it. */
  count: number;
}

const round = (x: number) => Math.round(x * 1000) / 1000;

/**
 * Plans up to `count` shorts of about `length` seconds each from the moments of a video, the liveliest first. No
 * moment is used twice, and a short never runs past its length (its last moment is cut down to its liveliest stretch).
 */
export function planShorts(s: ShortSignals, duration: number, o: ShortOptions): ShortPlan[] {
  if (duration < Math.min(o.length, 8) + 2) return [];
  const moments = findMoments(s, duration);
  const live = livelinessOf(s);
  const pts = cutPoints(s, duration);
  const used = new Set<ShortMoment>();
  const plans: ShortPlan[] = [];
  const target = Math.min(o.length, duration);
  for (let k = 0; k < o.count; k++) {
    const free = moments.filter((m) => !used.has(m)).sort((a, b) => b.score - a.score || a.from - b.from);
    const chosen: ShortMoment[] = [];
    let total = 0;
    for (const m of free) {
      if (total >= target * 0.92) break;
      const len = m.to - m.from;
      if (total + len <= target + 0.01) {
        chosen.push({ ...m });
        used.add(m);
        total += len;
      } else if (target - total >= MOMENT_MIN) {
        // shorten this one to fit, keeping its liveliest stretch
        const w = bestWindow(live, s.loud, pts, m, target - total);
        chosen.push({ from: w.from, to: w.to, score: scoreRange(live, w.from, w.to) });
        used.add(m);
        total += w.to - w.from;
      }
    }
    // A later short has to be worth watching: not much duller than the first, and not mostly empty.
    if (!chosen.length || total < Math.min(target * 0.6, duration * 0.5)) break;
    const score = chosen.reduce((a, m) => a + m.score * (m.to - m.from), 0) / total;
    if (plans.length && score < plans[0]!.score * 0.6) break;
    chosen.sort((a, b) => a.from - b.from);
    plans.push({ pieces: chosen.map((m) => ({ from: round(m.from), to: round(m.to), score: m.score })), length: round(total), score });
  }
  return plans;
}
