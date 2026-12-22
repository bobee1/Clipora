/**
 * Multi-camera editing. Recordings of the same moment from several cameras are lined up by their sound, and become
 * one multi-camera clip: a run of ordinary video clips on the timeline, each showing one camera, that know the whole
 * group. Picking another camera at the playhead cuts there and shows that camera from the cut on, in step with the
 * rest. The sound can come from one camera for the whole clip, so it runs on unbroken across the cuts, or from
 * whichever camera is showing.
 *
 * Group time is the shared clock of the recordings: camera k's file at time τ shows the moment g = τ + offset[k].
 * The earliest camera starts at 0.
 */
import { addTrack, clipById, clipEnd, fits, mainTrack, minDuration, packMain, placeOnFreeTrack, sourceTime, splitClip, trackById } from './timeline';
import { createClip } from './project';
import { uid } from './time';
import type { Clip, Id, Project } from './types';

const EPS = 1e-6;

/** Most cameras in one multi-camera clip (one for each number key). */
export const MULTICAM_MAX = 9;

export interface MulticamAngle {
  mediaId: Id;
  /** Camera 1, Camera 2... */
  name: string;
  /** Group time at which this camera's file starts. */
  offset: number;
  /** Length of the file, seconds. */
  duration: number;
}

/** Set on every clip of a multi-camera clip. */
export interface ClipMulticam {
  /** Shared by the clips of one multi-camera clip. */
  group: Id;
  /** Multi-camera 1, 2... */
  name: string;
  /** The camera this clip shows: an index into angles. */
  angle: number;
  angles: MulticamAngle[];
  /** The camera the sound comes from, or -1 for each clip's own camera. */
  sound: number;
}

// ---------------------------------------------------------------------------------------------------------------
// Lining up by sound

/** Frames a second in the sound envelopes used for lining up. */
export const SYNC_RATE = 100;

/**
 * How the sound's loudness rises, SYNC_RATE times a second: the rise in log energy from one window to the next
 * (0 where it falls). Claps, words and beats show as peaks at the same moments in every camera's sound, whatever
 * each microphone's level.
 */
export function soundOnsets(samples: Float32Array, sampleRate: number, rate = SYNC_RATE): Float32Array {
  const win = Math.max(1, Math.round(sampleRate / rate));
  const n = Math.floor(samples.length / win);
  const e = new Float64Array(n);
  let max = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i * win, end = j + win; j < end; j++) s += samples[j]! * samples[j]!;
    e[i] = s / win;
    if (e[i]! > max) max = e[i]!;
  }
  const floor = Math.max(1e-12, max * 1e-5);
  const out = new Float32Array(n);
  let prev = Math.log10(floor + (n ? e[0]! : 0));
  for (let i = 0; i < n; i++) {
    const v = Math.log10(floor + e[i]!);
    out[i] = Math.max(0, v - prev);
    prev = v;
  }
  return out;
}

/** In-place radix-2 FFT of re/im (length a power of two); inverse divides by n. */
function fft64(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const a = i + j;
        const b = a + len / 2;
        const xr = re[b]! * cr - im[b]! * ci;
        const xi = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - xr;
        im[b] = im[a]! - xi;
        re[a] = re[a]! + xr;
        im[a] = im[a]! + xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) (re[i] = re[i]! / n), (im[i] = im[i]! / n);
}

export interface SyncMatch {
  /** Seconds: the other recording starts this long after the reference (negative: before it). */
  lag: number;
  /** How well the two line up there, 0 to 1. */
  score: number;
  /** How many standard deviations the match stands above the correlation at the other lags. */
  stand: number;
}

/**
 * Finds where `other` lines up with `ref`, from their sound onsets (soundOnsets), by cross-correlation over every
 * lag that leaves at least `minOverlap` seconds in common. Peak found to a fraction of a frame.
 */
