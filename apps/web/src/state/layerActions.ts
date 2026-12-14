import {
  ADJUST_KEYS,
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
