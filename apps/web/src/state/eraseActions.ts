/**
 * AI remove: the brush on the preview, its marks on the clip, and taking out what they cover. A photo is cleaned at
 * once after each stroke, into a copy of the file that the clip shows (the original is kept, so the marks can change
 * and Remove all puts it back). A video is cleaned when Remove is pressed, frame by frame, into its processed copy,
 * together with any other processing it has.
 */
import { addEraseStroke, clearErase, clipById, eraseKey, eraseOf, erasedUpToDate, processedUpToDate, undoEraseStroke, ERASE_DEFAULT_SIZE, type Clip, type EraseStroke } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, toast } from './editor';
import { addDerivedMedia } from './actions';
import { applyProcessing, processJob, stopProcessing } from './motionActions';
import { getMedia } from '../media/library';
import { cancelErase, eraseJob, erasePicture } from '../engine/erase';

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
    ok = addEraseStroke(c, s);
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

/** Starts taking out what the marks cover: a photo now, a video's frames in its processed copy. */
export function runErase(clipId: string): Promise<void> {
  const c = clipById(editor.get().project, clipId);
  if (!c) return Promise.resolve();
  if (c.kind === 'image') return cleanPhoto(clipId);
  if (c.kind === 'video') {
    if (!eraseOf(c)) {
      toast('Brush over what to remove first');
      return Promise.resolve();
    }
    return applyProcessing(clipId);
  }
  return Promise.resolve();
}

export function stopErase(): void {
  cancelErase();
  if (processJob.get().phase === 'working') stopProcessing();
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
      if ((e as Error).message !== 'Stopped') toast('Could not remove it: ' + (e as Error).message, 5000);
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
