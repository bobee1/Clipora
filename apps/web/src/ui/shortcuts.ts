import { copyKeyframes, pasteKeyframes } from '../state/keyClipboard';
import { projectDuration, moveClips, applyKeyChanges, assignKeys, keymapChanges, type Keymap } from '@clipora/core';
import { edit, editor, getPlayhead, redo, select, toast, undo } from '../state/editor';
import { addText, deleteSelection, duplicateSelection, importFiles, saveNow, selectAll, splitAtPlayhead } from '../state/actions';
import { player } from '../engine/player';
import { canSeparate, separateAudio, soundClipAt, toggleBeatAtPlayhead } from '../state/audioActions';
import {
  addMarkerAtPlayhead,
  copySelection,
  cutSelection,
  deleteToPlayhead,
  freezeFrame,
  pasteClipboard,
  rippleDeleteSelection,
  toggleMainMagnet,
} from '../state/timelineActions';
import { flipSelection, openCrop, rotateSelection, switchSelectionTrack } from '../state/frameActions';
import { breakApartCompound, createCompound } from '../state/compoundActions';
import { cutToCameraKey } from '../state/multicamActions';
import { pickFiles } from './AssetPanel';
import { copyAttributes, openPasteAttributes } from '../state/attributeActions';
import { createStore, useStore } from '../state/createStore';
import { togglePreviewAxis } from '../state/skim';
import { getTool, setTool } from '../state/tool';
import { openSettings } from './SettingsDialog';

/** Whether the shortcut sheet is open. */
export const sheetStore = createStore<{ open: boolean }>({ open: false });
export const useSheetOpen = () => useStore(sheetStore, (s) => s.open);
export const openShortcutSheet = () => sheetStore.set({ open: true });

/**
 * The keyboard map. Every shortcut lives here once: the editor's key handler runs it, and the shortcut sheet
 * and the Project tab list it. A combo is written like "Mod+Shift+Z"; Mod is Ctrl, or ⌘ on a Mac.
 */
export type ShortcutGroup = 'Playback' | 'Editing' | 'Timeline' | 'Clip' | 'Project';
export const SHORTCUT_GROUPS: ShortcutGroup[] = ['Playback', 'Editing', 'Timeline', 'Clip', 'Project'];

