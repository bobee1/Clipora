/** Opening and changing the cover. Each change is one undo step. */
import { setCover, setCoverFirst, setCoverPicture, setCoverTitle, type CoverTitle } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, getPlayhead, toast } from './editor';
import { importFiles } from './actions';
import { renderCover } from '../export/cover';
import { exportSize } from '../export/encode';
import { editor } from './editor';
import { saveFile, savedWhere } from '../platform/downloads';

export const coverUi = createStore<{ open: boolean }>({ open: false });
export const useCoverUi = <T,>(sel: (s: { open: boolean }) => T) => useStore(coverUi, sel);

export function openCover(): void {
  coverUi.set({ open: true });
}
export function closeCover(): void {
  coverUi.set({ open: false });
}

export const coverFrame = (t: number | null) => edit((p) => setCover(p, t));
export const coverFromPlayhead = () => coverFrame(getPlayhead());
export const coverPicture = (id: string | null) => edit((p) => setCoverPicture(p, id));
export const coverTitle = (t: Partial<CoverTitle> | null) => edit((p) => setCoverTitle(p, t));
export const coverFirst = (on: boolean) => edit((p) => setCoverFirst(p, on));

/** Imports a picture and makes it the cover. */
export async function importCoverPicture(files: File[]): Promise<void> {
  const pics = files.filter((f) => f.type.startsWith('image/'));
  if (!pics.length) return;
  const [a] = await importFiles(pics.slice(0, 1), { quiet: true });
  if (a) coverPicture(a.id);
}

/** Saves the cover as a JPEG at the project's full size. */
export async function saveCoverPicture(): Promise<void> {
  const p = editor.get().project;
  const [w, h] = exportSize(p, Math.min(p.width, p.height));
  try {
    const blob = await renderCover(p, w, h);
    const r = await saveFile(`${p.name || 'Clipora'} cover.jpg`, blob);
    if (r === 'saved' || r === 'downloaded') toast(`Saved the cover picture${savedWhere()}.`);
  } catch (e) {
    toast('Could not save the cover: ' + (e as Error).message, 5000);
  }
}
