/**
 * Replace clip: other media goes into a video, photo or sound clip while the clip keeps its place, length and edits
 * (filters, adjustments, animations, masks, keyframes, volume, fades, voice effects). Things worked out from the old
 * file (a reversed or processed copy, beats, isolated voice parts, a picked object to cut out) are dropped, since they
 * no longer match the picture or sound.
 */
import { cropForRatio } from './frame';
import { updateLayout, type SizeOf } from './layout';
import { clipById, clipEnd, mainTrack, packMain, sourceTime, trackById } from './timeline';
import type { Clip, Id, MediaKind, Project } from './types';

export interface NewMedia {
  id: Id;
  kind: MediaKind;
  name?: string;
  /** Seconds; 0 for photos. */
  duration: number;
  /** Pixels; 0 for sound. */
  w: number;
  h: number;
}

/** What to do when the new file is shorter than the part of the old one the clip used. */
export type ReplaceFit = 'slow' | 'shorten';

export interface ReplaceOptions {
  /** Where in the new file the clip starts, in seconds of that file. Kept inside the file. */
  from?: number;
  /** For a file that is too short: play it slower so the clip keeps its length (the default), or shorten the clip. */
  fit?: ReplaceFit;
}

export interface ReplaceResult {
  /** The clip's new speed when the file was slowed to fill it. */
  slowedTo?: number;
  /** The clip's new length when it was shortened. */
  shortenedTo?: number;
  /** Settings that had to be worked out again and were taken off: 'beats', 'voice parts', 'picked object'. */
  dropped: string[];
  /** Clips whose motion was tracked on the old picture. */
  trackedOn: number;
  /** Speed, motion blur or quality copies need making again from the new file. */
  reprocess: boolean;
}

const VISUAL = new Set(['video', 'image']);

/** Whether a file of this kind can go into the clip: pictures replace pictures, sound replaces sound. */
export function canReplaceWith(c: Clip, kind: MediaKind): boolean {
  if (c.kind === 'audio') return kind === 'audio';
  return VISUAL.has(c.kind) && VISUAL.has(kind);
}

/** Clip kinds that take Replace. */
export function replaceable(c: Clip): boolean {
  return (VISUAL.has(c.kind) && !c.compound) || (c.kind === 'audio' && !!c.mediaId && !c.tts);
}

/** Seconds of the source file the clip plays, at its speed (or speed curve). */
export function sourceSpan(c: Clip): number {
  if (c.kind === 'image') return c.duration;
  return Math.max(0, sourceTime(c, clipEnd(c)) - c.inPoint);
}

/** Seconds of the new file the clip will use when it isn't slowed: the span, or the whole file if shorter. */
export function spanFor(c: Clip, m: Pick<NewMedia, 'kind' | 'duration'>): number {
  if (m.kind === 'image') return c.duration;
  const span = c.kind === 'image' ? c.duration * (c.speed || 1) : sourceSpan(c);
  return Math.min(span, m.duration);
}

/** Whether the new file is too short for the clip as it is. */
export function tooShort(c: Clip, m: Pick<NewMedia, 'kind' | 'duration'>): boolean {
  if (m.kind === 'image') return false;
  const span = c.kind === 'image' ? c.duration : sourceSpan(c);
  return m.duration < span - 1e-3;
}

/**
 * Puts the new media in the clip. Returns null when the media can't go there (another kind, no size for a picture).
 * Crops keep their shape on the new picture; layouts are fitted again.
 */
export function replaceClip(p: Project, id: Id, m: NewMedia, sizeOf: SizeOf, opts: ReplaceOptions = {}): ReplaceResult | null {
  const c = clipById(p, id);
  if (!c || !replaceable(c) || !canReplaceWith(c, m.kind)) return null;
  if (trackById(p, c.trackId)?.locked) return null;
  const visual = VISUAL.has(m.kind);
  if (visual && (!m.w || !m.h)) return null;
  const res: ReplaceResult = { dropped: [], trackedOn: 0, reprocess: false };
  const wasImage = c.kind === 'image';
  const span = wasImage ? c.duration : sourceSpan(c);

  if (visual) {
    const origId = c.processed?.mediaId ?? c.mediaId;
    const old = origId ? sizeOf(origId) : null;
    // The crop's shape in pixels, carried over to the new picture.
    if (c.crop && !c.layout) {
      if (old) {
        const r = (c.crop.w * old.w) / (c.crop.h * old.h);
        c.crop = { ...cropForRatio(r, m.w, m.h), ratio: c.crop.ratio };
      } else delete c.crop;
    }
    if (c.layout?.fit === 'fill') delete c.crop;
  }

  const fitShort = opts.fit ?? 'slow';
  c.mediaId = m.id;
  c.kind = m.kind as Clip['kind'];
  if (m.name) c.name = m.name;
  delete c.reversed;
  delete c.freeze;
  delete c.multicam;
  if (c.processed) {
    delete c.processed;
    res.reprocess = true;
  } else if (m.kind === 'video' && (c.smooth || c.motionBlur || c.quality)) res.reprocess = true;
  if (c.beats || c.autoBeats) res.dropped.push('beats');
  delete c.beats;
  delete c.autoBeats;
  if (c.retouchPeople) res.dropped.push('retouch for single people');
  delete c.retouchPeople;
  if (c.vocals) res.dropped.push('voice parts');
  delete c.vocals;
  if (c.cutout?.target) {
    res.dropped.push('picked object');
    delete c.cutout.target;
  }
  if (m.kind !== 'image') delete c.picPlay;

  if (m.kind === 'image') {
    c.inPoint = 0;
    c.speed = 1;
    delete c.speedCurve;
    delete c.muted;
    if (res.reprocess) res.reprocess = false;
  } else {
    if (wasImage) {
      c.speed = 1;
      delete c.speedCurve;
    }
    const need = wasImage ? c.duration : span;
    if (m.duration < need - 1e-3) {
      c.inPoint = 0;
      if (fitShort === 'shorten') {
        // Same speed, fewer seconds: the clip ends when the file does.
        const d = c.duration * (m.duration / Math.max(1e-6, need));
        c.duration = Math.max(0.1, d);
        c.fadeIn = Math.min(c.fadeIn, c.duration);
        c.fadeOut = Math.min(c.fadeOut, c.duration);
        res.shortenedTo = c.duration;
      } else {
        // Not enough footage: slow it down so it still fills the clip.
        delete c.speedCurve;
        c.speed = Math.max(0.1, m.duration / c.duration);
        res.slowedTo = c.speed;
      }
    } else {
      const from = opts.from ?? 0;
      c.inPoint = Math.max(0, Math.min(m.duration - need, from));
    }
  }

  if (c.slot) c.slotFilled = true;
  if (c.layout) {
    const lookup: SizeOf = (mid) => (mid === m.id ? { w: m.w, h: m.h } : sizeOf(mid));
    updateLayout(p, c.layout.group, {}, lookup);
  }
  res.trackedOn = p.clips.filter((o) => o.track?.to === id).length;
  if (res.shortenedTo !== undefined && c.trackId === mainTrack(p).id) packMain(p);
  return res;
}