export function matchOnsets(ref: Float32Array, other: Float32Array, rate = SYNC_RATE, minOverlap = 2): SyncMatch | null {
  const na = ref.length;
  const nb = other.length;
  if (na < 2 || nb < 2) return null;
  const mean = (x: Float32Array) => x.reduce((s, v) => s + v, 0) / x.length;
  const ma = mean(ref);
  const mb = mean(other);
  let size = 1;
  while (size < na + nb) size <<= 1;
  const ar = new Float64Array(size);
  const ai = new Float64Array(size);
  const br = new Float64Array(size);
  const bi = new Float64Array(size);
  for (let i = 0; i < na; i++) ar[i] = ref[i]! - ma;
  for (let i = 0; i < nb; i++) br[i] = other[i]! - mb;
  fft64(ar, ai);
  fft64(br, bi);
  // a times conj(b): its inverse holds sum a[i+L] b[i] at L (negative L wrapped to the end).
  for (let i = 0; i < size; i++) {
    const r = ar[i]! * br[i]! + ai[i]! * bi[i]!;
    const m = ai[i]! * br[i]! - ar[i]! * bi[i]!;
    ar[i] = r;
    ai[i] = m;
  }
  fft64(ar, ai, true);
  const sqa = new Float64Array(na + 1);
  const sqb = new Float64Array(nb + 1);
  for (let i = 0; i < na; i++) sqa[i + 1] = sqa[i]! + (ref[i]! - ma) ** 2;
  for (let i = 0; i < nb; i++) sqb[i + 1] = sqb[i]! + (other[i]! - mb) ** 2;
  const need = Math.max(2, Math.min(Math.round(minOverlap * rate), Math.floor(Math.min(na, nb) * 0.9)));
  const corrAt = (L: number) => {
    const a0 = Math.max(0, L);
    const a1 = Math.min(na, nb + L);
    if (a1 - a0 < need) return NaN;
    const b0 = a0 - L;
    const b1 = a1 - L;
    const den = Math.sqrt((sqa[a1]! - sqa[a0]!) * (sqb[b1]! - sqb[b0]!));
    if (den <= 1e-12) return NaN;
    return ar[L >= 0 ? L : size + L]! / den;
  };
  // The peak is picked on the correlation over the whole of both sounds, so a short overlap that happens to line up
  // doesn't beat the real match; its score is the correlation over the overlap alone.
  const whole = Math.sqrt(sqa[na]! * sqb[nb]!);
  if (whole <= 1e-12) return null;
  let best = -Infinity;
  let bestL = 0;
  let sum = 0;
  let sum2 = 0;
  let count = 0;
  for (let L = -(nb - 1); L <= na - 1; L++) {
    if (!Number.isFinite(corrAt(L))) continue;
    const v = ar[L >= 0 ? L : size + L]! / whole;
    sum += v;
    sum2 += v * v;
    count++;
    if (v > best) {
      best = v;
      bestL = L;
    }
  }
  if (!Number.isFinite(best) || count < 3) return null;
  // How far the peak stands out from the correlation at every other lag: a real match stands far above the rest,
  // while two unrelated sounds only have their best chance alignment.
  const avg = (sum - best) / (count - 1);
  const sd = Math.sqrt(Math.max(1e-12, (sum2 - best * best) / (count - 1) - avg * avg));
  const stand = (best - avg) / sd;
  const local = corrAt(bestL);
  // A parabola through the peak and its neighbours puts it between frames.
  let frac = 0;
  const l = corrAt(bestL - 1);
  const r = corrAt(bestL + 1);
  if (Number.isFinite(l) && Number.isFinite(r)) {
    const d = l - 2 * local + r;
    if (d < 0) frac = Math.max(-0.5, Math.min(0.5, (0.5 * (l - r)) / d));
  }
  return { lag: (bestL + frac) / rate, score: Math.max(0, Math.min(1, local)), stand };
}

/** Below either of these the sound is taken not to match, and the camera lines up by its start instead. */
export const SYNC_MIN_SCORE = 0.25;
export const SYNC_MIN_STAND = 12;