export interface Shortcut {
  id: string;
  group: ShortcutGroup;
  label: string;
  keys: string[];
  /** Runs it. Return false to let the key go through to the page. */
  run?: (e: KeyboardEvent) => boolean | void;
  /** Shown in the sheet only: handled by the part of the editor it belongs to. */
  info?: true;
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Calls the timeline's own zoom controls, which it registers while it is on screen. */
export const timelineCommands: { zoomIn?: () => void; zoomOut?: () => void; fit?: () => void } = {};

const step = (d: number) => {
  player.pause();
  player.seek(Math.max(0, Math.min(projectDuration(editor.get().project), getPlayhead() + d)));
};
const fps = () => editor.get().project.fps;

function edges(): number[] {
  const p = editor.get().project;
  const set = new Set<number>([0]);
  for (const c of p.clips) {
    set.add(+c.start.toFixed(4));
    set.add(+(c.start + c.duration).toFixed(4));
  }
  for (const m of p.markers ?? []) set.add(+m.t.toFixed(4));
  return [...set].sort((a, b) => a - b);
}
function jumpEdge(dir: 1 | -1) {
  const t = getPlayhead();
  const all = edges();
  const next = dir > 0 ? all.find((x) => x > t + 1e-3) : [...all].reverse().find((x) => x < t - 1e-3);
  if (next === undefined) return;
  player.pause();
  player.seek(next);
}

function nudge(frames: number): boolean {
  const sel = editor.get().selection;
  if (!sel.length) return false;
  const moved = edit((p) => moveClips(p, sel, frames / p.fps), sel);
  if (!moved) toast("Those clips can't move that way");
  return true;
}

export const SHORTCUTS: Shortcut[] = [
  // Playback
  { id: 'play', group: 'Playback', label: 'Play or pause', keys: ['Space'], run: () => player.toggle() },
  { id: 'pause', group: 'Playback', label: 'Pause', keys: ['K'], run: () => player.pause() },
  { id: 'play-l', group: 'Playback', label: 'Play', keys: ['L'], run: () => void (player.isPlaying() || player.play()) },
  { id: 'back5', group: 'Playback', label: 'Back 5 seconds', keys: ['J'], run: () => step(-5) },
  { id: 'frame-back', group: 'Playback', label: 'Previous frame', keys: ['ArrowLeft'], run: () => step(-1 / fps()) },
  { id: 'frame-fwd', group: 'Playback', label: 'Next frame', keys: ['ArrowRight'], run: () => step(1 / fps()) },
  { id: 'sec-back', group: 'Playback', label: 'Back one second', keys: ['Shift+ArrowLeft'], run: () => step(-1) },
  { id: 'sec-fwd', group: 'Playback', label: 'Forward one second', keys: ['Shift+ArrowRight'], run: () => step(1) },
  { id: 'edge-prev', group: 'Playback', label: 'Previous cut or marker', keys: ['ArrowUp'], run: () => jumpEdge(-1) },
  { id: 'edge-next', group: 'Playback', label: 'Next cut or marker', keys: ['ArrowDown'], run: () => jumpEdge(1) },
  { id: 'start', group: 'Playback', label: 'Go to start', keys: ['Home'], run: () => step(-1e9) },
  { id: 'end', group: 'Playback', label: 'Go to end', keys: ['End'], run: () => step(1e9) },
  {
    id: 'fullscreen',
    group: 'Playback',
    label: 'Full screen preview',
    keys: ['Mod+Shift+F'],
    run: () => (document.querySelector('button[aria-label="Full screen preview"]') as HTMLButtonElement | null)?.click(),
  },

  // Editing
  { id: 'undo', group: 'Editing', label: 'Undo', keys: ['Mod+Z'], run: () => undo() },
  { id: 'redo', group: 'Editing', label: 'Redo', keys: ['Mod+Shift+Z', 'Mod+Y'], run: () => redo() },
  { id: 'copy', group: 'Editing', label: 'Copy', keys: ['Mod+C'], run: () => void copySelection() },
  { id: 'cut', group: 'Editing', label: 'Cut', keys: ['Mod+X'], run: () => cutSelection() },
  { id: 'paste', group: 'Editing', label: 'Paste at the playhead', keys: ['Mod+V'], run: () => pasteClipboard() },
  { id: 'copy-attrs', group: 'Editing', label: 'Copy attributes', keys: ['Mod+Alt+C'], run: () => void copyAttributes() },
  { id: 'paste-attrs', group: 'Editing', label: 'Paste attributes onto the selection', keys: ['Mod+Alt+V'], run: () => openPasteAttributes() },
  { id: 'copy-keys', group: 'Editing', label: 'Copy keyframes (Shift-click marks to copy only those)', keys: ['Mod+Shift+C'], run: () => void copyKeyframes() },
  { id: 'paste-keys', group: 'Editing', label: 'Paste keyframes at the playhead', keys: ['Mod+Shift+V'], run: () => void pasteKeyframes() },
  { id: 'duplicate', group: 'Editing', label: 'Duplicate', keys: ['Mod+D'], run: () => duplicateSelection() },
  { id: 'select-all', group: 'Editing', label: 'Select all', keys: ['Mod+A'], run: () => selectAll() },
  {
    id: 'deselect',
    group: 'Editing',
    label: 'Clear the selection (or leave the split tool)',
    keys: ['Escape'],
    run: () => (getTool() === 'split' ? setTool('select') : select([])),
  },
  { id: 'delete', group: 'Editing', label: 'Delete', keys: ['Delete', 'Backspace'], run: () => deleteSelection() },
  { id: 'ripple', group: 'Editing', label: 'Delete and close the gap', keys: ['Shift+Delete', 'Shift+Backspace'], run: () => rippleDeleteSelection() },

  // Timeline
  { id: 'split', group: 'Timeline', label: 'Split at the playhead', keys: ['Mod+B'], run: () => splitAtPlayhead() },
  { id: 'del-left', group: 'Timeline', label: 'Delete left of the playhead', keys: ['Q'], run: () => deleteToPlayhead('left') },
  { id: 'del-right', group: 'Timeline', label: 'Delete right of the playhead', keys: ['W'], run: () => deleteToPlayhead('right') },
  {
    id: 'marker',
    group: 'Timeline',
    label: 'Add a marker (a beat on a clip with sound)',
    keys: ['M'],
    run: () => {
      const sel = editor.get().selection;
      if (sel.length === 1 && soundClipAt(editor.get().project, getPlayhead())) toggleBeatAtPlayhead();
      else addMarkerAtPlayhead();
    },
  },
  { id: 'nudge-l', group: 'Timeline', label: 'Move the selection one frame earlier', keys: ['Alt+ArrowLeft'], run: () => nudge(-1) },
  { id: 'nudge-r', group: 'Timeline', label: 'Move the selection one frame later', keys: ['Alt+ArrowRight'], run: () => nudge(1) },
  { id: 'nudge-l10', group: 'Timeline', label: 'Move the selection ten frames earlier', keys: ['Alt+Shift+ArrowLeft'], run: () => nudge(-10) },
  { id: 'nudge-r10', group: 'Timeline', label: 'Move the selection ten frames later', keys: ['Alt+Shift+ArrowRight'], run: () => nudge(10) },
  {
    id: 'snap',
    group: 'Timeline',
    label: 'Snapping on or off',
    keys: ['N'],
    run: () => {
      const on = !editor.get().snapping;
      editor.set({ snapping: on });
      toast(on ? 'Snapping on' : 'Snapping off', 1600);
    },
  },
  { id: 'tool-select', group: 'Timeline', label: 'Select tool', keys: ['A'], run: () => setTool('select') },
  { id: 'tool-split', group: 'Timeline', label: 'Split tool: click a clip to cut it', keys: ['B'], run: () => setTool('split') },
  { id: 'tool-split-all', group: 'Timeline', label: 'Cut every track with the split tool', keys: ['Shift+Click'], info: true },
  { id: 'preview-axis', group: 'Timeline', label: 'Preview axis on or off', keys: ['S'], run: () => togglePreviewAxis() },
  {
    id: 'magnet',
    group: 'Timeline',
    label: 'Main track magnet on or off',
    keys: ['Mod+Shift+M'],
    run: () => {
      toggleMainMagnet();
      toast(editor.get().project.mainMagnet === false ? 'Main track magnet off' : 'Main track magnet on', 1600);
    },
  },
  { id: 'zoom-in', group: 'Timeline', label: 'Zoom in', keys: ['Mod+=', 'Mod++'], run: () => timelineCommands.zoomIn?.() },
  { id: 'zoom-out', group: 'Timeline', label: 'Zoom out', keys: ['Mod+-'], run: () => timelineCommands.zoomOut?.() },
  { id: 'zoom-fit', group: 'Timeline', label: 'Fit the whole project', keys: ['Shift+Z'], run: () => timelineCommands.fit?.() },
  { id: 'zoom-wheel', group: 'Timeline', label: 'Zoom with the mouse wheel', keys: ['Mod+Wheel'], info: true },
  { id: 'scroll-wheel', group: 'Timeline', label: 'Scroll sideways', keys: ['Shift+Wheel'], info: true },
  { id: 'snap-off', group: 'Timeline', label: 'Drag without snapping', keys: ['Alt+Drag'], info: true },
  { id: 'add-select', group: 'Timeline', label: 'Add to the selection', keys: ['Shift+Click'], info: true },

  // Clip
  { id: 'text', group: 'Clip', label: 'Add text at the playhead', keys: ['T'], run: () => addText() },
  { id: 'freeze', group: 'Clip', label: 'Freeze frame', keys: ['Shift+F'], run: () => void freezeFrame() },
  {
    id: 'separate',
    group: 'Clip',
    label: 'Separate audio',
    keys: ['Mod+Shift+S'],
    run: () => {
      const p = editor.get().project;
      const sel = editor.get().selection;
      const c = sel.length === 1 ? p.clips.find((x) => x.id === sel[0]) : soundClipAt(p, getPlayhead(), 'video');
      if (c && canSeparate(c)) separateAudio(c.id);
      else toast('Pick a video clip with sound first');
    },
  },
  { id: 'crop', group: 'Clip', label: 'Crop', keys: ['Alt+C'], run: () => openCrop() },
  { id: 'rotate', group: 'Clip', label: 'Rotate 90°', keys: ['Alt+R'], run: () => rotateSelection() },
  { id: 'mirror', group: 'Clip', label: 'Mirror', keys: ['Alt+H'], run: () => flipSelection('h') },
  { id: 'flip', group: 'Clip', label: 'Flip upside down', keys: ['Alt+V'], run: () => flipSelection('v') },
  { id: 'switch-track', group: 'Clip', label: 'Switch between the main track and an overlay', keys: ['Alt+O'], run: () => switchSelectionTrack() },
  { id: 'compound', group: 'Clip', label: 'Make a compound clip from the selection', keys: ['Alt+G'], run: () => void createCompound() },
  { id: 'uncompound', group: 'Clip', label: 'Break a compound clip apart', keys: ['Alt+Shift+G'], run: () => void breakApartCompound() },
  { id: 'compound-open', group: 'Clip', label: 'Open a compound clip', keys: ['Double-click'], info: true },
  { id: 'camera', group: 'Clip', label: 'Cut to camera 1 to 9 of a multi-camera clip at the playhead', keys: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], run: (e) => cutToCameraKey(e) },
  { id: 'canvas-snap', group: 'Clip', label: 'Turn in 15° steps on the preview', keys: ['Shift+Drag'], info: true },

