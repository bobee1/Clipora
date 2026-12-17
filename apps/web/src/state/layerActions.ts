import {
  ADJUST_KEYS,
  AREA_PRESETS,
  defaultArea,
  tidyArea,
  type EffectArea,
  DEFAULT_EFFECT_SECONDS,
  DEFAULT_FILTER_INTENSITY,
  addClip,
  clipById,
  createClip,
  effectById,
  filterById,
  setAdjust,
  type AdjustKey,
  type ClipKind,
  type Id,
} from '@clipora/core';
import { edit, editor, getPlayhead, toast } from './editor';

export type AdjustValues = Partial<Record<AdjustKey, number>>;

/** Puts a layer clip on an effect track at time `at` (the playhead by default), selects it and shows its tab. */
function addLayer(kind: Extract<ClipKind, 'effect' | 'filter' | 'adjust'>, init: Parameters<typeof createClip>[1], at?: number, trackId?: Id, tab?: string): Id {
  const clip = createClip(kind, { duration: DEFAULT_EFFECT_SECONDS, ...init });
  edit((p) => {
    addClip(p, clip, { at: at ?? getPlayhead(), trackId, toMain: false });
  }, [clip.id]);
  editor.set({ transitionSel: null, inspectorTab: tab ?? kind });
  return clip.id;
}

export function addEffect(id: string, at?: number, trackId?: Id): Id | null {
  const def = effectById(id);
  if (!def) return null;
  return addLayer('effect', { name: def.name, effect: { id, intensity: 0.6, speed: 0.5 } }, at, trackId, 'effect');
}

/** Adds Mosaic or Blur area: an effect that shows only inside a box, which can be moved, sized and tracked. */
export function addAreaEffect(presetId: string, at?: number, trackId?: Id): Id | null {
  const pre = AREA_PRESETS.find((x) => x.id === presetId);
  if (!pre) return null;
  const { width, height } = editor.get().project;
  return addLayer('effect', { name: pre.name, effect: { id: pre.effect, intensity: pre.intensity, speed: 0.5, area: defaultArea(width, height, pre.shape) } }, at, trackId, 'effect');
}

/** Limits an effect clip to an area, or (null) lets it cover the whole frame again. */
export function setEffectArea(clipId: Id, area: Partial<EffectArea> | null): void {
  edit((p) => {
    const c = clipById(p, clipId);
    if (!c?.effect) return false;
    if (!area) {
      if (!c.effect.area) return false;
      delete c.effect.area;
      return;
    }
    const base = c.effect.area ?? defaultArea(p.width, p.height, area.shape ?? 'rect');
    const next = tidyArea({ ...base, ...area });
    if (c.effect.area && JSON.stringify(next) === JSON.stringify(c.effect.area)) return false;
    c.effect = { ...c.effect, area: next };
  });
}

/** A slider's change to an effect's area, for use inside an edit. */
export function areaDraft(clipId: Id, patch: Partial<EffectArea>): (p: Parameters<Parameters<typeof edit>[0]>[0]) => boolean {
  return (p) => {
    const c = clipById(p, clipId);
    if (!c?.effect?.area) return false;
    c.effect = { ...c.effect, area: tidyArea({ ...c.effect.area, ...patch }) };
    return true;
  };
}

export function addFilterLayer(id: string, at?: number, trackId?: Id): Id | null {
  const def = filterById(id);
  if (!def) return null;
  return addLayer('filter', { name: def.name, filter: { id, intensity: DEFAULT_FILTER_INTENSITY } }, at, trackId, 'adjust');
}

export function addAdjustLayer(values: AdjustValues = {}, at?: number, trackId?: Id): Id {
  const id = addLayer('adjust', { name: 'Adjustment' }, at, trackId, 'adjust');
  if (Object.keys(values).length)
    edit((p) => {
      const c = clipById(p, id);
      if (!c) return false;
      for (const k of ADJUST_KEYS) if (values[k] !== undefined) setAdjust(c, k, { value: values[k]! });
    });
  return id;
}

/** Swaps the effect on an effect clip, keeping its strength and speed; renames the clip if it still had the old name. */
export function changeEffect(clipId: Id, id: string): void {
  const def = effectById(id);
  if (!def) return;
  edit((p) => {
    const c = clipById(p, clipId);
    if (!c?.effect || c.effect.id === id) return false;
    const old = effectById(c.effect.id);
    if (!old || c.name === old.name) c.name = def.name;
    c.effect = { ...c.effect, id };
  });
}

export function setEffectValue(clipId: Id, key: 'intensity' | 'speed', v: number): (p: Parameters<Parameters<typeof edit>[0]>[0]) => boolean {
  return (p) => {
    const c = clipById(p, clipId);
    if (!c?.effect) return false;
    c.effect = { ...c.effect, [key]: Math.max(0, Math.min(1, v)) };
    return true;
  };
}

/** The selected effect clip, if one is selected, so a click in the Effects panel can swap its effect. */
export function selectedEffectClip(): Id | null {
  const { project, selection } = editor.get();
  if (selection.length !== 1) return null;
  const c = clipById(project, selection[0]!);
  return c?.kind === 'effect' ? c.id : null;
}

/** Click in the Effects panel: change the selected effect clip, or add a new one at the playhead. */
export function pickEffect(id: string): void {
  const sel = selectedEffectClip();
  if (sel) {
    changeEffect(sel, id);
    editor.set({ inspectorTab: 'effect' });
    return;
  }
  if (addEffect(id) && !editor.get().project.clips.some((c) => c.kind !== 'effect'))
    toast('The effect is on the timeline. Add a video or photo to see it work.');
}
