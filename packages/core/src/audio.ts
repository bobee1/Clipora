/**
 * Audio tools: separating a video's sound, muting a clip, beat marks, voice effects, noise reduction and loudness.
 * Everything here is plain data and maths; the web app builds the sound from it.
 */
import { curveInverse } from './speed';
import { addTrack, clipById, clipEnd, fits, sourceTime, trackById } from './timeline';
import { uid } from './time';
import type { Clip, Id, Project } from './types';

// ---------- voice effects ----------

export type VoiceId =
  | 'chipmunk'
  | 'deep'
  | 'monster'
  | 'robot'
  | 'echo'
  | 'hall'
  | 'megaphone'
  | 'telephone'
  | 'radio'
  | 'underwater'
  | 'vibrato'
  | 'tremolo';

export interface ClipVoice {
  id: VoiceId;
  /** How strongly it shows, 0 to 1. */
  amount: number;
}

export interface VoiceDef {
  id: VoiceId;
  name: string;
  hint: string;
  /** How much the pitch moves at full strength (1 = none). */
  pitch: number;
}

export const VOICES: readonly VoiceDef[] = [
  { id: 'chipmunk', name: 'Chipmunk', hint: 'High and quick-sounding', pitch: 1.6 },
  { id: 'deep', name: 'Deep', hint: 'A lower, fuller voice', pitch: 0.72 },
  { id: 'monster', name: 'Monster', hint: 'Very low and rough', pitch: 0.55 },
  { id: 'robot', name: 'Robot', hint: 'Metallic and buzzing', pitch: 1 },
  { id: 'echo', name: 'Echo', hint: 'Repeats that fade away', pitch: 1 },
  { id: 'hall', name: 'Big hall', hint: 'A large, echoing room', pitch: 1 },
  { id: 'megaphone', name: 'Megaphone', hint: 'Loud, thin and crunchy', pitch: 1 },
  { id: 'telephone', name: 'Phone call', hint: 'Like on a phone line', pitch: 1 },
  { id: 'radio', name: 'Old radio', hint: 'Narrow and crackly', pitch: 1 },
  { id: 'underwater', name: 'Underwater', hint: 'Muffled and wobbly', pitch: 1 },
  { id: 'vibrato', name: 'Vibrato', hint: 'A wavering pitch', pitch: 1 },
  { id: 'tremolo', name: 'Tremolo', hint: 'A pulsing volume', pitch: 1 },
];

export const voiceById = (id: string | undefined) => VOICES.find((v) => v.id === id);

/** The pitch factor a clip's voice effect asks for: 1 for none, otherwise between 1 and the effect's own. */
export function voicePitch(c: Clip): number {
  const d = voiceById(c.voice?.id);
  if (!d || d.pitch === 1) return 1;
  const a = Math.min(1, Math.max(0, c.voice!.amount));
  return d.pitch ** a;
}

export const hasSound = (c: Clip) => c.kind === 'audio' || c.kind === 'video';

export function setVoice(p: Project, id: Id, voice: VoiceId | null, amount = 0.8): boolean {
  const c = clipById(p, id);
  if (!c || !hasSound(c)) return false;
  if (!voice) {
    if (!c.voice) return false;
    delete c.voice;
    return true;
  }
  c.voice = { id: voice, amount: Math.min(1, Math.max(0, c.voice?.amount ?? amount)) };
  return true;
}

// ---------- separating sound ----------

/** True when a video clip's own sound is off, because it was separated or muted. */
export const isMuted = (c: Clip) => !!c.muted;

/**
 * Copies a video clip's sound onto an audio track right under it, lined up and with the same speed, volume and
 * fades, and mutes the video. Returns the new audio clip.
 */
export function extractAudio(p: Project, id: Id): Clip | null {
  const v = clipById(p, id);
  if (!v || v.kind !== 'video' || v.muted) return null;
  const a: Clip = JSON.parse(JSON.stringify(v));
  a.id = uid('c');
  a.kind = 'audio';
  a.name = `${v.name} (audio)`;
  for (const k of ['anim', 'transition', 'filter', 'mask', 'chroma', 'adjust', 'muted'] as const) delete a[k];
  const mi = p.tracks.findIndex((t) => t.kind === 'main');
  const below = p.tracks.slice(mi + 1).find((t) => t.kind === 'audio' && !t.locked && fits(p, t.id, a.start, clipEnd(a)));
  a.trackId = (below ?? addTrack(p, 'audio', p.tracks[mi]!.id)).id;
  if (!below) {
    // A new track goes right under the main track.
    const t = trackById(p, a.trackId)!;
    p.tracks.splice(p.tracks.indexOf(t), 1);
    p.tracks.splice(mi + 1, 0, t);
  }
  p.clips.push(a);
  v.muted = true;
  return a;
}

