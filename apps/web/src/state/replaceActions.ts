/**
 * Replace clip: the dialog's state and the edit that puts another file in a video, photo or sound clip.
 */
import { canReplaceWith, clipById, replaceClip, spanFor, templateSlots, tooShort, type Clip, type Id, type MediaAsset, type NewMedia, type ReplaceOptions, type ReplaceResult } from '@clipora/core';
import { edit, editor, toast } from './editor';
import { getMedia } from '../media/library';
import { mediaSize } from '../ui/LayoutPanel';
import { createStore, useStore } from './createStore';
import { applyProcessing } from './motionActions';

/** The clip being replaced, and the file already picked for it (from a drop), if any. */
export const replaceStore = createStore<{ clipId: Id | null; mediaId: Id | null }>({ clipId: null, mediaId: null });
export const useReplace = () => useStore(replaceStore, (s) => s);
export const useReplaceClip = () => useStore(replaceStore, (s) => s.clipId);
export const openReplace = (clipId: Id, mediaId: Id | null = null) => replaceStore.set({ clipId, mediaId });
export const closeReplace = () => replaceStore.set({ clipId: null, mediaId: null });

export function newMediaOf(a: MediaAsset | undefined): NewMedia | null {
  if (!a) return null;
  return { id: a.id, kind: a.kind, name: a.name, duration: a.duration, w: a.width, h: a.height };
}

/** Whether a library file can go into the clip. */
export function fitsClip(c: Clip, a: MediaAsset): boolean {
  return canReplaceWith(c, a.kind) && !a.derived && a.id !== c.mediaId;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const s1 = (v: number) => `${v.toFixed(1)} s`;

/** What the replace did, in words, for the note after it. */
export function replaceNote(name: string, r: ReplaceResult): string {
  const parts = [`Replaced with ${name}`];
  if (r.slowedTo !== undefined) parts[0] += `. It's shorter, so it plays at ${pct(r.slowedTo)} speed to fill the clip`;
  if (r.shortenedTo !== undefined) parts[0] += `. The clip is now ${s1(r.shortenedTo)} long`;
  if (r.dropped.length) parts.push(`${cap(list(r.dropped))} came from the old file and ${r.dropped.length === 1 ? 'was' : 'were'} taken off`);
  if (r.trackedOn) parts.push(`${r.trackedOn === 1 ? '1 clip follows' : `${r.trackedOn} clips follow`} the old picture's motion: track again to follow the new one`);
  if (r.reprocess) parts.push('Updating smooth slow motion, motion blur and quality for the new file');
  return parts.join('. ') + '.';
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);

/** Puts a library file in a clip in one undo step. Returns what happened, or null when nothing changed. */
export function replaceWith(clipId: Id, mediaId: Id, opts: ReplaceOptions = {}): ReplaceResult | null {
  const a = getMedia(mediaId)?.asset;
  const m = newMediaOf(a);
  if (!a || !m) return null;
  let res: ReplaceResult | null = null;
  const ok = edit((d) => !!(res = replaceClip(d, clipId, m, mediaSize, opts)), [clipId]);
  if (!ok || !res) return null;
  const r = res as ReplaceResult;
  toast(replaceNote(a.name, r), r.dropped.length || r.trackedOn || r.slowedTo !== undefined ? 6000 : 3000);
  if (r.reprocess && clipById(editor.get().project, clipId)?.kind === 'video') void applyProcessing(clipId);
  const p = editor.get().project;
  if (p.template && templateSlots(p).every((s) => s.filled)) toast('All spots filled. Press Done when it looks right.', 4000);
  return r;
}

/**
 * Starts replacing a clip with a picked file: a photo, or a file that fits exactly, goes straight in; a longer file
 * opens the part picker and a shorter one the choice between slowing down and shortening. Returns false if the file
 * can't go into the clip.
 */
export function startReplace(clipId: Id, mediaId: Id): boolean {
  const c = clipById(editor.get().project, clipId);
  const a = getMedia(mediaId)?.asset;
  if (!c || !a || !canReplaceWith(c, a.kind)) return false;
  if (a.kind === 'image' || (!tooShort(c, a) && a.duration - spanFor(c, a) < 0.05)) {
    if (replaceWith(clipId, mediaId)) closeReplace();
    return true;
  }
  openReplace(clipId, mediaId);
  return true;
}
