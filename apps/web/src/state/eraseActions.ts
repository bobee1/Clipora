/**
 * AI remove: the brush on the preview, its marks on the clip, and taking out what they cover. A photo is cleaned at
 * once after each stroke, into a copy of the file that the clip shows (the original is kept, so the marks can change
 * and Remove all puts it back). A video is cleaned when Remove is pressed, frame by frame, into its processed copy,
 * together with any other processing it has.
 */
import {
  addEraseStroke,
  clearErase,
  clipById,
  clipEnd,
  eraseBox,
  eraseKey,
  eraseOf,
  erasedUpToDate,
  erasePath,
  needsFollowing,
  processedUpToDate,
  setEraseFollow,
  sourceTime,
  startTrack,
  anchorToFirst,
  trackable,
  trackNext,
  undoEraseStroke,
  ERASE_DEFAULT_SIZE,
  type Clip,
  type EraseStroke,
} from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, getPlayhead, toast } from './editor';
import { addDerivedMedia } from './actions';
import { applyProcessing, processJob, stopProcessing } from './motionActions';
import { getMedia } from '../media/library';
import { cancelErase, eraseJob, erasePicture } from '../engine/erase';
import { grayFrame } from './trackActions';
import { closeVideo, openVideo } from '../media/derive';
import { FrameGrab } from '../media/frames';
import { toolFailure } from '../platform/offline';

/**
 * The time in the original file of what a video clip shows at timeline time t. A clip that plays its processed copy
 * is measured on the file the copy was made from, which is where the marks are followed and filled.
 */
export function originalTime(c: Clip, t: number): number {
  return sourceTime(c, Math.max(c.start, Math.min(clipEnd(c) - 1e-4, t))) + (c.processed?.from ?? 0);
}

interface EraseUi {
  /** Brush width, as a share of the picture's shorter side. */
  size: number;
  /** The brush takes marks away again instead of adding them. */
  keep: boolean;
}
export const eraseUi = createStore<EraseUi>({ size: ERASE_DEFAULT_SIZE, keep: false });
export const useEraseUi = <T,>(sel: (s: EraseUi) => T) => useStore(eraseUi, sel);

/** Cleaned copies of photos made in this session, by original and marks, so undo and redo are instant. */
const made = new Map<string, string>();
let running: Promise<void> | null = null;
let again = false;

/** Whether the clip shows what its marks ask for. */
export function eraseDone(c: Clip): boolean {
  return c.kind === 'image' ? erasedUpToDate(c) : !eraseOf(c) || (processedUpToDate(c) && !!c.processed?.erase);
}

/** A brush stroke finished on the preview. A photo is cleaned straight away. */
export function addStroke(clipId: string, s: EraseStroke): boolean {
  let ok = false;
  edit((d) => {
    const c = clipById(d, clipId);
    if (!c) return false;
    ok = addEraseStroke(c, s, c.kind === 'video' ? originalTime(c, getPlayhead()) : undefined);
    return ok;
  });
  if (ok) afterChange(clipId);
  return ok;
}

export function undoStroke(clipId: string): void {
  edit((d) => {
    const c = clipById(d, clipId);
    return c ? undoEraseStroke(c) : false;
  });
  afterChange(clipId);
}

/** Takes every mark away and puts the clip back on its original picture. */
export function removeAll(clipId: string): void {
  const c = clipById(editor.get().project, clipId);
  if (!c) return;
  if (c.kind === 'image') {
    edit((d) => {
      const cc = clipById(d, clipId);
      if (!cc) return false;
      const changed = clearErase(cc);
      if (cc.erased) {
        cc.mediaId = cc.erased.mediaId;
        delete cc.erased;
        return true;
      }
      return changed;
    });
    return;
  }
  edit((d) => {
    const cc = clipById(d, clipId);
    return cc ? clearErase(cc) : false;
  });
  // A video's copy is made again without the marks (or the clip goes back to its file when nothing else needs one).
  if (c.processed?.erase) void applyProcessing(clipId);
}

function afterChange(clipId: string): void {
  const c = clipById(editor.get().project, clipId);
  if (c?.kind === 'image') void cleanPhoto(clipId);
}

/** Video: whether the marks follow the object under them as it moves. */
export function setFollow(clipId: string, on: boolean): void {
  edit((d) => {
    const c = clipById(d, clipId);
    return c ? setEraseFollow(c, on) : false;
  });
}

/** Starts taking out what the marks cover: a photo now, a video's frames in its processed copy. */
export async function runErase(clipId: string): Promise<void> {
  const c = clipById(editor.get().project, clipId);
  if (!c) return;
  if (c.kind === 'image') return cleanPhoto(clipId);
  if (c.kind !== 'video') return;
  if (!eraseOf(c)) {
    toast('Brush over what to remove first');
    return;
  }
  if (needsFollowing(c.erase)) {
    const ok = await followObject(clipId);
    if (!ok) return;
  }
  await applyProcessing(clipId);
}

let stopFollow = false;

export function stopErase(): void {
  stopFollow = true;
  cancelErase();
  if (processJob.get().phase === 'working') stopProcessing();
}

/** How often the object is looked for while following it, a second. Between those times its place is blended. */
const FOLLOW_RATE = 15;

/**
 * Follows the marked object through the part of the video the clip uses (with the same room either side as its
 * processed copy), from the frame the marks were drawn on, and keeps the path on the clip. False when it couldn't.
 */
