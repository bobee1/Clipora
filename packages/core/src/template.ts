/**
 * Templates: a project whose video and photo clips are numbered slots. Using a template makes a new project from it;
 * replacing a slot's media keeps everything else about the clip: timing, effects, animation, layout and keyframes.
 */
import { cropForRatio } from './frame';
import { updateLayout, type SizeOf } from './layout';
import { clipById, mainTrack } from './timeline';
import { clone, uid } from './time';
import type { Clip, Id, Project } from './types';

export interface TemplateSlot {
  clipId: Id;
  /** 1-based slot number, in time order. */
  n: number;
  start: number;
  duration: number;
  /** True once the user has put their own media in it. */
  filled: boolean;
}

const isSlotKind = (c: Clip) => c.kind === 'video' || c.kind === 'image';

/** Track rank for ordering: the main track first, then the tracks above it, nearest first. */
function rank(p: Project, c: Clip): number {
  const mi = p.tracks.findIndex((t) => t.id === mainTrack(p).id);
  const i = p.tracks.findIndex((t) => t.id === c.trackId);
  return i <= mi ? mi - i : 1000 + i;
}

/**
 * Numbers every video and photo clip as a slot, by start time and then by track from the main one up, and marks the
 * project as a template. Returns the number of slots.
 */
export function markSlots(p: Project, name: string): number {
  const list = p.clips.filter(isSlotKind).sort((a, b) => a.start - b.start || rank(p, a) - rank(p, b));
  list.forEach((c, i) => {
    c.slot = i + 1;
    delete c.slotFilled;
  });
  for (const c of p.clips) if (!isSlotKind(c)) delete c.slot;
  p.template = { name };
  return list.length;
}

/** The project's slots in number order. */
export function templateSlots(p: Project): TemplateSlot[] {
  return p.clips
    .filter((c) => c.slot && isSlotKind(c))
    .sort((a, b) => a.slot! - b.slot!)
    .map((c) => ({ clipId: c.id, n: c.slot!, start: c.start, duration: c.duration, filled: !!c.slotFilled }));
}

/** A copy of a template for a new project: fresh ids for the project and every clip, layout groups kept together. */
export function instantiateTemplate(t: Project, name: string): Project {
  const p = clone(t);
  const now = Date.now();
  p.id = uid('p');
  p.name = name;
  p.createdAt = now;
  p.updatedAt = now;
  const ids = new Map<Id, Id>();
  const groups = new Map<string, string>();
  for (const c of p.clips) {
    const id = uid('c');
    ids.set(c.id, id);
    c.id = id;
    if (c.layout) {
      if (!groups.has(c.layout.group)) groups.set(c.layout.group, uid('lay'));
      c.layout.group = groups.get(c.layout.group)!;
    }
  }
  return p;
}

export interface NewMedia {
  id: Id;
  kind: 'video' | 'image';
  name?: string;
  /** Seconds; 0 for photos. */
  duration: number;
  w: number;
  h: number;
}

/**
 * Puts other media in a video or photo clip and keeps the rest of the clip. Crops keep their shape on the new picture,
 * layouts are fitted again, and a video shorter than the clip is slowed to fill it. Returns false if nothing changed.
 */
export function replaceMedia(p: Project, id: Id, m: NewMedia, sizeOf: SizeOf): boolean {
  const c = clipById(p, id);
  if (!c || !isSlotKind(c) || !m.w || !m.h) return false;
  const old = c.mediaId ? sizeOf(c.mediaId) : null;
  // The crop's shape in pixels, carried over to the new picture.
  if (c.crop && !c.layout) {
    if (old) {
      const r = (c.crop.w * old.w) / (c.crop.h * old.h);
      c.crop = { ...cropForRatio(r, m.w, m.h), ratio: c.crop.ratio };
    } else delete c.crop;
  }
  if (c.layout?.fit === 'fill') delete c.crop;
  c.mediaId = m.id;
  c.kind = m.kind;
  if (m.name) c.name = m.name;
  c.inPoint = 0;
  delete c.reversed;
  delete c.freeze;
  delete c.beats;
  delete c.autoBeats;
  if (m.kind === 'image') {
    c.speed = 1;
    delete c.speedCurve;
    delete c.muted;
  } else if (m.duration < c.duration * c.speed - 1e-3) {
    // Not enough footage: slow it down so it still fills the slot.
    delete c.speedCurve;
    c.speed = Math.max(0.1, m.duration / c.duration);
  }
  if (c.slot) c.slotFilled = true;
  if (c.layout) {
    const lookup: SizeOf = (mid) => (mid === m.id ? { w: m.w, h: m.h } : sizeOf(mid));
    updateLayout(p, c.layout.group, {}, lookup);
  }
  return true;
}

/** Fills the empty slots, in number order, with the media given; returns how many were filled. */
export function fillSlots(p: Project, media: NewMedia[], sizeOf: SizeOf): number {
  const open = templateSlots(p).filter((s) => !s.filled);
  let n = 0;
  for (const s of open) {
    const m = media[n];
    if (!m) break;
    if (replaceMedia(p, s.clipId, m, sizeOf)) n++;
  }
  return n;
}

/** Takes the template marks off, so the project is an ordinary one. */
export function finishTemplate(p: Project): boolean {
  if (!p.template && !p.clips.some((c) => c.slot)) return false;
  delete p.template;
  for (const c of p.clips) {
    delete c.slot;
    delete c.slotFilled;
  }
  return true;
}

/** Media ids a project needs, for keeping them with a saved template. */
export function mediaIdsOf(p: Project): Id[] {
  const ids = new Set<Id>();
  for (const c of p.clips) if (c.mediaId) ids.add(c.mediaId);
  for (const c of p.clips) if (c.reversed) ids.add(c.reversed.mediaId);
  for (const c of p.clips) if (c.background?.mediaId) ids.add(c.background.mediaId);
  if (p.background.mediaId) ids.add(p.background.mediaId);
  return [...ids];
}
