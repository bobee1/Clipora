import { nextProjectName, wholeFrames } from '@clipora/core';
import { clipLength, prefs } from './prefs';
import { currentLayout } from './screen';
import { partFor } from './marks';
import { coverSceneOf } from '../export/cover';
import {
  addClip,
  backgroundUsesMedia,
  clipById,
  clipEnd,
  createClip,
  createProject,
  deleteClips,
  duplicateClip,
  mainTrack,
  migrate,
  projectDuration,
  removeMarker,
  sceneClips,
  splitAt,
  type MediaAsset,
  type Project,
  type Ratio,
  type TextStyle,
  toFrame,
} from '@clipora/core';
import { createStore, useStore } from './createStore';
import { closeAllCompounds, edit, editor, getPlayhead, loadProject, onProjectChange, rootProject, select, setPlayhead, toast } from './editor';
import * as db from '../storage/db';
import { allMedia, clearLibrary, getMedia, loadMedia, probe } from '../media/library';
import { makeSampleFiles } from '../media/samples';
import { player } from '../engine/player';
import { renderFrame } from '../engine/compositor';
import { removeTransition } from './transitionActions';

// ---------- screens ----------

export const app = createStore<{ screen: 'home' | 'editor'; busy: string | null; storageOk: boolean }>({
  screen: 'home',
  busy: null,
  storageOk: true,
});
export const useApp = <T>(sel: (s: { screen: 'home' | 'editor'; busy: string | null; storageOk: boolean }) => T) =>
  useStore(app, sel);

// ---------- autosave ----------

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let lastSaved = '';

function drawThumb(p: Project): HTMLCanvasElement {
  const w = 320;
  const h = Math.round((w * p.height) / p.width);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  if (p.cover) {
    // the project's cover, as on the export
    const s = coverSceneOf(p);
    renderFrame(ctx, s.project, s.t, w, h, player.source);
    return c;
  }
  const t = Math.min(projectDuration(p) / 3, 1);
  renderFrame(ctx, p, t, w, h, player.source);
  return c;
}

export function thumbnail(p: Project): string {
  try {
    return drawThumb(p).toDataURL('image/jpeg', 0.7);
  } catch {
    return '';
  }
}

/** The same picture, with the JPEG made off the main thread so saving never stalls editing. */
export function thumbnailAsync(p: Project): Promise<string> {
  return new Promise((resolve) => {
    try {
      drawThumb(p).toBlob(
        (b) => {
          if (!b) return resolve('');
          const r = new FileReader();
          r.onload = () => resolve(typeof r.result === 'string' ? r.result : '');
          r.onerror = () => resolve('');
          r.readAsDataURL(b);
        },
        'image/jpeg',
        0.7,
      );
    } catch {
      resolve('');
    }
  });
}

// The project's picture on the home screen is made at most every 15 s while editing, and again when the
// project is closed, since drawing it costs a frame of the preview.
const THUMB_EVERY = 15000;
let thumb = { id: '', json: '', url: '', at: 0 };

export async function saveNow(fresh = false): Promise<void> {
  clearTimeout(saveTimer);
  // With a compound clip open, the whole project is saved, its edits included.
  const p = rootProject();
  const json = JSON.stringify(p);
  const stale = thumb.id !== p.id || thumb.json !== json;
  if (json === lastSaved && !(fresh && stale)) return;
  if (stale && (fresh || thumb.id !== p.id || !thumb.url || Date.now() - thumb.at > THUMB_EVERY)) {
    // an empty project has nothing to show, and a new one is saved before the editor opens, so skip drawing it
    const url = p.clips.length ? await thumbnailAsync(p) : '';
    thumb = { id: p.id, json, url, at: Date.now() };
  }
  try {
    await db.putProject({ id: p.id, project: p, thumb: thumb.id === p.id ? thumb.url : '', updatedAt: p.updatedAt });
    lastSaved = json;
  } catch (e) {
    console.warn('Autosave failed', e);
    if (app.get().storageOk) toast('Could not save to this browser. Export your video before closing the page.', 6000);
    app.set({ storageOk: false });
  }
}

onProjectChange(() => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveNow(), 700);
});

window.addEventListener('pagehide', () => void saveNow());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void saveNow();
});

// ---------- projects ----------

export async function newProject(ratio: Ratio = '16:9'): Promise<void> {
  player.pause();
  clearLibrary();
  const list = await db.listProjects().catch(() => []);
  const p = createProject(nextProjectName(list.map((r) => r.project.name)), ratio);
  loadProject(p);
  lastSaved = '';
  await saveNow();
  app.set({ screen: 'editor' });
}