export interface SyncResult {
  /** Group time at which each recording starts; the earliest is 0. */
  offsets: number[];
  /** How each recording was lined up: the first is the reference. */
  how: ('reference' | 'sound' | 'start')[];
  scores: number[];
}

/**
 * Offsets for recordings, the first being the reference. Each other recording is matched to the reference's sound,
 * or failing that to any recording already lined up; with no match (no sound, or a different sound) it starts where
 * the reference starts. `onsets[i]` is null for a recording with no sound. With `bySound` false all start together.
 */
export function syncRecordings(onsets: (Float32Array | null)[], bySound = true, rate = SYNC_RATE): SyncResult {
  const n = onsets.length;
  const start = new Array<number>(n).fill(0);
  const how: SyncResult['how'] = onsets.map((_, i) => (i === 0 ? 'reference' : 'start'));
  const scores = new Array<number>(n).fill(0);
  if (bySound) {
    const done = [0];
    for (let i = 1; i < n; i++) {
      const o = onsets[i];
      if (!o) continue;
      let best: { lag: number; score: number; to: number } | null = null;
      for (const j of done) {
        const r = onsets[j];
        if (!r) continue;
        const m = matchOnsets(r, o, rate);
        if (m && m.score >= SYNC_MIN_SCORE && m.stand >= SYNC_MIN_STAND && (!best || m.score > best.score)) best = { ...m, to: j };
        if (best && j === 0 && best.score > 0.5) break;
      }
      if (best) {
        start[i] = start[best.to]! + best.lag;
        how[i] = 'sound';
        scores[i] = best.score;
        done.push(i);
      }
    }
  }
  const min = Math.min(...start);
  return { offsets: start.map((s) => s - min), how, scores };
}

// ---------------------------------------------------------------------------------------------------------------
// The multi-camera clip

/** A clip's multi-camera info, when it still shows the camera it says (not replaced or reversed since; a processed
 * copy of the camera's file counts). */
export function multicamOf(c: Clip | undefined): ClipMulticam | null {
  const m = c?.multicam;
  if (!c || !m || c.kind !== 'video') return null;
  const a = m.angles[m.angle];
  return a && (a.mediaId === c.mediaId || a.mediaId === c.processed?.mediaId) ? m : null;
}

/** Group time shown at timeline time t by a multi-camera clip. */
export function groupTimeAt(c: Clip, t: number): number {
  const m = c.multicam!;
  return sourceTime(c, t) + copyStart(c) + m.angles[m.angle]!.offset;
}

/** Where a processed copy starts in the camera's file (0 when the clip plays the file itself). */
function copyStart(c: Clip): number {
  return c.processed && c.processed.mediaId !== c.mediaId ? c.processed.from : 0;
}

/** The sound a multi-camera clip plays when it isn't its own: that camera's file, and where it is in it relative to
 * the clip's own file (sound time = own source time + shift). */
export function multicamSoundOf(c: Clip): { mediaId: Id; shift: number } | null {
  const m = multicamOf(c);
  if (!m || m.sound < 0 || m.sound === m.angle) return null;
  const s = m.angles[m.sound];
  if (!s) return null;
  return { mediaId: s.mediaId, shift: copyStart(c) + m.angles[m.angle]!.offset - s.offset };
}

/** Group time covered by a camera. */
export function angleSpan(a: MulticamAngle): [number, number] {
  return [a.offset, a.offset + a.duration];
}

/** The clips of a multi-camera clip, in timeline order. */
export function multicamClips(p: Project, group: Id): Clip[] {
  return p.clips.filter((c) => c.multicam?.group === group).sort((a, b) => a.start - b.start);
}

/** The clip of a multi-camera clip under timeline time t, if any. */
export function multicamClipAt(p: Project, group: Id, t: number): Clip | undefined {
  return multicamClips(p, group).find((c) => t >= c.start - EPS && t < clipEnd(c) - EPS);
}

