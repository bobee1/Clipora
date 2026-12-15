import {
  clipById,
  clone,
  createProject,
  nextOnMain,
  projectDuration,
  type Id,
  type Project,
} from '@clipora/core';
import { createStore, useStore } from './createStore';

export type AssetTab = 'media' | 'audio' | 'text' | 'stickers' | 'effects' | 'transitions' | 'filters' | 'adjust' | 'layout';

export interface EditorState {
  project: Project;
  selection: Id[];
  playing: boolean;
  /** Timeline zoom in pixels per second. */
  zoom: number;
  snapping: boolean;
  assetTab: AssetTab;
  inspectorTab: string;
  canUndo: boolean;
  canRedo: boolean;
  /** Bumped when imported media finishes loading something (thumbnails, waveforms). */
  mediaVersion: number;
  toast: { text: string; id: number } | null;
  /** Edge or clip the timeline is snapping to while dragging, for the guide line. */
  snapGuide: number | null;
  /** The cut whose transition is selected, named by the clip on its left. Clip selection is empty while it is set. */
  transitionSel: Id | null;
  /** The timeline marker being edited, if any. */
  markerSel: Id | null;
}

export const editor = createStore<EditorState>({
  project: createProject(),
  selection: [],
  playing: false,
  zoom: 60,
  snapping: true,
  assetTab: 'media',
  inspectorTab: '',
  canUndo: false,
  canRedo: false,
  mediaVersion: 0,
  toast: null,
  snapGuide: null,
  transitionSel: null,
  markerSel: null,
});

export const useEditor = <T>(sel: (s: EditorState) => T): T => useStore(editor, sel);

// ---------- playhead (kept outside React state: it changes every frame) ----------

let playhead = 0;
const playheadSubs = new Set<(t: number) => void>();

export function getPlayhead(): number {
  return playhead;
}

export function setPlayhead(t: number): void {
  const d = projectDuration(editor.get().project);
  playhead = Math.max(0, Math.min(t, d));
  playheadSubs.forEach((f) => f(playhead));
}

export function onPlayhead(fn: (t: number) => void): () => void {
  playheadSubs.add(fn);
  return () => playheadSubs.delete(fn);
}

// ---------- history ----------

const LIMIT = 200;
let undoStack: string[] = [];
let redoStack: string[] = [];
let gestureBase: Project | null = null;
let gestureChanged = false;
const changeSubs = new Set<(p: Project) => void>();

/** Called after every committed change, for autosave. */
export function onProjectChange(fn: (p: Project) => void): () => void {
  changeSubs.add(fn);
  return () => changeSubs.delete(fn);
}

function emitChange(p: Project): void {
  changeSubs.forEach((f) => f(p));
}

function syncFlags(): void {
  editor.set({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 });
}

function pruneSelection(p: Project, sel: Id[]): Id[] {
  return sel.filter((id) => clipById(p, id));
}

/** Keeps the selected cut only while its clip is still followed by another on the main track. */
function pruneCut(p: Project): Id | null {
  const id = editor.get().transitionSel;
  if (!id) return null;
  const c = clipById(p, id);
  return c && nextOnMain(p, c) ? id : null;
}

/** Loads a project into the editor, clearing history. */
export function loadProject(p: Project): void {
  undoStack = [];
  redoStack = [];
  gestureBase = null;
  editor.set({ project: p, selection: [], playing: false, canUndo: false, canRedo: false, snapGuide: null, transitionSel: null, markerSel: null });
  setPlayhead(0);
}

/**
 * Applies an edit. The function gets a copy of the project to change; returning false cancels the edit.
 * Each call is one undo step.
 */
export function edit(fn: (draft: Project) => boolean | void, selection?: Id[]): boolean {
  if (gestureBase) endGesture();
  const before = editor.get().project;
  const draft = clone(before);
  if (fn(draft) === false) return false;
  const a = JSON.stringify(before);
  const b = JSON.stringify(draft);
  if (a === b) {
    if (selection) editor.set(selection.length ? { selection, transitionSel: null } : { selection });
    return false;
  }
  undoStack.push(a);
  if (undoStack.length > LIMIT) undoStack.shift();
  redoStack = [];
  draft.updatedAt = Date.now();
  const nextSel = pruneSelection(draft, selection ?? editor.get().selection);
  editor.set({ project: draft, selection: nextSel, transitionSel: nextSel.length ? null : pruneCut(draft) });
  syncFlags();
  setPlayhead(getPlayhead());
  emitChange(draft);
  return true;
}

/** Starts a drag or slider gesture: updates during it are computed from this starting point and make one undo step. */
export function beginGesture(): void {
  gestureBase = clone(editor.get().project);
  gestureChanged = false;
}

export function gestureUpdate(fn: (draft: Project) => boolean | void): void {
  if (!gestureBase) beginGesture();
  const draft = clone(gestureBase!);
  if (fn(draft) === false) return;
  gestureChanged = true;
  editor.set({ project: draft, selection: pruneSelection(draft, editor.get().selection), transitionSel: pruneCut(draft) });
}

export function endGesture(): void {
  if (!gestureBase) return;
  const base = gestureBase;
  gestureBase = null;
  const cur = editor.get().project;
  const a = JSON.stringify(base);
  if (!gestureChanged || a === JSON.stringify(cur)) {
    editor.set({ snapGuide: null });
    return;
  }
  undoStack.push(a);
  if (undoStack.length > LIMIT) undoStack.shift();
  redoStack = [];
  cur.updatedAt = Date.now();
  editor.set({ snapGuide: null });
  syncFlags();
  setPlayhead(getPlayhead());
  emitChange(cur);
}

export function cancelGesture(): void {
  if (!gestureBase) return;
  editor.set({ project: gestureBase, snapGuide: null });
  gestureBase = null;
}

export function undo(): void {
  if (gestureBase) endGesture();
  const prev = undoStack.pop();
  if (!prev) return;
  redoStack.push(JSON.stringify(editor.get().project));
  const p = JSON.parse(prev) as Project;
  editor.set({ project: p, selection: pruneSelection(p, editor.get().selection), transitionSel: pruneCut(p) });
  syncFlags();
  setPlayhead(getPlayhead());
  emitChange(p);
}

export function redo(): void {
  const next = redoStack.pop();
  if (!next) return;
  undoStack.push(JSON.stringify(editor.get().project));
  const p = JSON.parse(next) as Project;
  editor.set({ project: p, selection: pruneSelection(p, editor.get().selection), transitionSel: pruneCut(p) });
  syncFlags();
  setPlayhead(getPlayhead());
  emitChange(p);
}

let toastId = 0;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string, ms = 3200): void {
  clearTimeout(toastTimer);
  editor.set({ toast: { text, id: ++toastId } });
  toastTimer = setTimeout(() => editor.set({ toast: null }), ms);
}

export function select(ids: Id[]): void {
  editor.set({ selection: ids, inspectorTab: '', transitionSel: null, markerSel: null });
}

export function bumpMedia(): void {
  editor.set((s) => ({ mediaVersion: s.mediaVersion + 1 }));
}
