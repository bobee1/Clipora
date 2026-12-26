/**
 * Saving a project as one .clipora file (the project, its media, the fonts its text uses and saved analysis) and
 * opening such a file as a new project in this browser.
 */
import {
  MANIFEST_NAME,
  buildZip,
  fontFilePath,
  makeManifest,
  mediaFilePath,
  projectFileName,
  projectFontFamilies,
  readManifest,
  readZip,
  uid,
  zipEntryOk,
  type PackedExtra,
  type PackedFont,
  type MediaAsset,
  type PackedMedia,
} from '@clipora/core';
import * as db from '../storage/db';
import { app, openProject, saveNow } from './actions';
import { editor, toast } from './editor';
import { addFontRecords, fontsKeptForVisit } from './fontActions';
import { saveFile, savedWhere } from '../platform/downloads';
import { allMedia } from '../media/library';

/** Builds the .clipora file for a saved project. */
export async function packProject(projectId: string, onProgress?: (f: number) => void): Promise<{ name: string; blob: Blob }> {
  const rec = await db.getProject(projectId);
  if (!rec) throw new Error('The project isn’t saved in this browser.');
  const p = rec.project;
  const files: { name: string; data: Blob | string }[] = [];
  const media: PackedMedia[] = [];
  const extras: PackedExtra[] = [];
  const records: { id: string; asset: MediaAsset; blob: Blob }[] = await db.mediaForProject(projectId).catch(() => []);
  // Media this browser couldn't keep (Safari's private windows don't store files) still come from what the open
  // project has loaded, so the file holds them
  if (editor.get().project.id === projectId) {
    const kept = new Set(records.map((m) => m.id));
    for (const m of allMedia()) if (!kept.has(m.asset.id)) records.push({ id: m.asset.id, asset: m.asset, blob: m.blob });
  }
  for (const m of records) {
    const file = mediaFilePath(m.asset);
    media.push({ asset: m.asset, file });
    files.push({ name: file, data: m.blob });
    const matte = await db.getMatteRecord(m.id).catch(() => undefined);
    if (matte) {
      const { data, ...meta } = matte;
      const mf = `extras/${file.slice(6)}.matte`;
      extras.push({ kind: 'matte', mediaId: m.id, meta, file: mf });
      files.push({ name: mf, data });
    }
    const faces = await db.getFaceRecord(m.id).catch(() => undefined);
    if (faces) extras.push({ kind: 'faces', mediaId: m.id, meta: faces });
    // The body found for body retouch is kept beside the faces, under its own key.
    const bodies = await db.getFaceRecord('body:' + m.id).catch(() => undefined);
    if (bodies) extras.push({ kind: 'bodies', mediaId: m.id, meta: bodies });
    const motion = await db.getMotionRecord(m.id).catch(() => undefined);
    if (motion) extras.push({ kind: 'motion', mediaId: m.id, meta: motion });
    const depth = await db.getDepthRecord(m.id).catch(() => undefined);
    if (depth) {
      const { data, ...meta } = depth;
      const df = `extras/${file.slice(6)}.depth`;
      extras.push({ kind: 'depth', mediaId: m.id, meta, file: df });
      files.push({ name: df, data });
    }
  }
  const families = new Set(projectFontFamilies(p));
  const fonts: PackedFont[] = [];
  const kept = await db.listFonts().catch(() => [] as db.FontRecord[]);
  for (const f of [...kept, ...fontsKeptForVisit().filter((v) => !kept.some((k) => k.id === v.id))]) {
    if (!families.has(f.family)) continue;
    const file = fontFilePath(f);
    fonts.push({ id: f.id, family: f.family, style: f.style, weight: f.weight, italic: f.italic, fileName: f.fileName, file });
    files.push({ name: file, data: f.blob });
  }
  const manifest = { ...makeManifest(p, media, fonts, extras), thumb: rec.thumb || undefined };
  const blob = await buildZip([{ name: MANIFEST_NAME, data: JSON.stringify(manifest) }, ...files], { onProgress });
  return { name: projectFileName(p.name), blob };
}

/** Saves the open project (or one from the home screen) as a .clipora file. */
export async function saveProjectFile(projectId = editor.get().project.id): Promise<void> {
  const open = app.get().screen === 'editor' && editor.get().project.id === projectId;
  app.set({ busy: 'Packing the project file' });
  try {
    if (open) await saveNow(true);
    const { name, blob } = await packProject(projectId, (f) => app.set({ busy: `Packing the project file (${Math.round(f * 100)}%)` }));
    app.set({ busy: null });
    const r = await saveFile(name, blob);
    if (r === 'saved' || r === 'downloaded') toast(`Saved ${name} (${sizeText(blob.size)})${savedWhere()}. Open it in Clipora on any computer or phone.`, 5000);
    else if (r === 'declined') toast('Saving was cancelled.');
    else toast('This page couldn’t save the file just now. Try again in a moment.', 5000);
  } catch (e) {
    toast('Couldn’t pack the project: ' + ((e as Error).message || String(e)), 6000);
  } finally {
    app.set({ busy: null });
  }
}