export async function followObject(clipId: string): Promise<boolean> {
  const c = clipById(editor.get().project, clipId);
  const e = c ? eraseOf(c) : null;
  if (!c || c.kind !== 'video' || !e) return false;
  const origId = c.processed?.mediaId ?? c.mediaId;
  const m = getMedia(origId);
  const box = eraseBox(e);
  if (!m || !box) return false;
  const origIn = c.inPoint + (c.processed?.from ?? 0);
  const span = sourceTime(c, clipEnd(c)) - c.inPoint;
  const dur = m.asset.duration || origIn + span;
  const from = Math.max(0, origIn - 0.2);
  const to = Math.min(dur, origIn + span + 0.2);
  const at = Math.max(from, Math.min(to, e.at ?? originalTime(c, getPlayhead())));
  const want = eraseKey({ ...e, path: undefined });
  stopFollow = false;
  eraseJob.set({ phase: 'working', clipId, label: 'Following the object', progress: 0 });
  const v = await openVideo(m.url).catch(() => null);
  if (!v) {
    eraseJob.set({ phase: 'idle', clipId: null, label: '', progress: 0 });
    toast('Could not open the video');
    return false;
  }
  let grab: FrameGrab | null = null;
  try {
    grab = await FrameGrab.open(m.blob, v);
    const ctx = new OffscreenCanvas(16, 16).getContext('2d', { willReadFrequently: true })!;
    const end = Math.max(0, v.duration - 0.001);
    const frame = async (t: number) => grayFrame(await grab!.at(Math.min(end, Math.max(0, t))), ctx);
    const g0 = await frame(at);
    const first = { cx: box.cx * g0.w, cy: box.cy * g0.h, w: Math.max(4, box.w * g0.w), h: Math.max(4, box.h * g0.h) };
    if (!trackable(startTrack(g0, first))) {
      toast('There is nothing to follow under the marks: brush over the object itself', 5000);
      return false;
    }
    const dt = 1 / FOLLOW_RATE;
    const fwd: number[] = [];
    const back: number[] = [];
    for (let t = at + dt; t < to; t += dt) fwd.push(t);
    if (to - at > 1e-3) fwd.push(to);
    for (let t = at - dt; t > from; t -= dt) back.push(t);
    if (at - from > 1e-3) back.push(from);
    const total = Math.max(1, fwd.length + back.length);
    let done = 0;
    const samples = [{ t: at, dx: 0, dy: 0, s: 1 }];
    for (const dir of [fwd, back]) {
      const st = startTrack(g0, first);
      for (const t of dir) {
        if (stopFollow) return false;
        const g = await frame(t);
        trackNext(st, g);
        // The marks' object keeps its look, so pull the box back onto it as first drawn, which stops slow creep.
        const r = anchorToFirst(st, g);
        samples.push({ t, dx: r.cx / g.w - box.cx, dy: r.cy / g.h - box.cy, s: r.s });
        eraseJob.set({ phase: 'working', clipId, label: 'Following the object', progress: ++done / total });
      }
    }
    const path = erasePath(samples);
    let kept = false;
    edit((d) => {
      const cc = clipById(d, clipId);
      // Only onto the marks it was followed for.
      if (!cc?.erase || eraseKey({ ...cc.erase, path: undefined }) !== want) return false;
      cc.erase = { ...cc.erase, path };
      kept = true;
    });
    return kept;
  } catch (err) {
    toast('Could not follow the object: ' + (err as Error).message, 5000);
    return false;
  } finally {
    grab?.close();
    closeVideo(v);
    eraseJob.set({ phase: 'idle', clipId: null, label: '', progress: 0 });
  }
}

/** Cleans a photo for its marks; strokes added while it works are taken in by one more run. */
function cleanPhoto(clipId: string): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await cleanPhotoOnce(clipId);
      } while (again);
    } finally {
      running = null;
      eraseJob.set({ phase: 'idle', clipId: null, label: '', progress: 0 });
    }
  })();
  return running;
}

async function cleanPhotoOnce(clipId: string): Promise<void> {
  const c = clipById(editor.get().project, clipId);
  if (!c || c.kind !== 'image' || erasedUpToDate(c)) return;
  const orig = c.erased?.mediaId ?? c.mediaId;
  const want = eraseOf(c);
  if (!orig) return;
  if (!want) {
    edit((d) => {
      const cc = clipById(d, clipId);
      if (!cc?.erased) return false;
      cc.mediaId = cc.erased.mediaId;
      delete cc.erased;
    });
    return;
  }
  const key = `${orig}|${eraseKey(want)}`;
  let id = made.get(key);
  if (!id || !getMedia(id)) {
    const m = getMedia(orig);
    if (!m?.image) {
      toast('The photo is not loaded yet');
      return;
    }
    if (m.anim) {
      toast('AI remove works on still photos, not moving pictures');
      return;
    }
    eraseJob.set({ phase: 'working', clipId, label: 'Removing', progress: 0 });
    try {
      const out = await erasePicture(m.image, m.image.width, m.image.height, want, undefined, (label, progress) =>
        eraseJob.set({ phase: 'working', clipId, label, progress }),
      );
      const blob = await out.convertToBlob({ type: 'image/png' });
      const base = m.asset.name.replace(/\.[^.]+$/, '');
      const asset = await addDerivedMedia(new File([blob], `${base} (AI remove).png`, { type: 'image/png' }));
      id = asset.id;
      made.set(key, id);
    } catch (e) {
      if ((e as Error).message !== 'Stopped') toast(toolFailure('Could not remove it: ', (e as Error).message), 5000);
      return;
    }
  }
  const copy = id;
  edit((d) => {
    const cc = clipById(d, clipId);
    if (!cc) return false;
    // Only if the marks are still the ones the copy was made from; newer strokes get their own run.
    if (eraseKey(eraseOf(cc)) !== eraseKey(want) || (cc.erased?.mediaId ?? cc.mediaId) !== orig) return false;
    cc.erased = { mediaId: orig, erase: structuredClone(want) };
    cc.mediaId = copy;
  });
}

export { eraseJob };
