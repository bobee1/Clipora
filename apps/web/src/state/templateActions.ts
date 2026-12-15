import {
  clipById,
  clone,
  createProject,
  fillSlots,
  finishTemplate,
  instantiateTemplate,
  markSlots,
  mediaIdsOf,
  replaceMedia,
  templateSlots,
  uid,
  type Id,
  type MediaAsset,
  type NewMedia,
} from '@clipora/core';
import * as db from '../storage/db';
import { app, importFiles, mediaInUse, openBuiltProject, thumbnail } from './actions';
import { edit, editor, select, setPlayhead, toast } from './editor';
import { allMedia, clearLibrary, getMedia, loadMedia, probe, removeFromLibrary } from '../media/library';
import { sampleMusic } from '../media/samples';
import { buildTemplate, placeholderFile, type TemplateDef } from '../media/templates';
import { mediaSize } from '../ui/LayoutPanel';
import { createStore, useStore } from './createStore';
import { player } from '../engine/player';

/** Keeps a file in the library for a project being made; storage failures only turn autosave off. */
async function keep(file: File, projectId: string, flags: Partial<MediaAsset> = {}): Promise<MediaAsset> {
  const asset = { ...(await probe(file)), ...flags } as MediaAsset;
  try {
    await db.putMedia(asset, file, projectId);
  } catch {
    app.set({ storageOk: false });
  }
  await loadMedia(asset, file);
  return asset;
}

/** Starts a new project from one of Clipora's templates. */
export async function startTemplate(def: TemplateDef): Promise<void> {
  player.pause();
  app.set({ busy: 'Setting up ' + def.name });
  try {
    clearLibrary();
    // The project id comes first, so the stand-ins are stored under it.
    const draft = createProject(def.name, def.ratio);
    const pid = draft.id;
    const slots: MediaAsset[] = [];
    for (let i = 0; i < def.slots; i++) {
      const f = await placeholderFile(i + 1, def, draft.width, draft.height);
      slots.push(await keep(f, pid, { derived: true, placeholder: true }));
    }
    const music = def.music ? await keep(sampleMusic(), pid) : null;
    const p = buildTemplate(def, slots, music);
    p.id = pid;
    markSlots(p, def.name);
    await openBuiltProject(p);
    toast(`Put your own clips in the ${def.slots} numbered spots`);
  } catch (e) {
    toast('Could not set up the template: ' + (e as Error).message, 6000);
  } finally {
    app.set({ busy: null });
  }
}

/** Starts a new project from a template the user saved. */
export async function startSavedTemplate(id: string): Promise<void> {
  player.pause();
  app.set({ busy: 'Setting up template' });
  try {
    const rec = await db.getTemplate(id);
    if (!rec) throw new Error('Template not found');
    const p = instantiateTemplate(rec.project, rec.name);
    clearLibrary();
    const media = await db.mediaForProject(db.templateKey(id));
    await db.linkMedia(
      media.map((m) => m.id),
      p.id,
    );
    await Promise.all(media.map((m) => loadMedia(m.asset, m.blob).catch(() => undefined)));
    await openBuiltProject(p);
  } catch (e) {
    toast('Could not open the template: ' + (e as Error).message, 6000);
  } finally {
    app.set({ busy: null });
  }
}

/** Saves the open project as a template: its video and photo clips become slots for new media. */
export async function saveAsTemplate(name: string): Promise<boolean> {
  const p = clone(editor.get().project);
  const n = markSlots(p, name);
  if (!n) {
    toast('Add a video or photo first. Those become the spots people fill in.');
    return false;
  }
  const id = uid('t');
  try {
    await db.putTemplate({ id, name, project: p, thumb: thumbnail(p), updatedAt: Date.now() });
    await db.linkMedia(mediaIdsOf(p), db.templateKey(id));
  } catch {
    toast('Could not save the template in this browser.', 5000);
    return false;
  }
  toast(`Saved "${name}" with ${n} ${n === 1 ? 'spot' : 'spots'}. Find it on the home screen under Templates.`, 4000);
  return true;
}

function asNew(a: MediaAsset): NewMedia | null {
  if (a.kind !== 'video' && a.kind !== 'image') return null;
  return { id: a.id, kind: a.kind, name: a.name, duration: a.duration, w: a.width, h: a.height };
}

/** Puts a library file in a clip, keeping the clip's timing, look and motion. */
export function replaceClipMedia(clipId: Id, mediaId: Id): boolean {
  const a = getMedia(mediaId)?.asset;
  const m = a && asNew(a);
  if (!m) return false;
  const ok = edit((d) => replaceMedia(d, clipId, m, mediaSize), [clipId]);
  if (ok) {
    const c = clipById(editor.get().project, clipId);
    if (c && a.kind === 'video' && c.speed < 0.999) toast(`${a.name} is shorter than this spot, so it plays slower to fill it`, 4000);
    afterFill();
  }
  return ok;
}

/** Imports files and puts them in the empty spots, in order. */
export async function fillFromFiles(files: File[]): Promise<void> {
  const assets = await importFiles(files);
  const media = assets.map(asNew).filter((x): x is NewMedia => !!x);
  if (!media.length) return;
  let n = 0;
  edit((d) => (n = fillSlots(d, media, mediaSize)) > 0);
  if (n < media.length) toast(n ? `Filled ${n} spots. The rest of the files are in your media.` : 'Every spot is filled. Tap a spot to change it.', 4000);
  afterFill();
}

function afterFill(): void {
  const p = editor.get().project;
  if (p.template && templateSlots(p).every((s) => s.filled)) toast('All spots filled. Press Done when it looks right.', 4000);
}

/** Ends template mode: the project becomes an ordinary one, and unused stand-in pictures are removed. */
export async function finishTemplateMode(): Promise<void> {
  edit((d) => finishTemplate(d));
  const pid = editor.get().project.id;
  for (const m of allMedia()) {
    const id = m.asset.id;
    if (!m.asset.placeholder || mediaInUse(id)) continue;
    removeFromLibrary(id);
    await db.unlinkMedia(id, pid).catch(() => undefined);
  }
  toast('Template finished. Keep editing as usual.');
}

/** Moves to a slot and selects its clip. */
export function goToSlot(clipId: Id): void {
  const c = clipById(editor.get().project, clipId);
  if (!c) return;
  player.pause();
  setPlayhead(c.start + Math.min(0.5, c.duration / 2));
  select([clipId]);
}

// ---------- the replace dialog ----------

export const replaceStore = createStore<{ clipId: Id | null }>({ clipId: null });
export const useReplaceClip = () => useStore(replaceStore, (s) => s.clipId);
export const openReplace = (clipId: Id) => replaceStore.set({ clipId });
export const closeReplace = () => replaceStore.set({ clipId: null });