/**
 * Vocal isolation on a clip: it plays only its voice (`keep` voice) or only the rest (`keep` music), from the two
 * parts of its sound. Null turns it off. False when the clip has no sound to split.
 */
export function setVocals(p: Project, id: Id, keep: 'voice' | 'music' | null, parts?: { voice: Id; music: Id }): boolean {
  const c = clipById(p, id);
  if (!c || (c.kind !== 'audio' && c.kind !== 'video')) return false;
  if (!keep) {
    if (!c.vocals) return false;
    delete c.vocals;
    return true;
  }
  const have = parts ?? c.vocals;
  if (!have) return false;
  c.vocals = { keep, voice: have.voice, music: have.music };
  return true;
}

/**
 * Splits a clip's sound into two clips on their own audio tracks, one playing the voice and one the rest, lined up
 * with the clip. A video clip keeps its picture and goes quiet, as with Separate audio. Returns [voice, music].
 */
export function splitVoiceAndMusic(p: Project, id: Id, parts: { voice: Id; music: Id }): [Clip, Clip] | null {
  const c = clipById(p, id);
  if (!c || (c.kind !== 'audio' && c.kind !== 'video') || c.muted) return null;
  const base = c.name.replace(/ \((audio|voice|music)\)$/, '');
  const voice = c.kind === 'video' ? extractAudio(p, id) : c;
  if (!voice) return null;
  voice.vocals = { keep: 'voice', voice: parts.voice, music: parts.music };
  voice.name = `${base} (voice)`;
  const music: Clip = JSON.parse(JSON.stringify(voice));
  music.id = uid('c');
  music.name = `${base} (music)`;
  music.vocals = { keep: 'music', voice: parts.voice, music: parts.music };
  const vt = trackById(p, voice.trackId)!;
  const below = p.tracks.slice(p.tracks.indexOf(vt) + 1).find((t) => t.kind === 'audio' && !t.locked && fits(p, t.id, music.start, clipEnd(music)));
  music.trackId = (below ?? addTrack(p, 'audio', vt.id)).id;
  if (!below) {
    const t = trackById(p, music.trackId)!;
    p.tracks.splice(p.tracks.indexOf(t), 1);
    p.tracks.splice(p.tracks.indexOf(vt) + 1, 0, t);
  }
  p.clips.push(music);
  return [voice, music];
}

export function setMuted(p: Project, id: Id, muted: boolean): boolean {
  const c = clipById(p, id);
  if (!c || !hasSound(c) || !!c.muted === muted) return false;
  if (muted) c.muted = true;
  else delete c.muted;
  return true;
}

// ---------- beats ----------

/** Timeline time at which a clip plays source time s (the inverse of sourceTime), or null when outside the clip. */
export function timelineTimeOf(c: Clip, s: number): number | null {
  if (s < c.inPoint - 1e-6 || s > sourceTime(c, clipEnd(c)) + 1e-6) return null;
  let t: number;
  if (c.speedCurve && c.duration > 0) t = c.start + c.duration * curveInverse(c.speedCurve, (s - c.inPoint) / c.duration);
  else t = c.start + (s - c.inPoint) / c.speed;
  return t < c.start - 1e-6 || t > clipEnd(c) + 1e-6 ? null : t;
}

/** The clip's beat marks as timeline times, in order. Marks are stored in source time so they move with the sound. */
export function beatTimes(c: Clip): number[] {
  if (!c.beats?.length) return [];
  const out: number[] = [];
  for (const s of c.beats) {
    const t = timelineTimeOf(c, s);
    if (t !== null) out.push(t);
  }
  return out.sort((a, b) => a - b);
}

/** All beat marks on the timeline, from every clip with sound. */
export function allBeats(p: Project): number[] {
  const out: number[] = [];
  for (const c of p.clips) if (c.beats?.length) out.push(...beatTimes(c));
  return out.sort((a, b) => a - b);
}

/** Adds a beat mark at timeline time t, unless one is already within `tol` seconds. */
export function addBeat(p: Project, id: Id, t: number, tol = 0.05): boolean {
  const c = clipById(p, id);
  if (!c || !hasSound(c) || t < c.start - 1e-6 || t > clipEnd(c) + 1e-6) return false;
  if (beatTimes(c).some((b) => Math.abs(b - t) < tol)) return false;
  const s = +sourceTime(c, t).toFixed(4);
  c.beats = [...(c.beats ?? []), s].sort((a, b) => a - b);
  delete c.autoBeats;
  return true;
}

