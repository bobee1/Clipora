import {
  clearBeatHits,
  setBeatHits,
  type BeatHitOptions,
  clearVelocity,
  clipById,
  clipEnd,
  musicBeats,
  setVelocity,
  sourceTime,
  tempoBeats,
  timelineTimeOf,
  type Clip,
  type ClipVelocity,
  type Id,
  type Project,
} from '@clipora/core';
import { getMedia, mediaDuration } from '../media/library';
import { mediaBeats } from './audioActions';
import { edit, editor, toast } from './editor';

/** The beats a velocity edit can follow: from a music clip's marks, found in its sound, or a steady tempo. */
export type VelocityBeats = { beats: number[]; found: 'marks' | 'sound' | 'tempo' } | { beats: null; why: 'loading' | 'none' };

export function velocityBeats(p: Project, c: Clip, source: Id | null, bpm: number): VelocityBeats {
  if (source === null) return { beats: tempoBeats(bpm, c.start, clipEnd(c)), found: 'tempo' };
  const src = clipById(p, source);
  if (!src) return { beats: null, why: 'none' };
  const marks = musicBeats(p, src.id);
  if (marks.length) return { beats: marks, found: 'marks' };
  if (!src.mediaId) return { beats: null, why: 'none' };
  const m = getMedia(src.mediaId);
  if (!m?.audio) return { beats: null, why: m?.audioState === 'loading' ? 'loading' : 'none' };
  const all = mediaBeats(src.mediaId) ?? [];
  const from = src.inPoint;
  const to = sourceTime(src, clipEnd(src));
  const out: number[] = [];
  for (const s of all) {
    if (s < from || s > to) continue;
    const t = timelineTimeOf(src, s);
    if (t !== null) out.push(t);
  }
  return out.length ? { beats: out.sort((a, b) => a - b), found: 'sound' } : { beats: null, why: 'none' };
}

/** Seconds of source left after a clip's in point, if known. */
const sourceLeft = (c: Clip): number | undefined => {
  const d = c.mediaId ? mediaDuration(c.mediaId) : undefined;
  return d === undefined ? undefined : d - c.inPoint;
};

/** Puts a velocity edit on a clip (one undo step). Says why when it can't. */
export function applyVelocity(id: Id, v: ClipVelocity): boolean {
  const p = editor.get().project;
  const c = clipById(p, id);
  if (!c) return false;
  const b = velocityBeats(p, c, v.source, v.bpm ?? 120);
  if (!b.beats) {
    toast(b.why === 'loading' ? 'The music is still loading. Try again in a moment.' : 'No beats were found in that music. Try a steady tempo instead.', 5000);
    return false;
  }
  const done = edit((d) => setVelocity(d, id, b.beats!, v, sourceLeft(c)));
  if (!done && !b.beats.some((t) => t > c.start && t < clipEnd(c))) toast('No beats fall inside this clip. Move it under the music, or use a steady tempo.', 5000);
  return done;
}

/** Takes the velocity edit off, keeping the clip's length. */
export function removeVelocity(id: Id): boolean {
  const c = clipById(editor.get().project, id);
  if (!c) return false;
  return edit((d) => clearVelocity(d, id, sourceLeft(c)));
}

/** Puts zoom, shake or flash on each beat of a clip (one undo step). Says why when it can't. */
export function applyBeatHits(id: Id, o: BeatHitOptions): boolean {
  const p = editor.get().project;
  const c = clipById(p, id);
  if (!c) return false;
  const b = velocityBeats(p, c, o.source, o.bpm ?? 120);
  if (!b.beats) {
    toast(b.why === 'loading' ? 'The music is still loading. Try again in a moment.' : 'No beats were found in that music. Try a steady tempo instead.', 5000);
    return false;
  }
  return edit((d) => setBeatHits(d, id, b.beats!, o));
}

/** Puts the same text hits on every title and caption, each lined up with the beats where it sits. */
export function applyBeatHitsToAllText(id: Id, o: BeatHitOptions): number {
  const p = editor.get().project;
  const c = clipById(p, id);
  if (!c) return 0;
  const b = velocityBeats(p, c, o.source, o.bpm ?? 120);
  if (!b.beats) {
    toast(b.why === 'loading' ? 'The music is still loading. Try again in a moment.' : 'No beats were found in that music. Try a steady tempo instead.', 5000);
    return 0;
  }
  let n = 0;
  edit((d) => {
    for (const x of d.clips) if (x.kind === 'text' && setBeatHits(d, x.id, b.beats!, o)) n++;
    return n > 0;
  });
  toast(n ? `On the beat put on ${n} text clip${n === 1 ? '' : 's'}` : 'No text sits over the beats');
  return n;
}

export function removeBeatHits(id: Id): boolean {
  return edit((d) => clearBeatHits(d, id));
}