/** Every media id a multi-camera clip may show or play, for project files and "in use" checks. */
export function multicamMediaIds(c: Clip): Id[] {
  return c.multicam ? c.multicam.angles.map((a) => a.mediaId) : [];
}

export function nextMulticamName(p: Project): string {
  const used = new Set<number>();
  for (const c of p.clips) {
    const m = /^Multi-camera (\d+)$/.exec(c.multicam?.name ?? '');
    if (m) used.add(Number(m[1]));
  }
  let i = 1;
  while (used.has(i)) i++;
  return `Multi-camera ${i}`;
}

/**
 * Why these clips can't become a multi-camera clip, or null when they can: 2 to MULTICAM_MAX video clips, each a
 * different file, none on a locked track and none part of a multi-camera clip already.
 */
export function multicamBlocker(p: Project, ids: Id[]): string | null {
  const picked = ids.map((id) => clipById(p, id)).filter((c): c is Clip => !!c);
  if (picked.length < 2) return 'Select two or more video clips, one from each camera.';
  if (picked.some((c) => c.kind !== 'video' || !c.mediaId)) return 'Only video clips can be cameras of a multi-camera clip.';
  if (picked.length > MULTICAM_MAX) return `A multi-camera clip can have up to ${MULTICAM_MAX} cameras.`;
  if (new Set(picked.map((c) => c.mediaId)).size < picked.length) return 'Two of the clips come from the same file. Pick one clip from each camera.';
  if (picked.some((c) => trackById(p, c.trackId)?.locked)) return 'One of the selected clips is on a locked track.';
  if (picked.some((c) => c.multicam)) return 'One of the clips is already part of a multi-camera clip.';
  if (picked.some((c) => c.compound)) return 'Only video clips can be cameras of a multi-camera clip.';
  return null;
}

export interface MulticamCamera {
  mediaId: Id;
  /** Length of the whole file. */
  duration: number;
}

/**
 * The parts of a multi-camera clip at the start: from the first moment any camera has picture to the last, each
 * part shows the first camera (in the order given) that has picture there.
 */
export function initialParts(angles: MulticamAngle[]): { angle: number; from: number; to: number }[] {
  const cuts = [...new Set(angles.flatMap((a) => angleSpan(a)))].sort((x, y) => x - y);
  const parts: { angle: number; from: number; to: number }[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i]!;
    const b = cuts[i + 1]!;
    if (b - a < 1e-4) continue;
    const mid = (a + b) / 2;
    const k = angles.findIndex((x) => mid >= x.offset && mid < x.offset + x.duration);
    if (k < 0) continue;
    const last = parts[parts.length - 1];
    if (last && last.angle === k && Math.abs(last.to - a) < 1e-6) last.to = b;
    else parts.push({ angle: k, from: a, to: b });
  }
  return parts;
}

/**
 * Replaces the picked clips with one multi-camera clip. The cameras are the picked clips' whole files, in the order
 * given (the first is Camera 1, the main camera), lined up at `offsets` (group time where each file starts; see
 * syncRecordings). It goes where the first clip was: on the main track if it was there, otherwise on a free track.
 * The sound comes from Camera 1. Returns the clips made, or null when multicamBlocker says no.
 */