function sizeText(bytes: number): string {
  return bytes > 1e6 ? (bytes / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1e3)) + ' KB';
}

/** Opens a .clipora file as a new project in this browser. Returns the new project's id, or null if it couldn't. */
export async function openProjectFile(file: Blob): Promise<string | null> {
  app.set({ busy: 'Opening the project file' });
  try {
    const entries = await readZip(file);
    const byName = new Map(entries.map((e) => [e.name, e]));
    const head = byName.get(MANIFEST_NAME);
    if (!head) throw new Error('This isn’t a Clipora project file.');
    let raw: unknown;
    try {
      raw = JSON.parse(await head.blob.text());
    } catch {
      throw new Error('The project inside this file is damaged.');
    }
    const r = readManifest(raw, new Set(byName.keys()));
    if (!r.ok) throw new Error(r.why);
    const { manifest, missing } = r;
    // Check every file against its checksum before anything is kept.
    const parts = [head, ...manifest.media.map((m) => byName.get(m.file)!), ...manifest.fonts.map((f) => byName.get(f.file)!)];
    for (let i = 0; i < parts.length; i++) {
      app.set({ busy: `Checking the project file (${Math.round(((i + 1) / parts.length) * 100)}%)` });
      if (!(await zipEntryOk(parts[i]!))) throw new Error(`"${parts[i]!.name}" in this file is damaged. Copy the file again and try once more.`);
    }
    const p = manifest.project;
    p.id = uid('p');
    p.updatedAt = Date.now();
    app.set({ busy: 'Opening the project file' });
    // Media this browser can't keep (Safari's private windows) open for this visit only
    const visitMedia: { asset: MediaAsset; blob: Blob }[] = [];
    for (const m of manifest.media) {
      const blob = new Blob([byName.get(m.file)!.blob], { type: m.asset.mime });
      await db.putMedia(m.asset, blob, p.id).catch(() => visitMedia.push({ asset: m.asset, blob }));
    }
    for (const x of manifest.extras) {
      try {
        if (x.kind === 'matte' && x.file) {
          if (!(await db.getMatteRecord(x.mediaId))) await db.putMatteRecord({ ...(x.meta as Omit<db.MatteRecord, 'data'>), id: x.mediaId, data: new Blob([byName.get(x.file)!.blob]) });
        } else if (x.kind === 'faces') {
          if (!(await db.getFaceRecord(x.mediaId))) await db.putFaceRecord({ ...(x.meta as db.FaceRecord), id: x.mediaId });
        } else if (x.kind === 'bodies') {
          const id = 'body:' + x.mediaId;
          if (!(await db.getFaceRecord(id))) await db.putFaceRecord({ ...(x.meta as db.FaceRecord), id });
        } else if (x.kind === 'motion') {
          if (!(await db.getMotionRecord(x.mediaId))) await db.putMotionRecord({ ...(x.meta as db.MotionRecord), id: x.mediaId });
        } else if (x.kind === 'depth' && x.file) {
          const meta = x.meta as Partial<db.DepthRecord>;
          const blob = byName.get(x.file)!.blob;
          if (!(await db.getDepthRecord(x.mediaId)) && Number(meta.w) > 0 && Number(meta.h) > 0 && blob.size === Number(meta.w) * Number(meta.h))
            await db.putDepthRecord({ id: x.mediaId, w: Number(meta.w), h: Number(meta.h), data: new Blob([blob]) });
        }
      } catch {
        /* saved analysis is only a shortcut; it is made again when needed */
      }
    }
    await addFontRecords(
      await Promise.all(
        manifest.fonts.map(async (f) => ({
          id: f.id,
          family: f.family,
          style: f.style,
          weight: f.weight,
          italic: f.italic,
          fileName: f.fileName,
          blob: new Blob([byName.get(f.file)!.blob]),
          addedAt: Date.now(),
        })),
      ),
    );
    await db.putProject({ id: p.id, project: p, thumb: manifest.thumb ?? '', updatedAt: p.updatedAt });
    app.set({ busy: null });
    await openProject(p.id, visitMedia);
    if (visitMedia.length) toast(`Opened ${p.name}. This browser couldn't keep its media, so export or save the project file again before closing the page.`, 8000);
    else if (missing.length)
      toast(`Opened ${p.name}, but ${missing.length === 1 ? `the file ${missing[0]} wasn’t` : `${missing.length} files weren’t`} in the project file. Use Replace on those clips.`, 8000);
    else toast(`Opened ${p.name} from the project file`);
    return p.id;
  } catch (e) {
    toast('Couldn’t open the project file: ' + ((e as Error).message || String(e)), 7000);
    return null;
  } finally {
    app.set({ busy: null });
  }
}