  // Project
  {
    id: 'import',
    group: 'Project',
    label: 'Import media',
    keys: ['Mod+I'],
    run: () => pickFiles('video/*,image/*,audio/*', (f) => void importFiles(f)),
  },
  { id: 'save', group: 'Project', label: 'Save now', keys: ['Mod+S'], run: () => void saveNow().then(() => toast('Saved in this browser')) },
  { id: 'export', group: 'Project', label: 'Export', keys: ['Mod+E'] },
  { id: 'sheet', group: 'Project', label: 'Keyboard shortcuts', keys: ['Mod+/', '?'] },
  { id: 'settings', group: 'Project', label: 'Settings', keys: ['Mod+,'], run: () => openSettings() },
];

// ---------- your own keys ----------

const KEYS_STORE = 'clipora.keys';
/** The built-in keys of every shortcut that can be pressed (mouse actions aren't keys and can't be changed). */
export const DEFAULT_KEYS: Keymap = Object.fromEntries(SHORTCUTS.filter((s) => !s.info).map((s) => [s.id, [...s.keys]]));

/** Bumped whenever keys change, so lists and tooltips draw again. */
export const keymapStore = createStore<{ version: number }>({ version: 0 });
export const useKeymapVersion = () => useStore(keymapStore, (s) => s.version);

