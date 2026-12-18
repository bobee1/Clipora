import {
  ADJUST_KEYS,
  canGrade,
  clipById,
  deleteClips,
  filterById,
  resetAdjust,
  resetHsl,
  resetCurves,
  resetWheels,
  addLut,
  parseCube,
  removeLut,
  setClipLut,
  lutById,
  setAdjust,
  setFilter,
  type AdjustKey,
  type Clip,
  type Id,
} from '@clipora/core';
import { edit, editor, toast } from './editor';
import { addAdjustLayer, addFilterLayer, type AdjustValues } from './layerActions';

export type { AdjustValues };

/**
 * The clip a filter or Adjust preset goes on: the selected video or photo, or the selected filter or adjustment layer.
 * With none, the Filters and Adjust panels add a layer to the timeline instead, as CapCut does.
 */
export function gradeTarget(kind: 'filter' | 'adjust'): Clip | undefined {
  const { project, selection } = editor.get();
  if (selection.length !== 1) return undefined;
  const c = clipById(project, selection[0]!);
  return c && (canGrade(c) || c.kind === kind) ? c : undefined;
}

const takes = (c: Clip, kind: 'filter' | 'adjust') => canGrade(c) || c.kind === kind;

/** Shows the clip's Adjust tab, where its filter and sliders live. */
function showAdjust(id: Id) {
  editor.set({ selection: [id], transitionSel: null, inspectorTab: 'adjust' });
}

const NO_TARGET = 'Filters go on video and photo clips, or on a filter layer';

/** Puts a filter on a clip or filter layer; with nothing to put it on, adds a filter layer at the playhead. */
export function applyFilter(id: string, clipId?: Id): boolean {
  const c = clipId ? clipById(editor.get().project, clipId) : gradeTarget('filter');
  if (!c) {
    if (clipId) {
      toast(NO_TARGET);
      return false;
    }
    return !!addFilterLayer(id);
  }
  if (!takes(c, 'filter')) {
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

/** Takes the filter off a clip. A filter layer is nothing without its filter, so the layer itself is deleted. */
export function removeFilter(clipId: Id): void {
  const c = clipById(editor.get().project, clipId);
  if (c?.kind === 'filter') {
    edit((d) => deleteClips(d, [clipId]) > 0, []);
    return;
  }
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
      if (src.hsl) c.hsl = structuredClone(src.hsl);
      else delete c.hsl;
      if (src.curves) c.curves = structuredClone(src.curves);
      else delete c.curves;
      if (src.lut) c.lut = { ...src.lut };
      else delete c.lut;
      if (src.wheels) c.wheels = structuredClone(src.wheels);
      else delete c.wheels;
      n++;
    }
  });
  toast(`Adjust settings copied to ${n} clip${n === 1 ? '' : 's'}`);
}

export function resetClipAdjust(clipId: Id): void {
  edit((d) => {
    const cc = clipById(d, clipId);
    if (!cc || (!cc.adjust && !cc.hsl && !cc.curves && !cc.lut && !cc.wheels)) return false;
    resetAdjust(cc);
    resetWheels(cc);
    resetHsl(cc);
    resetCurves(cc);
    setClipLut(cc, null);
  });
}

/** Sets the Adjust sliders a preset names, as fixed values, leaving the others as they are. With nothing selected, adds an adjustment layer. */
export function applyAdjustPreset(values: AdjustValues, clipId?: Id): boolean {
  const c = clipId ? clipById(editor.get().project, clipId) : gradeTarget('adjust');
  if (!c) {
    if (clipId) return false;
    addAdjustLayer(values);
    return true;
  }
  if (!takes(c, 'adjust')) {
    toast('Adjustments go on video and photo clips, or on an adjustment layer');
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

// ---------- LUTs ----------

/** Largest .cube file read, so a wrong pick can't freeze the page. */
const MAX_CUBE_BYTES = 40 * 1024 * 1024;

/** Reads a .cube file, adds its table to the project and puts it on the clip. Says why when the file can't be used. */
export async function importLut(clipId: Id, file: File): Promise<boolean> {
  if (!/\.cube$/i.test(file.name)) {
    toast('Pick a .cube LUT file');
    return false;
  }
  if (file.size > MAX_CUBE_BYTES) {
    toast('That file is too big to be a LUT');
    return false;
  }
  const r = parseCube(await file.text());
  if (!r.ok) {
    toast(r.error, 5000);
    return false;
  }
  const name = file.name.replace(/\.cube$/i, '') || r.lut.title || 'LUT';
  let ok = false;
  edit((d) => {
    const cc = clipById(d, clipId);
    if (!cc) return false;
    const id = addLut(d, name, r.lut);
    setClipLut(cc, id, 1);
    ok = true;
  });
  if (ok) toast(`${lutById(editor.get().project, clipById(editor.get().project, clipId)?.lut?.id)?.name ?? name} is on the clip`);
  return ok;
}

/** Puts one of the project's LUTs on the clip, or takes it off with null. */
export function pickLut(clipId: Id, lutId: Id | null): void {
  edit((d) => {
    const cc = clipById(d, clipId);
    if (!cc || (cc.lut?.id ?? null) === lutId) return false;
    setClipLut(cc, lutId);
  });
}

/** Takes a LUT out of the project and off every clip that used it. */
export function deleteLut(lutId: Id): void {
  const name = lutById(editor.get().project, lutId)?.name ?? 'The LUT';
  let n = 0;
  edit((d) => {
    if (!lutById(d, lutId)) return false;
    n = removeLut(d, lutId);
  });
  toast(n ? `${name} is deleted and off ${n} clip${n === 1 ? '' : 's'}` : `${name} is deleted`);
}
