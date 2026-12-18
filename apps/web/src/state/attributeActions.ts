import { ATTR_GROUPS, attrGroupsOf, canTakeAttr, clipById, pasteAttributes, type AttrGroup, type Clip } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, toast } from './editor';

/** The clip whose attributes were copied (a snapshot, so later edits to it don't change what pastes). */
interface AttrState {
  copied: Clip | null;
  /** The paste dialog: open, and the clips it pastes onto. */
  dialog: { ids: string[] } | null;
  /** Ticked groups, kept between pastes like an app setting. */
  picked: AttrGroup[];
}

export const attrStore = createStore<AttrState>({ copied: null, dialog: null, picked: ATTR_GROUPS.map((g) => g.id) });
export const useAttrs = <T,>(f: (s: AttrState) => T) => useStore(attrStore, f);

const target = (ids?: string[]) => ids ?? editor.get().selection;

/** Copies the attributes of one clip (the given one, or the single selected clip). */
export function copyAttributes(id?: string): boolean {
  const ids = id ? [id] : editor.get().selection;
  const c = ids.length === 1 ? clipById(editor.get().project, ids[0]!) : undefined;
  if (!c) {
    toast('Pick one clip to copy its attributes');
    return false;
  }
  attrStore.set({ copied: JSON.parse(JSON.stringify(c)) as Clip });
  const n = attrGroupsOf(c).length;
  toast(n ? `Attributes copied from ${c.name}` : `${c.name} has no attributes to copy yet`);
  return true;
}

/** The groups the copied clip has that at least one of these clips can take. */
export function pastableGroups(ids?: string[]): AttrGroup[] {
  const src = attrStore.get().copied;
  if (!src) return [];
  const p = editor.get().project;
  const dst = target(ids).map((id) => clipById(p, id)).filter((c): c is Clip => !!c && c.id !== src.id);
  return attrGroupsOf(src).filter((g) => dst.some((c) => canTakeAttr(c.kind, g)));
}

export function canPasteAttributes(ids?: string[]): boolean {
  return pastableGroups(ids).length > 0;
}

/** Opens the paste dialog for these clips (or the selection). */
export function openPasteAttributes(ids?: string[]): void {
  const t = target(ids);
  if (!attrStore.get().copied) return toast('Copy a clip’s attributes first');
  if (!canPasteAttributes(t)) return toast('Nothing copied fits the picked clips');
  attrStore.set({ dialog: { ids: t } });
}

export function closePasteAttributes(): void {
  attrStore.set({ dialog: null });
}

export function setPicked(g: AttrGroup, on: boolean): void {
  const cur = attrStore.get().picked.filter((x) => x !== g);
  attrStore.set({ picked: on ? [...cur, g] : cur });
}

/** Pastes the ticked groups onto the clips, as one undo step. Returns how many clips changed. */
export function applyPasteAttributes(ids: string[], groups: AttrGroup[]): number {
  const src = attrStore.get().copied;
  if (!src || !groups.length) return 0;
  let n = 0;
  edit((d) => {
    for (const id of ids) {
      const c = clipById(d, id);
      if (!c || c.id === src.id) continue;
      if (pasteAttributes(src, c, groups).length) n++;
    }
    if (!n) return false;
  });
  closePasteAttributes();
  toast(n ? `Pasted onto ${n} ${n === 1 ? 'clip' : 'clips'}` : 'Nothing to paste onto these clips');
  return n;
}