export function currentKeymap(): Keymap {
  return Object.fromEntries(SHORTCUTS.filter((s) => !s.info).map((s) => [s.id, [...s.keys]]));
}

function applyMap(map: Keymap) {
  for (const s of SHORTCUTS) if (!s.info && map[s.id]) s.keys = [...map[s.id]!];
  try {
    const changes = keymapChanges(DEFAULT_KEYS, map);
    if (Object.keys(changes).length) localStorage.setItem(KEYS_STORE, JSON.stringify(changes));
    else localStorage.removeItem(KEYS_STORE);
  } catch {
    /* private mode: the keys last until the page closes */
  }
  keymapStore.set({ version: keymapStore.get().version + 1 });
}

/** Puts a shortcut on these keys, taking them off any other shortcut that had them. */
export function setShortcutKeys(id: string, keys: string[]) {
  applyMap(assignKeys(currentKeymap(), id, keys));
}
export function resetShortcut(id: string) {
  if (DEFAULT_KEYS[id]) setShortcutKeys(id, DEFAULT_KEYS[id]!);
}
export function resetAllShortcuts() {
  applyMap(DEFAULT_KEYS);
}
/** Whether a shortcut is on keys of the person's own choosing. */
export function isChangedShortcut(id: string): boolean {
  return id in keymapChanges(DEFAULT_KEYS, { [id]: shortcutById(id)?.keys ?? [] });
}
/** How many shortcuts are on keys of the person's own choosing. */
export const changedShortcutCount = () => Object.keys(keymapChanges(DEFAULT_KEYS, currentKeymap())).length;