/** Removes the beat mark nearest timeline time t, if one is within `tol` seconds. */
export function removeBeat(p: Project, id: Id, t: number, tol = 0.15): boolean {
  const c = clipById(p, id);
  if (!c?.beats?.length) return false;
  let best = -1;
  let bestD = tol;
  c.beats.forEach((s, i) => {
    const bt = timelineTimeOf(c, s);
    if (bt !== null && Math.abs(bt - t) <= bestD) {
      bestD = Math.abs(bt - t);
      best = i;
    }
  });
  if (best < 0) return false;
  c.beats = c.beats.filter((_, i) => i !== best);
  if (!c.beats.length) delete c.beats;
  delete c.autoBeats;
  return true;
}

export function clearBeats(p: Project, id: Id): boolean {
  const c = clipById(p, id);
  if (!c?.beats) return false;
  delete c.beats;
  delete c.autoBeats;
  return true;
}

/** Puts detected beats (in source seconds) on a clip, replacing what is there. */
export function setAutoBeats(p: Project, id: Id, level: 1 | 2, beats: number[]): boolean {
  const c = clipById(p, id);
  if (!c || !hasSound(c)) return false;
  if (beats.length) c.beats = beats.map((b) => +b.toFixed(4));
  else delete c.beats;
  c.autoBeats = level;
  return true;
}

/**
 * Finds beats in a sound: onsets where the energy (weighted to the low end, where kicks and bass sit) jumps above
 * its recent level. Level 1 keeps the main beats only; level 2 keeps the in-between ones too. Returns seconds.
 */
export function detectBeats(samples: Float32Array, sampleRate: number, level: 1 | 2 = 1): number[] {
  const hop = Math.max(1, Math.round(sampleRate * 0.01)); // 10 ms
  const win = hop * 4;
  const frames = Math.floor((samples.length - win) / hop);
  if (frames < 8) return [];
  // A simple low-pass splits the bass from the rest; bass counts double.
  const env = new Float32Array(frames);
  let lp = 0;
  const alpha = Math.exp((-2 * Math.PI * 200) / sampleRate);
  const lowBuf = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    lp = alpha * lp + (1 - alpha) * samples[i]!;
    lowBuf[i] = lp;
  }
  for (let f = 0; f < frames; f++) {
    let e = 0;
    let el = 0;
    const o = f * hop;
    for (let i = 0; i < win; i++) {
      const s = samples[o + i]!;
      const l = lowBuf[o + i]!;
      e += s * s;
      el += l * l;
    }
    env[f] = Math.log1p(1000 * ((e + el) / win));
  }
  // Rise in energy from one frame to the next.
  const flux = new Float32Array(frames);
  for (let f = 1; f < frames; f++) flux[f] = Math.max(0, env[f]! - env[f - 1]!);
  // Compare with a moving average around each frame.
  const span = Math.round(0.5 / 0.01);
  const gap = level === 1 ? 0.3 : 0.15;
  const k = level === 1 ? 1.6 : 1.25;
  let peak = 0;
  for (let f = 0; f < frames; f++) peak = Math.max(peak, flux[f]!);
  if (peak <= 1e-6) return [];
  const floor = peak * (level === 1 ? 0.25 : 0.12);
  const found: { t: number; v: number }[] = [];
  let sum = 0;
  const pre = new Float64Array(frames + 1);
  for (let f = 0; f < frames; f++) pre[f + 1] = sum += flux[f]!;
  for (let f = 1; f < frames - 1; f++) {
    const v = flux[f]!;
    if (v < floor || v < flux[f - 1]! || v < flux[f + 1]!) continue;
    const a = Math.max(0, f - span);
    const b = Math.min(frames, f + span);
    const mean = (pre[b]! - pre[a]!) / (b - a);
    if (v < mean * k) continue;
    // The rise shows once the onset enters the end of the window.
    const t = (f * hop + win - hop / 2) / sampleRate;
    const last = found[found.length - 1];
    if (last && t - last.t < gap) {
      if (v > last.v) found[found.length - 1] = { t, v };
      continue;
    }
    found.push({ t, v });
  }
  return found.map((x) => x.t);
}

// ---------- clean-up ----------

/** Loudness the "Normalize loudness" switch aims for, as RMS (about -16 dBFS). */
export const TARGET_RMS = 0.158;

/** The gain that brings sound with the given RMS to the target, kept within 0.1x and 8x. */
export function normalizeGain(rms: number): number {
  if (!(rms > 1e-5)) return 1;
  return Math.min(8, Math.max(0.1, TARGET_RMS / rms));
}
