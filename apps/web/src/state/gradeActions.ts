import {
  ADJUST_KEYS,
  canGrade,
  clipById,
  filterById,
  isActiveAt,
  mainTrack,
  resetAdjust,
  setAdjust,
  setFilter,
  type AdjustKey,
  type Clip,
  type Id,
} from '@clipora/core';
import { edit, editor, getPlayhead, toast } from './editor';

/** The clip a filter or Adjust preset goes on: the selected video or photo, or the one on the main track at the playhead. */
export function gradeTarget(): Clip | undefined {
  const { project, selection } = editor.get();
  if (selection.length === 1) {
    const c = clipById(project, selection[0]!);
    if (c && canGrade(c)) return c;
  }
  const main = mainTrack(project);
  const t = getPlayhead();
  return project.clips.find((c) => c.trackId === main.id && canGrade(c) && isActiveAt(c, t));
}

/** Shows the clip's Adjust tab, where its filter and sliders live. */
function showAdjust(id: Id) {
  editor.set({ selection: [id], transitionSel: null, inspectorTab: 'adjust' });
}

const NO_TARGET = 'Select a video or photo clip, or move the playhead over one, to use this';

export function applyFilter(id: string, clipId?: Id): boolean {
  const c = clipId ? clipById(editor.get().project, clipId) : gradeTarget();
  if (!c || !canGrade(c)) {
    toast(NO_TARGET);
    return false;
  }
  edit((d) => {
    const cc = clipById(d, c.id);
    if (cc) setFilter(cc, id);
  });
  showAdjust(c.id);
  return true;
}

export function removeFilter(clipId: Id): void {
  edit((d) => {
    const cc = clipById(d, clipId);
    if (!cc?.filter) return false;
    setFilter(cc, null);
  });
}

/** Puts this clip's filter, with its intensity, on every video and photo clip. */
export function filterToAll(clipId: Id): void {
  const src = clipById(editor.get().project, clipId);
  if (!src?.filter) return;
  let n = 0;
  edit((d) => {
    for (const c of d.clips) {
      if (!canGrade(c)) continue;
      c.filter = structuredClone(src.filter!);
      n++;
    }
  });
  toast(`${filterById(src.filter.id)?.name ?? 'The filter'} is now on ${n} clip${n === 1 ? '' : 's'}`);
}

/** Copies this clip's Adjust settings onto every video and photo clip. */
export function adjustToAll(clipId: Id): void {
  const src = clipById(editor.get().project, clipId);
  if (!src) return;
  let n = 0;
  edit((d) => {
    for (const c of d.clips) {
      if (!canGrade(c)) continue;
      if (src.adjust) c.adjust = structuredClone(src.adjust);
      else delete c.adjust;
      n++;
    }
  });
  toast(`Adjust settings copied to ${n} clip${n === 1 ? '' : 's'}`);
}

export function resetClipAdjust(clipId: Id): void {
  edit((d) => {
    const cc = clipById(d, clipId);
    if (!cc?.adjust) return false;
    resetAdjust(cc);
  });
}

export type AdjustValues = Partial<Record<AdjustKey, number>>;

/** Sets the Adjust sliders a preset names, as fixed values, leaving the others as they are. */
export function applyAdjustPreset(values: AdjustValues, clipId?: Id): boolean {
  const c = clipId ? clipById(editor.get().project, clipId) : gradeTarget();
  if (!c || !canGrade(c)) {
    toast(NO_TARGET);
    return false;
  }
  edit((d) => {
    const cc = clipById(d, c.id);
    if (!cc) return false;
    for (const k of ADJUST_KEYS) if (values[k] !== undefined) setAdjust(cc, k, { value: values[k]! });
  });
  showAdjust(c.id);
  return true;
}

// ---------- saved presets ----------

const KEY = 'clipora.adjustPresets';
export interface SavedPreset {
  id: string;
  name: string;
  values: AdjustValues;
}

export function loadPresets(): SavedPreset[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function storePresets(list: SavedPreset[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    toast('Could not save the preset in this browser');
  }
}

export function savePreset(values: AdjustValues): SavedPreset | null {
  if (!Object.keys(values).length) {
    toast('Move a slider first, then save it as a preset');
    return null;
  }
  const list = loadPresets();
  let n = list.length + 1;
  while (list.some((x) => x.name === `Preset ${n}`)) n++;
  const p: SavedPreset = { id: Math.random().toString(36).slice(2, 10), name: `Preset ${n}`, values };
  storePresets([...list, p]);
  return p;
}

export function deletePreset(id: string): void {
  storePresets(loadPresets().filter((x) => x.id !== id));
}