function loadKeymap() {
  let saved: unknown = null;
  try {
    saved = JSON.parse(localStorage.getItem(KEYS_STORE) ?? 'null');
  } catch {
    saved = null;
  }
  const map = applyKeyChanges(DEFAULT_KEYS, saved);
  for (const s of SHORTCUTS) if (!s.info && map[s.id]) s.keys = [...map[s.id]!];
}
if (typeof localStorage !== 'undefined') loadKeymap();

// ---------- matching ----------

/** The key a combo ends with, as KeyboardEvent.key gives it (lower case for letters). */
function parse(combo: string) {
  const parts = combo.split('+');
  // "Mod++" ends with a plus key.
  let key = parts.pop()!;
  if (key === '' && combo.endsWith('++')) {
    parts.pop();
    key = '+';
  }
  const mods = new Set(parts.map((m) => m.toLowerCase()));
  return { key: key.length === 1 ? key.toLowerCase() : key.toLowerCase(), mod: mods.has('mod'), shift: mods.has('shift'), alt: mods.has('alt') };
}

const KEY_ALIASES: Record<string, string> = { space: ' ', esc: 'escape' };

const CODE_SYMBOLS: Record<string, string> = {
  Equal: '=',
  Minus: '-',
  Slash: '/',
  Comma: ',',
  Period: '.',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Backslash: '\\',
};

/** The physical letter or digit pressed, so Alt and Shift combos work on any layout. */
function pressed(e: KeyboardEvent): string[] {
  const out = [e.key.toLowerCase()];
  if (/^Key[A-Z]$/.test(e.code)) out.push(e.code.slice(3).toLowerCase());
  if (/^Digit\d$/.test(e.code)) out.push(e.code.slice(5));
  if (/^Numpad\d$/.test(e.code)) out.push(e.code.slice(6));
  const sym = CODE_SYMBOLS[e.code];
  if (sym) out.push(sym);
  return out;
}

export function matches(e: KeyboardEvent, combo: string): boolean {
  const c = parse(combo);
  const key = KEY_ALIASES[c.key] ?? c.key;
  const mod = e.ctrlKey || e.metaKey;
  if (mod !== c.mod || e.altKey !== c.alt) return false;
  // Shift is part of typing "?" and "+", so those keys ignore it.
  if (key !== '?' && key !== '+' && e.shiftKey !== c.shift) return false;
  return pressed(e).includes(key);
}

export function findShortcut(e: KeyboardEvent): Shortcut | undefined {
  return SHORTCUTS.find((s) => !s.info && s.keys.some((k) => matches(e, k)));
}

// ---------- display ----------

const NAMES: Record<string, [string, string]> = {
  Mod: ['Ctrl', '⌘'],
  Shift: ['Shift', '⇧'],
  Alt: ['Alt', '⌥'],
  ArrowLeft: ['←', '←'],
  ArrowRight: ['→', '→'],
  ArrowUp: ['↑', '↑'],
  ArrowDown: ['↓', '↓'],
  Delete: ['Del', '⌦'],
  Backspace: ['Backspace', '⌫'],
  Escape: ['Esc', 'Esc'],
  Space: ['Space', 'Space'],
};

/** The parts of a combo as shown on key caps, for this computer. */
export function keyCaps(combo: string, mac = isMac): string[] {
  const parts = combo === 'Mod++' ? ['Mod', '+'] : combo.split('+');
  return parts.map((p) => NAMES[p]?.[mac ? 1 : 0] ?? p);
}

export function shortcutById(id: string): Shortcut | undefined {
  return SHORTCUTS.find((s) => s.id === id);
}

/** "Split at the playhead (Ctrl+B)", for tooltips. */
export function withKeys(label: string, id: string): string {
  const s = shortcutById(id);
  return s && s.keys[0] ? `${label} (${keyCaps(s.keys[0]).join(isMac ? '' : '+')})` : label;
}