/** Opens a saved project. `visitMedia` are media this browser couldn't keep, loaded for this visit only. */
export async function openProject(id: string, visitMedia: { asset: MediaAsset; blob: Blob }[] = []): Promise<void> {
  player.pause();
  app.set({ busy: 'Opening project' });
  try {
    const rec = await db.getProject(id);
    if (!rec) throw new Error('Project not found');
    const p = migrate(rec.project);
    clearLibrary();
    const media = [...(await db.mediaForProject(id).catch(() => [])), ...visitMedia];
    // Pictures and sound load in the background; the editor opens right away.
    await Promise.all(media.map((m) => loadMedia(m.asset, m.blob).catch(() => undefined)));
    loadProject(p);
    lastSaved = JSON.stringify(p);
    app.set({ screen: 'editor' });
  } catch (e) {
    toast('Could not open the project: ' + (e as Error).message, 5000);
  } finally {
    app.set({ busy: null });
  }
}

/**
 * Opens a project made outside the editor (from a template) whose media are already in the library, and saves it.
 */
export async function openBuiltProject(p: Project): Promise<void> {
  player.pause();
  loadProject(p);
  lastSaved = '';
  await saveNow();
  app.set({ screen: 'editor' });
}

export async function closeProject(): Promise<void> {
  player.pause();
  closeAllCompounds();
  await saveNow(true);
  app.set({ screen: 'home' });
}

export async function renameProject(name: string): Promise<void> {
  edit((p) => {
    p.name = name.trim() || 'Untitled project';
  });
}

/** Renames a saved project from the projects list (the open project is renamed in the top bar). */
export async function renameSavedProject(id: string, name: string): Promise<void> {
  const rec = await db.getProject(id);
  if (!rec) return;
  const clean = name.trim() || 'Untitled project';
  await db.putProject({ ...rec, project: { ...rec.project, name: clean } });
}

export async function duplicateProject(id: string): Promise<void> {
  const rec = await db.getProject(id);
  if (!rec) return;
  const copy = createProject(rec.project.name + ' copy', rec.project.ratio);
  const p: Project = { ...structuredClone(rec.project), id: copy.id, name: copy.name, createdAt: copy.createdAt, updatedAt: Date.now() };
  await db.putProject({ id: p.id, project: p, thumb: rec.thumb, updatedAt: p.updatedAt });
  const media = await db.mediaForProject(id);
  await db.linkMedia(
    media.map((m) => m.id),
    p.id,
  );
}

// ---------- media ----------

let importing = 0;

export async function importFiles(
  files: File[],
  opts: { addToTimeline?: boolean; quiet?: boolean; busy?: string; tweak?: (a: MediaAsset, f: File) => void } = {},
): Promise<MediaAsset[]> {
  const pid = editor.get().project.id;
  const out: MediaAsset[] = [];
  importing++;
  app.set({ busy: opts.busy ?? (files.length > 1 ? `Importing ${files.length} files` : 'Importing') });
  try {
    for (const f of files) {
      try {
        const asset = await probe(f);
        opts.tweak?.(asset, f);
        try {
          await db.putMedia(asset, f, pid);
        } catch {
          app.set({ storageOk: false });
        }
        await loadMedia(asset, f);
        out.push(asset);
      } catch {
        toast(`Couldn't open ${f.name}. Try MP4, MOV, WebM, JPG, PNG, MP3 or WAV.`, 5000);
      }
    }
  } finally {
    importing--;
    if (!importing) app.set({ busy: null });
  }
  if (opts.addToTimeline) for (const a of out) addMediaToTimeline(a.id);
  if (out.length && !opts.quiet) toast(out.length === 1 ? `Imported ${out[0]!.name}` : `Imported ${out.length} files`);
  return out;
}

/** Stores a file the editor made itself (a reversed copy, a frozen frame). It stays out of the media panel. */
export async function addDerivedMedia(file: File, extra: Partial<MediaAsset> = {}): Promise<MediaAsset> {
  const asset = { ...(await probe(file)), ...extra };
  asset.derived = true;
  try {
    await db.putMedia(asset, file, editor.get().project.id);
  } catch {
    app.set({ storageOk: false });
  }
  await loadMedia(asset, file);
  return asset;
}

/** Puts a media file on the timeline. Pictures and video go on the main track at the playhead; sound goes on an audio track. */
export function addMediaToTimeline(mediaId: string, at?: number, trackId?: string): void {
  const m = getMedia(mediaId);
  if (!m) return;
  const a = m.asset;
  const kind = a.kind;
  // A video or sound with in and out marks adds just the marked part.
  const part = partFor(a);
  const clip = createClip(kind, {
    name: a.name,
    mediaId,
    duration: wholeFrames(part.duration, editor.get().project.fps),
    inPoint: part.inPoint,
  });
  edit((p) => {
    addClip(p, clip, { at: at ?? getPlayhead(), trackId });
  }, [clip.id]);
}

export function addText(style: Partial<TextStyle> = {}, at?: number): void {
  const clip = createClip('text', { name: style.content?.split('\n')[0] || 'Text', text: style, duration: prefs().text });
  edit((p) => {
    addClip(p, clip, { at: at ?? getPlayhead(), toMain: false });
  }, [clip.id]);
  editor.set({ inspectorTab: 'text' });
}