export function makeMulticam(p: Project, ids: Id[], cameras: MulticamCamera[], offsets: number[]): Clip[] | null {
  if (multicamBlocker(p, ids) || cameras.length !== ids.length || offsets.length !== ids.length) return null;
  const first = clipById(p, ids[0]!)!;
  const main = mainTrack(p);
  const onMain = first.trackId === main.id;
  const min = Math.min(...offsets);
  const angles: MulticamAngle[] = cameras.map((c, i) => ({ mediaId: c.mediaId, name: `Camera ${i + 1}`, offset: offsets[i]! - min, duration: c.duration }));
  const parts = initialParts(angles);
  if (!parts.length) return null;
  const group = uid('m');
  const name = nextMulticamName(p);
  // Camera 1's picture stays where it was on the timeline: the group starts that much before.
  const at = Math.max(0, first.start - (first.inPoint + angles[0]!.offset - parts[0]!.from));
  const keep = { transform: first.transform, filter: first.filter, adjust: first.adjust };
  const top = first.trackId;
  p.clips = p.clips.filter((c) => !ids.includes(c.id));
  const made: Clip[] = [];
  for (const part of parts) {
    const a = angles[part.angle]!;
    const c = createClip('video', { name: a.name, mediaId: a.mediaId, start: at + part.from - parts[0]!.from, duration: part.to - part.from, inPoint: part.from - a.offset });
    c.transform = structuredClone(keep.transform);
    if (keep.filter) c.filter = structuredClone(keep.filter);
    if (keep.adjust) c.adjust = structuredClone(keep.adjust);
    c.multicam = { group, name, angle: part.angle, angles: structuredClone(angles), sound: 0 };
    made.push(c);
  }
  if (onMain) {
    for (const c of made) {
      c.trackId = main.id;
      p.clips.push(c);
    }
    // Clips after the multi-camera clip make room for it.
    const end = made[made.length - 1]!.start + made[made.length - 1]!.duration;
    const room = end - made[0]!.start;
    for (const c of p.clips) if (c.trackId === main.id && !made.includes(c) && c.start >= made[0]!.start - EPS) c.start += room;
    packMain(p);
  } else {
    let track = top;
    for (const c of made) {
      p.clips.push(c);
      const t = placeOnFreeTrack(p, c, track);
      track = t.id;
    }
  }
  return made;
}

export interface SwitchResult {
  /** The clip now showing the camera, when it worked. */
  clip?: Clip;
  why?: string;
}

/** Media-bound extras a clip loses when it shows another file. */
function dropMediaExtras(c: Clip): void {
  delete c.processed;
  delete c.erase;
  delete c.erased;
  delete c.vocals;
  delete c.reversed;
  delete c.beats;
  delete c.autoBeats;
  delete c.retouchPeople;
}

/** Points a clip of a multi-camera clip at another camera, keeping its moment in group time. */
function showAngle(c: Clip, k: number): void {
  const m = c.multicam!;
  const g = groupTimeAt(c, c.start);
  const a = m.angles[k]!;
  c.mediaId = a.mediaId;
  c.inPoint = g - a.offset;
  c.name = a.name;
  m.angle = k;
  dropMediaExtras(c);
}

/** The timeline time at which a multi-camera clip shows group time g (constant speed). */
function timeOfGroup(c: Clip, g: number): number {
  const g0 = groupTimeAt(c, c.start);
  return c.start + (g - g0) / (c.speed || 1);
}

/**
 * Shows camera k in the multi-camera clip `id`. With `at` (a timeline time inside the clip) it cuts there and the
 * part from the cut on shows the camera; without it the whole clip does. Where the camera has no picture for all of
 * that, only the part it covers changes (cut at its edges). Clips with a speed curve can only change as a whole.
 */
