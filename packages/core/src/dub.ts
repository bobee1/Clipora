/**
 * Dub into English: a clip's speech is heard, put into English, and spoken again by a voice, one line at a time,
 * each line placed where it was said. The original speech is lowered, muted or kept, and the English lines can
 * also go on as captions. Everything the dub adds is marked, so it can be taken off again in one go.
 */
import { createClip } from './project';
import { addClip, clipById } from './timeline';
import type { Animated, Clip, Id, Project } from './types';

export type DubOriginal = 'lower' | 'mute' | 'keep';

/** What a clip's dub was made with, kept on the clip that was dubbed. */
export interface ClipDub {
  /** The language that was heard ('auto' when it was found by the speech model). */
  lang: string;
  voice: string;
  original: DubOriginal;
  /** The clip's volume before the dub, to put back when the dub comes off. */
  volume: Animated;
  /** The English captions' group, when they were added. */
  captions?: string;
  lines: number;
}

/** How loud the original speech is kept under the dub when lowered. */
export const DUB_LOWER = 0.15;
/** The most a line is sped up to fit before the next one starts. */
export const DUB_MAX_SPEED = 1.35;

/** One English line to place: when it was said (timeline seconds) and its speech. */
export interface DubPiece {
  text: string;
  /** When the line was said, and when the next one starts (or the clip ends). */
  at: number;
  until: number;
  mediaId: string;
  /** Length of the speech in seconds. */
  duration: number;
}

/** How much to speed a line up so it fits its time: 1 when it already fits, at most DUB_MAX_SPEED. */
export function dubSpeed(speech: number, room: number): number {
  if (!(speech > 0) || !(room > 0)) return 1;
  return Math.min(DUB_MAX_SPEED, Math.max(1, speech / room));
}

/** Lines that become dub pieces: each runs until the next starts, the last until `end`. */
export function dubSlots(cues: { start: number; text: string }[], end: number): { text: string; at: number; until: number }[] {
  const s = cues.filter((c) => c.text.trim()).sort((a, b) => a.start - b.start);
  return s.map((c, i) => ({ text: c.text.trim().replace(/\s*\n\s*/g, ' '), at: c.start, until: i + 1 < s.length ? s[i + 1]!.start : Math.max(end, c.start + 0.5) }));
}

const snap = (t: number, fps: number) => Math.round(t * fps) / fps;

/**
 * Puts the English speech on a new audio track, each line at the time it was said, sped up to fit where needed, and
 * never over the line before it. The dubbed clip's own sound is lowered, muted or kept.
 */
export function placeDub(p: Project, sourceId: Id, pieces: DubPiece[], o: { lang: string; voice: string; original: DubOriginal; captions?: string }): Clip[] {
  const src = clipById(p, sourceId);
  if (!src || !pieces.length) return [];
  removeDub(p, sourceId);
  const made: Clip[] = [];
  let track: Id | undefined;
  let free = 0;
  for (const pc of [...pieces].sort((a, b) => a.at - b.at)) {
    const at = Math.max(pc.at, free);
    const speed = dubSpeed(pc.duration, pc.until - at);
    const c = createClip('audio', { name: `English: ${pc.text.slice(0, 40)}`, mediaId: pc.mediaId, duration: Math.max(1 / p.fps, snap(pc.duration / speed, p.fps)) });
    c.speed = speed;
    c.dubOf = sourceId;
    addClip(p, c, { at: snap(at, p.fps), trackId: track, toMain: false });
    track ??= c.trackId;
    free = c.start + c.duration;
    made.push(c);
  }
  const before = structuredClone(src.volume);
  if (o.original !== 'keep') {
    const k = o.original === 'mute' ? 0 : DUB_LOWER;
    src.volume = { value: +(src.volume.value * k).toFixed(4) };
  }
  src.dub = { lang: o.lang, voice: o.voice, original: o.original, volume: before, lines: made.length, ...(o.captions ? { captions: o.captions } : {}) };
  return made;
}

/** Takes a dub off: its speech, its captions and the lowered sound. */
export function removeDub(p: Project, sourceId: Id): boolean {
  const src = clipById(p, sourceId);
  const had = p.clips.some((c) => c.dubOf === sourceId);
  if (!src?.dub && !had) return false;
  const tracks = new Set(p.clips.filter((c) => c.dubOf === sourceId || (src?.dub?.captions && c.caption?.group === src.dub.captions)).map((c) => c.trackId));
  p.clips = p.clips.filter((c) => c.dubOf !== sourceId && !(src?.dub?.captions && c.caption?.group === src.dub.captions));
  p.tracks = p.tracks.filter((t) => !tracks.has(t.id) || p.clips.some((c) => c.trackId === t.id));
  if (src?.dub) {
    src.volume = structuredClone(src.dub.volume);
    delete src.dub;
  }
  return true;
}

/** How heard words are grouped into dub lines: whole sentences, up to about 90 characters or 8 seconds. */
export const DUB_GROUP = { maxChars: 90, maxDuration: 8, pause: 0.7 };

/**
 * Caption lines for a dub: each spoken English line cut into pieces of at most `max` characters at word breaks,
 * timed across the time it is spoken, in step with the share of the letters in each piece.
 */
export function dubCaptionCues(lines: { text: string; start: number; end: number }[], max = 42): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  for (const l of lines) {
    const words = l.text.split(/\s+/).filter(Boolean);
    const parts: string[] = [];
    let cur = '';
    for (const w of words) {
      if (cur && (cur + ' ' + w).length > max) {
        parts.push(cur);
        cur = w;
      } else cur = cur ? cur + ' ' + w : w;
    }
    if (cur) parts.push(cur);
    const total = parts.reduce((a, b) => a + b.length, 0) || 1;
    let t = l.start;
    for (const pt of parts) {
      const d = ((l.end - l.start) * pt.length) / total;
      out.push({ start: t, end: t + d, text: pt });
      t += d;
    }
  }
  return out;
}

/** The dub lines of a clip, in order. */
export const dubClips = (p: Project, sourceId: Id): Clip[] => p.clips.filter((c) => c.dubOf === sourceId).sort((a, b) => a.start - b.start);