export function addColor(color: string, at?: number): void {
  const clip = createClip('color', { color, name: 'Color', duration: prefs().text });
  edit((p) => {
    addClip(p, clip, { at: at ?? getPlayhead() });
  }, [clip.id]);
}

/** A new 16:9 project holding the sample clips, as from the projects screen's Open a sample project. */
export async function startSampleProject(): Promise<void> {
  // show the wait at once: the new project is saved before the sample clips start
  app.set({ busy: 'Making sample clips on this device' });
  try {
    await newProject('16:9');
  } catch (e) {
    app.set({ busy: null });
    throw e;
  }
  await loadSampleProject();
}

export async function loadSampleProject(): Promise<void> {
  app.set({ busy: 'Making sample clips on this device' });
  try {
    const files = await makeSampleFiles((n) => app.set({ busy: `Making sample clips on this device (${Math.round(n * 100)}%)` }));
    const assets = await importFiles(files);
    const music = assets.find((a) => a.kind === 'audio');
    edit((p) => {
      for (const a of assets.filter((x) => x.kind !== 'audio')) {
        addClip(p, createClip(a.kind, { name: a.name, mediaId: a.id, duration: wholeFrames(clipLength(a), p.fps) }), {
          at: 1e9,
        });
      }
      if (music) {
        const c = createClip('audio', { name: music.name, mediaId: music.id, duration: wholeFrames(Math.min(music.duration, projectDuration(p)), p.fps) });
        c.volume = { value: 0.6 };
        c.fadeOut = 1.5;
        addClip(p, c, { at: 0 });
      }
      const title = createClip('text', { name: 'Welcome', text: { content: 'Made with Clipora', size: 110 }, duration: 3 });
      title.transform.y = { value: -0.28 };
      addClip(p, title, { at: 0.5, toMain: false });
    }, []);
    setPlayhead(0);
    toast(currentLayout() === 'computer' ? 'Sample project ready. Press Space to play.' : 'Sample project ready. Tap play to watch it.');
  } catch (e) {
    toast('Could not make sample clips here: ' + (e as Error).message, 6000);
  } finally {
    app.set({ busy: null });
  }
}

// ---------- editing commands ----------

export function splitAtPlayhead(): void {
  // Cuts land on a whole frame, so both halves start and end on frames that exist in the video.
  const t = toFrame(getPlayhead(), editor.get().project.fps);
  const sel = editor.get().selection;
  let made = 0;
  edit((p) => {
    const under = p.clips.filter((c) => c.start < t && clipEnd(c) > t);
    const targets = sel.length ? under.filter((c) => sel.includes(c.id)) : under;
    if (!targets.length) return false;
    made = splitAt(p, t, targets.map((c) => c.id)).length;
    return made > 0;
  });
  if (!made) toast(sel.length ? 'Move the playhead over the selected clip to split it' : 'Move the playhead over a clip to split it');
}

export function deleteSelection(): void {
  const cut = editor.get().transitionSel;
  if (cut) {
    removeTransition(cut);
    return;
  }
  const mk = editor.get().markerSel;
  if (mk) {
    edit((p) => removeMarker(p, mk));
    editor.set({ markerSel: null });
    return;
  }
  const sel = editor.get().selection;
  if (!sel.length) return;
  edit((p) => deleteClips(p, sel) > 0, []);
}

export function duplicateSelection(): void {
  const sel = editor.get().selection;
  const made: string[] = [];
  edit((p) => {
    for (const id of sel) {
      const d = duplicateClip(p, id);
      if (d) made.push(d.id);
    }
    return made.length > 0;
  }, made);
  if (made.length) select(made);
}

export function selectAll(): void {
  select(editor.get().project.clips.map((c) => c.id));
}

/** True when a clip anywhere in the project uses the file, inside compound clips too. */
function clipsUse(p: Project, mediaId: string): boolean {
  return sceneClips(p).some((s) => s.clip.mediaId === mediaId || !!s.clip.multicam?.angles.some((a) => a.mediaId === mediaId));
}

export function mediaInUse(mediaId: string): boolean {
  const p = rootProject();
  return clipsUse(p, mediaId) || backgroundUsesMedia(p, mediaId);
}

export async function removeMedia(mediaId: string): Promise<void> {
  if (mediaInUse(mediaId)) {
    toast(clipsUse(rootProject(), mediaId) ? 'This file is on the timeline. Delete its clips first.' : 'This picture is a canvas background. Pick another background first.');
    return;
  }
  const { removeFromLibrary } = await import('../media/library');
  removeFromLibrary(mediaId);
  await db.unlinkMedia(mediaId, editor.get().project.id).catch(() => undefined);
}

export { allMedia, mainTrack, clipById };
