/**
 * In and out marks on files in the media, kept on this device, and the file preview that sets them.
 */
import { hasMarks, markIn, markOut, markedPart, type MediaAsset, type MediaMarks } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { clipLength } from './prefs';
import { editor } from './editor';

const KEY = 'clipora.marks';

function load(): Record<string, MediaMarks> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

export const marksStore = createStore<{ marks: Record<string, MediaMarks> }>({ marks: load() });
export const useMarks = (id: string | null | undefined) => useStore(marksStore, (s) => (id ? s.marks[id] : undefined));

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(marksStore.get().marks));
  } catch {
    // Storage full or blocked: marks last until the page closes.
  }
}

function put(id: string, m: MediaMarks | null): void {
  const marks = { ...marksStore.get().marks };
  if (m && hasMarks(m)) marks[id] = m;
  else delete marks[id];
  marksStore.set({ marks });
  save();
}

export const marksOf = (id: string): MediaMarks | undefined => marksStore.get().marks[id];
/** Marks sit on whole frames of the project, so a part's length is a whole number of frames. */
export const onFrame = (t: number) => {
  const fps = editor.get().project.fps || 30;
  return Math.round(t * fps) / fps;
};
export const setIn = (a: MediaAsset, t: number) => put(a.id, markIn(marksOf(a.id), onFrame(t), a.duration));
export const setOut = (a: MediaAsset, t: number) => put(a.id, markOut(marksOf(a.id), Math.min(a.duration, onFrame(t)), a.duration));
export const clearMarks = (id: string) => put(id, null);

/** Where a new clip of this file starts in it and how long it is, after its marks. */
export function partFor(a: MediaAsset): { inPoint: number; duration: number } {
  return markedPart(a.kind, a.duration, marksOf(a.id), clipLength(a));
}

// ---------- the preview ----------

export const viewerStore = createStore<{ mediaId: string | null }>({ mediaId: null });
export const useViewer = () => useStore(viewerStore, (s) => s.mediaId);
export const openViewer = (mediaId: string) => viewerStore.set({ mediaId });
export const closeViewer = () => viewerStore.set({ mediaId: null });