export function switchAngle(p: Project, id: Id, k: number, at?: number): SwitchResult {
  let c = clipById(p, id);
  const m = multicamOf(c);
  if (!c || !m) return { why: 'This clip is not part of a multi-camera clip.' };
  if (trackById(p, c.trackId)?.locked) return { why: 'The clip is on a locked track.' };
  const a = m.angles[k];
  if (!a) return { why: 'There is no such camera.' };
  const min = minDuration(p);
  if (at !== undefined && !c.speedCurve) {
    if (at > clipEnd(c) - min + EPS) return { why: 'Too close to the end of the clip to cut there.' };
    if (at > c.start + min - EPS) {
      if (m.angle === k) return { clip: c };
      const right = splitClip(p, c.id, at);
      if (!right) return { why: 'The clip could not be cut there.' };
      c = right;
    }
  }
  if (multicamOf(c)!.angle === k) return { clip: c };
  if (c.speedCurve) {
    const g0 = groupTimeAt(c, c.start);
    const g1 = groupTimeAt(c, clipEnd(c));
    if (g0 < a.offset - 1e-3 || g1 > a.offset + a.duration + 1e-3) return { why: `${a.name} doesn't have picture for all of this clip.` };
    showAngle(c, k);
    return { clip: c };
  }
  const g0 = groupTimeAt(c, c.start);
  const g1 = groupTimeAt(c, clipEnd(c));
  const from = Math.max(g0, a.offset);
  const to = Math.min(g1, a.offset + a.duration);
  if (to - from < min * (c.speed || 1) - EPS) return { why: `${a.name} has no picture here.` };
  if (from > g0 + 1e-3) {
    const right = splitClip(p, c.id, timeOfGroup(c, from));
    if (!right) return { why: `${a.name} has no picture here.` };
    c = right;
  }
  if (to < groupTimeAt(c, clipEnd(c)) - 1e-3) splitClip(p, c.id, timeOfGroup(c, to));
  showAngle(c, k);
  return { clip: c };
}

/** Where the sound of a multi-camera clip comes from: camera k for all of it, or -1 for each clip's own camera. */
export function setMulticamSound(p: Project, group: Id, k: number): number {
  let n = 0;
  for (const c of p.clips) {
    if (c.multicam?.group !== group) continue;
    if (k >= c.multicam.angles.length) continue;
    c.multicam.sound = k;
    n++;
  }
  return n;
}

/**
 * Turns a multi-camera clip into ordinary clips: each keeps the camera it shows. When the sound came from one camera,
 * it stays as it was heard: parts showing another camera are muted, and that camera's sound for them goes on an
 * audio track under the main track. Returns how many clips changed.
 */
export function breakMulticam(p: Project, group: Id): number {
  const parts = multicamClips(p, group);
  if (!parts.length) return 0;
  const made: Clip[] = [];
  for (const c of parts) {
    const m = multicamOf(c);
    if (m && m.sound >= 0 && m.sound !== m.angle && !c.muted && m.angles[m.sound]) {
      const s = m.angles[m.sound]!;
      const g0 = groupTimeAt(c, c.start);
      const g1 = groupTimeAt(c, clipEnd(c));
      const from = Math.max(g0, s.offset);
      const to = Math.min(g1, s.offset + s.duration);
      if (to - from > 1e-3 && !c.speedCurve) {
        const sp = c.speed || 1;
        const a = createClip('audio', { name: `${s.name} (audio)`, mediaId: s.mediaId, start: c.start + (from - g0) / sp, duration: (to - from) / sp, inPoint: from - s.offset });
        a.speed = sp;
        a.volume = structuredClone(c.volume);
        if (c.pitch) a.pitch = true;
        made.push(a);
      }
      c.muted = true;
    }
  }
  for (const c of parts) delete c.multicam;
  if (made.length) {
    const main = mainTrack(p);
    const mi = p.tracks.indexOf(main);
    const t0 = Math.min(...made.map((a) => a.start));
    const t1 = Math.max(...made.map(clipEnd));
    let track = p.tracks.slice(mi + 1).find((t) => t.kind === 'audio' && !t.locked && fits(p, t.id, t0, t1));
    if (!track) {
      track = addTrack(p, 'audio', main.id);
      p.tracks.splice(p.tracks.indexOf(track), 1);
      p.tracks.splice(mi + 1, 0, track);
    }
    for (const a of made) {
      a.trackId = track.id;
      p.clips.push(a);
    }
  }
  return parts.length;
}

/** For the camera view: each camera's file time at timeline time t in the clip, or null where it has no picture. */
export function angleTimesAt(c: Clip, t: number): (number | null)[] {
  const m = c.multicam!;
  const g = groupTimeAt(c, t);
  return m.angles.map((a) => (g >= a.offset - 1e-3 && g <= a.offset + a.duration + 1e-3 ? Math.max(0, Math.min(a.duration, g - a.offset)) : null));
}
