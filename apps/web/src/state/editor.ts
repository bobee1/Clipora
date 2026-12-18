import {
  clipById,
  clipEnd,
  clone,
  compoundProject,
  storeCompound,
  createProject,
  nextOnMain,
  projectDuration,
  type Id,
  type Project,
  followMain,
} from '@clipora/core';
import { createStore, useStore } from './createStore';

export type AssetTab = 'media' | 'audio' | 'text' | 'stickers' | 'effects' | 'transitions' | 'filters' | 'adjust' | 'layout' | 'brand';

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
  /** The compound clips open for editing, outermost first; empty while the whole project is shown. */
  compoundPath: { id: Id; name: string }[];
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
  compoundPath: [],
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
  levels = [];
  undoStack = [];
  redoStack = [];
  gestureBase = null;
  editor.set({ project: p, selection: [], playing: false, canUndo: false, canRedo: false, snapGuide: null, transitionSel: null, markerSel: null, compoundPath: [] });
  setPlayhead(0);
}

// ---------- compound clips ----------

/** One open compound clip: the timeline it sits in, and that timeline's history and place, to go back to. */
interface Level {
  parent: Project;
  id: Id;
  name: string;
  undo: string[];
  redo: string[];
  playhead: number;
}
let levels: Level[] = [];

/** Settings of the whole project that can be changed while a compound is open, carried back out. */
const PROJECT_KEYS = ['name', 'ratio', 'width', 'height', 'fps', 'background', 'mainMagnet', 'linkClips', 'luts'] as const;

/** The parent timeline with the open compound's edits written back into it. */
function merged(lv: Level, inner: Project): Project {
  const out = clone(lv.parent);
  for (const k of PROJECT_KEYS) {
    if (inner[k] === undefined) delete (out as unknown as Record<string, unknown>)[k];
    else (out as unknown as Record<string, unknown>)[k] = clone(inner[k]);
  }
  storeCompound(out, lv.id, inner);
  return out;
}

function syncPath(): void {
  editor.set({ compoundPath: levels.map((l) => ({ id: l.id, name: l.name })) });
}

/** Opens a compound clip's own timeline for editing in place of the one it sits in. */
export function openCompound(id: Id): boolean {
  if (gestureBase) endGesture();
  const p = editor.get().project;
  const c = clipById(p, id);
  if (!c || c.kind !== 'compound') return false;
  const ph = getPlayhead();
  levels.push({ parent: p, id, name: c.name, undo: undoStack, redo: redoStack, playhead: ph });
  undoStack = [];
  redoStack = [];
  const inner = compoundProject(p, c);
  editor.set({ project: inner, selection: [], transitionSel: null, markerSel: null, snapGuide: null });
  syncPath();
  syncFlags();
  // The playhead stays on the same frame when it was over the compound, and goes to its first shown frame otherwise.
  setPlayhead(ph >= c.start && ph < clipEnd(c) ? c.inPoint + (ph - c.start) : c.inPoint);
  return true;
}

/** Closes the innermost open compound: its edits go back into it as one undo step on the timeline around it. */
export function closeCompound(): boolean {
  const lv = levels[levels.length - 1];
  if (!lv) return false;
  if (gestureBase) endGesture();
  const inner = editor.get().project;
  const out = merged(lv, inner);
  levels.pop();
  undoStack = lv.undo;
  redoStack = lv.redo;
  const before = JSON.stringify(lv.parent);
  const changed = before !== JSON.stringify(out);
  if (changed) {
    undoStack.push(before);
    if (undoStack.length > LIMIT) undoStack.shift();
    redoStack = [];
    out.updatedAt = Date.now();
  }
  const c = clipById(out, lv.id);
  const ti = getPlayhead();
  editor.set({ project: out, selection: c ? [lv.id] : [], transitionSel: null, markerSel: null, snapGuide: null });
  syncPath();
  syncFlags();
  setPlayhead(c ? Math.min(clipEnd(c) - 1 / out.fps, Math.max(c.start, c.start + ti - c.inPoint)) : lv.playhead);
  if (changed) emitChange(out);
  return true;
}

/** Closes every open compound, back to the whole project. */
export function closeAllCompounds(): void {
  while (closeCompound());
}

/** Goes back out to a level of the breadcrumb: 0 is the whole project. */
export function closeCompoundsTo(depth: number): void {
  while (levels.length > depth && closeCompound());
}

/** The whole project as it stands, with any open compound's edits written back: what is saved and exported. */
export function rootProject(): Project {
  let p = editor.get().project;
  for (let i = levels.length - 1; i >= 0; i--) {
    const out = merged(levels[i]!, p);
    out.updatedAt = Math.max(out.updatedAt, p.updatedAt);
    p = out;
  }
  return p;
}

/**
 * Gives the unchanged clips and tracks of `next` the very objects they had in `prev`, so the timeline, the
 * preview's caches and anything else keyed on them can tell at once that nothing changed.
 */
function share(prev: Project, next: Project): void {
  const pc = new Map(prev.clips.map((c) => [c.id, c]));
  for (let i = 0; i < next.clips.length; i++) {
    const c = next.clips[i]!;
    const o = pc.get(c.id);
    if (o && o !== c && JSON.stringify(o) === JSON.stringify(c)) next.clips[i] = o;
  }
  const pt = new Map(prev.tracks.map((t) => [t.id, t]));
  for (let i = 0; i < next.tracks.length; i++) {
    const t = next.tracks[i]!;
    const o = pt.get(t.id);
    if (o && o !== t && JSON.stringify(o) === JSON.stringify(t)) next.tracks[i] = o;
  }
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
  followMain(before, draft);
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
  share(before, draft);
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
  followMain(gestureBase!, draft);
  gestureChanged = true;
  share(editor.get().project, draft);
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
  share(editor.get().project, p);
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
  share(editor.get().project, p);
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
