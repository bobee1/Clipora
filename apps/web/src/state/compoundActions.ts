import { breakApart, clipById, compoundBlocker, makeCompound } from '@clipora/core';
import { closeCompound, edit, editor, openCompound, select, toast } from './editor';
import { player } from '../engine/player';

/** Puts the selected clips into one compound clip and selects it. */
export function createCompound(): boolean {
  const s = editor.get();
  const why = compoundBlocker(s.project, s.selection);
  if (why) {
    toast(why);
    return false;
  }
  let id = '';
  let name = '';
  const ok = edit((d) => {
    const c = makeCompound(d, s.selection);
    if (!c) return false;
    id = c.id;
    name = c.name;
  });
  if (!ok) return false;
  select([id]);
  toast(`Made ${name}. Double-click it to change what's inside.`);
  return true;
}

/** The selected compound clip, if exactly one is selected. */
function selectedCompound(): string | null {
  const s = editor.get();
  const c = s.selection.length === 1 ? clipById(s.project, s.selection[0]!) : undefined;
  return c?.kind === 'compound' ? c.id : null;
}

/** Puts a compound clip's contents back on the timeline. */
export function breakApartCompound(id = selectedCompound()): boolean {
  if (!id) {
    toast('Select a compound clip first');
    return false;
  }
  let ids: string[] = [];
  const ok = edit((d) => {
    ids = breakApart(d, id).map((c) => c.id);
    if (!ids.length) return false;
  });
  if (!ok) {
    toast("This compound clip can't be broken apart here");
    return false;
  }
  select(ids);
  toast(`Broke it apart into ${ids.length} clip${ids.length === 1 ? '' : 's'}`);
  return true;
}

/** Opens a compound clip's own timeline. */
export function editCompound(id = selectedCompound()): boolean {
  if (!id) return false;
  player.pause();
  return openCompound(id);
}

/** Goes back out of the compound clip being edited. */
export function leaveCompound(): boolean {
  player.pause();
  return closeCompound();
}

/** Renames a compound clip. */
export function renameCompound(id: string, name: string): void {
  edit((d) => {
    const c = clipById(d, id);
    if (!c || c.kind !== 'compound') return false;
    c.name = name.trim() || c.name;
  });
}
