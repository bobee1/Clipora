import type { Clip, Project } from './types';
import { clipEnd, sourceTime } from './timeline';

/**
 * Auto ducking: a clip set to duck (usually music) is turned down while other clips are speaking, and comes back up
 * when they stop. The editor reads where each other clip has sound (its activity, from the waveform), and builds a
 * gain curve for the ducking clip that eases down a little before speech starts and rises gently after it ends.
 */
export const DUCK_HOP = 0.02;
export const DUCK_MIN_DB = 3;
export const DUCK_MAX_DB = 30;
export const DEFAULT_DUCK_DB = 12;
/** Seconds the music starts going down before speech, and takes to come back after it. */
export const DUCK_ATTACK = 0.15;
export const DUCK_RELEASE = 0.6;
/** Pauses shorter than this inside speech keep the music down. */
export const DUCK_HOLD = 0.35;

/** Where a sound has something in it, in steps of `hop` seconds of source time. */
export interface Activity {
  hop: number;
  on: Uint8Array;
}

/**
 * Finds the parts of a sound with something in it: steps louder than a gate set from the sound's own quiet floor,
 * so a hiss under a voice doesn't count but the voice does. Very short blips are left out.
 */
export function soundActivity(samples: Float32Array, sampleRate: number, hop = DUCK_HOP): Activity {
  const size = Math.max(1, Math.round(hop * sampleRate));
  const n = Math.max(1, Math.ceil(samples.length / size));
  const rms = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const a = i * size;
    const b = Math.min(samples.length, a + size);
    for (let j = a; j < b; j++) s += samples[j]! * samples[j]!;
    rms[i] = Math.sqrt(s / Math.max(1, b - a));
  }
  const sorted = Float32Array.from(rms).sort();
  const floor = sorted[Math.floor(n * 0.1)] ?? 0;
  const peak = sorted[Math.floor(n * 0.98)] ?? 0;
  // Over 4x the floor (12 dB), at least -40 dBFS, and within 30 dB of the loud parts. A sound with no quiet floor
  // (steady music, a voice over loud room tone) would put that gate above everything, so the floor's share is
  // capped at 14 dB under the loud parts.
  const gate = Math.max(0.01, Math.min(floor * 4, peak * 0.2), peak * 0.03);
  const on = new Uint8Array(n);
  for (let i = 0; i < n; i++) on[i] = rms[i]! > gate ? 1 : 0;
  // Drop blips shorter than 60 ms.
  const minRun = Math.max(1, Math.round(0.06 / hop));
  for (let i = 0; i < n; ) {
    if (!on[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < n && on[j]) j++;
    if (j - i < minRun) on.fill(0, i, j);
    i = j;
  }
  return { hop, on };
}

export function activityAt(a: Activity, s: number): boolean {
  const i = Math.floor(s / a.hop);
  return i >= 0 && i < a.on.length && a.on[i] === 1;
}

export const duckFloor = (db: number) => Math.pow(10, -Math.max(0, db) / 20);

export function setDuck(c: Clip, db: number | null): void {
  if (db === null) {
    delete c.duck;
    return;
  }
  c.duck = { db: Math.max(DUCK_MIN_DB, Math.min(DUCK_MAX_DB, Math.round(db))) };
}

/** The clips a ducking clip listens to: sound clips that play and don't duck themselves. */
export function duckTriggers(p: Project, c: Clip, isTrigger: (t: Clip) => boolean = () => true): Clip[] {
  const muted = new Set(p.tracks.filter((t) => t.muted).map((t) => t.id));
  return p.clips.filter(
    (t) =>
      t.id !== c.id &&
      (t.kind === 'audio' || t.kind === 'video') &&
      !t.duck &&
      !t.muted &&
      !muted.has(t.trackId) &&
      t.start < clipEnd(c) &&
      clipEnd(t) > c.start &&
      isTrigger(t),
  );
}

/** True at timeline time T when any trigger clip has sound there. */
function speakingAt(triggers: { c: Clip; a: Activity }[], T: number): boolean {
  for (const { c, a } of triggers) {
    if (T < c.start || T >= clipEnd(c)) continue;
    if (activityAt(a, sourceTime(c, T))) return true;
  }
  return false;
}

/**
 * How much a ducking clip is turned down along the timeline, from 0 (not at all) to 1 (fully), in steps of `step`
 * seconds from `from` for `span` seconds of timeline time. Eases down ahead of speech and back up after it.
 */
export function duckAmount(
  p: Project,
  c: Clip,
  activityOf: (t: Clip) => Activity | undefined,
  from: number,
  span: number,
  step = DUCK_HOP,
  isTrigger?: (t: Clip) => boolean,
): Float32Array {
  const triggers = duckTriggers(p, c, isTrigger)
    .map((t) => ({ c: t, a: activityOf(t) }))
    .filter((x): x is { c: Clip; a: Activity } => !!x.a);
  const n = Math.max(1, Math.ceil(span / step) + 1);
  const out = new Float32Array(n);
  if (!triggers.length) return out;
  const atk = Math.max(1, Math.round(DUCK_ATTACK / step));
  const rel = Math.max(1, Math.round(DUCK_RELEASE / step));
  const hold = Math.round(DUCK_HOLD / step);
  // Read speech over the range plus margins, so easing that starts outside it is still seen.
  const pre = atk;
  const post = rel + hold;
  const m = n + pre + post;
  const t0 = from - pre * step;
  const sp = new Uint8Array(m);
  for (let i = 0; i < m; i++) sp[i] = speakingAt(triggers, t0 + i * step) ? 1 : 0;
  // Bridge short pauses.
  for (let i = 0; i < m; ) {
    if (sp[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < m && !sp[j]) j++;
    if (i > 0 && j < m && j - i <= hold) sp.fill(1, i, j);
    i = j;
  }
  // Down ahead of speech (a ramp looking forward), up after it (a ramp looking back).
  const env = new Float32Array(m);
  let next = Infinity;
  for (let i = m - 1; i >= 0; i--) {
    if (sp[i]) next = i;
    env[i] = sp[i] ? 1 : next - i <= atk ? 1 - (next - i) / (atk + 1) : 0;
  }
  let last = 0;
  for (let i = 0; i < m; i++) {
    last = Math.max(env[i]!, last - 1 / rel);
    env[i] = last;
  }
  for (let i = 0; i < n; i++) out[i] = env[i + pre]!;
  return out;
}

/** The gain a ducking clip is multiplied by, along the same steps. */
export function duckGains(amount: Float32Array, db: number): Float32Array {
  const lo = duckFloor(db);
  return amount.map((v) => 1 - v * (1 - lo));
}
