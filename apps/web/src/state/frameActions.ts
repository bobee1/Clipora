import { canSwitchTrack, clipById, clipEnd, mainTrack, rotateClips, switchTrack, setCrop, toggleFlip, type Clip, type ClipCrop, type Id } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, getPlayhead, toast } from './editor';
import { player } from '../engine/player';

const FLIPPABLE = new Set(['video', 'image', 'sticker', 'visualizer']);
const TURNABLE = new Set(['video', 'image', 'sticker', 'text', 'color', 'visualizer']);

/** Selected clips of the given kinds, or else the main track's picture under the playhead. */
function targets(kinds: Set<string>): Clip[] {
  const s = editor.get();
  const p = s.project;
  const sel = s.selection.map((id) => clipById(p, id)).filter((c): c is Clip => !!c && kinds.has(c.kind));
  if (sel.length) return sel;
  const t = getPlayhead();
  const main = mainTrack(p).id;
  const under = p.clips.find((c) => c.trackId === main && c.start <= t + 1e-6 && clipEnd(c) > t + 1e-6);
  return under && kinds.has(under.kind) && (under.kind === 'video' || under.kind === 'image') ? [under] : [];
}

export function flipSelection(axis: 'h' | 'v'): void {
  const list = targets(FLIPPABLE);
  if (!list.length) {
    toast('Select a video, photo or sticker to ' + (axis === 'h' ? 'mirror' : 'flip') + ' it');
    return;
  }
  const ids = list.map((c) => c.id);
  edit((p) => toggleFlip(p, ids, axis) > 0);
}

export function rotateSelection(): void {
  const list = targets(TURNABLE);
  if (!list.length) {
    toast('Select a clip to rotate it');
    return;
  }
  const ids = list.map((c) => c.id);
  edit((p) => rotateClips(p, ids, 90) > 0);
}

// ---------- crop ----------

interface CropState {
  clipId: Id | null;
}
export const cropStore = createStore<CropState>({ clipId: null });
export const useCropClip = () => useStore(cropStore, (s) => s.clipId);

/** The video or photo the crop window would open on, if any. */
export function cropTarget(): Clip | undefined {
  return targets(new Set(['video', 'image'])).find((c) => c.kind === 'video' || c.kind === 'image');
}

/** Opens the crop window on the selected video or photo, moving the playhead into it if it's outside. */
export function openCrop(): void {
  const c = cropTarget();
  if (!c) {
    toast('Select a video or photo to crop it');
    return;
  }
  const t = getPlayhead();
  if (t < c.start || t >= clipEnd(c) - 1e-3) player.seek(c.start + Math.min(0.5, c.duration / 2));
  player.pause();
  cropStore.set({ clipId: c.id });
}

export function closeCrop(): void {
  cropStore.set({ clipId: null });
}

export function applyCrop(id: Id, crop: ClipCrop | null): void {
  edit((p) => setCrop(p, id, crop));
  cropStore.set({ clipId: null });
}

/** Switches the selected picture clips between the main track and an overlay, keeping their edits. */
export function switchSelectionTrack(ids?: Id[]): void {
  const p = editor.get().project;
  const list = (ids ?? editor.get().selection).map((id) => clipById(p, id)).filter((c): c is Clip => !!c && canSwitchTrack(p, c));
  if (!list.length) {
    toast('Select a video, photo or colour clip on the main track or an overlay');
    return;
  }
  let r = { toOverlay: 0, toMain: 0 };
  edit((d) => {
    r = switchTrack(d, list.map((c) => c.id));
    return r.toOverlay + r.toMain > 0;
  }, list.map((c) => c.id));
  const n = (k: number) => (k === 1 ? '1 clip' : `${k} clips`);
  const parts = [r.toOverlay ? `${n(r.toOverlay)} moved to an overlay` : '', r.toMain ? `${n(r.toMain)} moved into the main track` : ''].filter(Boolean);
  if (parts.length) toast(parts.join(', ') + '.');
}
