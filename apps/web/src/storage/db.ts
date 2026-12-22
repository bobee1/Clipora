import type { MediaAsset, Project } from '@clipora/core';

/** Local storage for projects and their media, in the browser's IndexedDB. */

const DB_NAME = 'clipora';
const VERSION = 9;

export interface ProjectRecord {
  id: string;
  project: Project;
  /** Small JPEG data URL of the first frame. */
  thumb: string;
  updatedAt: number;
  /** When it was moved to Recently deleted; it is removed for good after TRASH_DAYS. */
  deletedAt?: number;
}

/** A template the user saved from one of their projects. Its media are linked under the key 'tpl:' + id. */
export interface TemplateRecord {
  id: string;
  name: string;
  /** The project, with its video and photo clips numbered as slots. */
  project: Project;
  thumb: string;
  updatedAt: number;
}

export const templateKey = (id: string) => 'tpl:' + id;

/**
 * A remove-background matte for one media file: one byte per pixel per frame, frames packed one after another in
 * index order and gzipped. Kept apart from the media so the media's own record stays light.
 */
export interface MatteRecord {
  id: string;
  w: number;
  h: number;
  video: boolean;
  indices: number[];
  data: Blob;
}

/** Faces found in one media file: per found frame, its index and its faces' points (see FACE_POINTS). */
export interface FaceRecord {
  id: string;
  video: boolean;
  frames: [number, number[][]][];
  /** Frames looked at closely for everyone in them (Find people), not only the first faces seen. */
  deep?: number[];
}

/** How the camera moved in one video, for stabilize: per measured step, its index and [dx, dy, turn, log zoom]. */
export interface MotionRecord {
  id: string;
  fps: number;
  aspect: number;
  exact?: boolean;
  steps: [number, number[]][];
}

/** How near each part of a photo is, for 3D zoom: one byte per pixel, 255 nearest, w x h. */
export interface DepthRecord {
  id: string;
  w: number;
  h: number;
  data: Blob;
}

/** A small copy of a heavy video for smooth editing (proxy media); the full file stays in 'media' for export. */
export interface ProxyRecord {
  id: string;
  w: number;
  h: number;
  fps: number;
  blob: Blob;
}

export interface MediaRecord {
  id: string;
  asset: MediaAsset;
  blob: Blob;
  /** Project ids that use this media. */
  projects: string[];
}

let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('templates')) db.createObjectStore('templates', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('mattes')) db.createObjectStore('mattes', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('faces')) db.createObjectStore('faces', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('motion')) db.createObjectStore('motion', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('depth')) db.createObjectStore('depth', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('fonts')) db.createObjectStore('fonts', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('proxies')) db.createObjectStore('proxies', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('brand')) db.createObjectStore('brand', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab opening a newer version: let it upgrade, and reopen on the next call.
      db.onversionchange = () => {
        db.close();
        dbp = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Storage is blocked by another tab'));
  });
  return dbp;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(name: 'projects' | 'media' | 'templates' | 'mattes' | 'faces' | 'motion' | 'depth' | 'fonts' | 'proxies' | 'brand', mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const db = await open();
  return db.transaction(name, mode).objectStore(name);
}

export async function storageAvailable(): Promise<boolean> {
  try {
    await open();
    return true;
  } catch {
    return false;
  }
}

export async function listProjects(): Promise<ProjectRecord[]> {
  const all = await wrap((await store('projects', 'readonly')).getAll() as IDBRequest<ProjectRecord[]>);
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getProject(id: string): Promise<ProjectRecord | undefined> {
  return wrap((await store('projects', 'readonly')).get(id) as IDBRequest<ProjectRecord | undefined>);
}

export async function putProject(rec: ProjectRecord): Promise<void> {
  await wrap((await store('projects', 'readwrite')).put(rec));
}

/** Moves a project to Recently deleted, or back out of it (null). Its media stay until it is deleted for good. */
export async function setProjectDeleted(id: string, deletedAt: number | null): Promise<void> {
  const rec = await getProject(id);
  if (!rec) return;
  const next: ProjectRecord = { ...rec };
  if (deletedAt === null) delete next.deletedAt;
  else next.deletedAt = deletedAt;
  await putProject(next);
}

export async function deleteProject(id: string): Promise<void> {
  await wrap((await store('projects', 'readwrite')).delete(id));
  await dropLinks(id);
}

/** Takes an owner off every media record, and drops media nothing else uses. */
async function dropLinks(id: string): Promise<void> {
  const media = await wrap((await store('media', 'readonly')).getAll() as IDBRequest<MediaRecord[]>);
  for (const m of media) {
    if (!m.projects.includes(id)) continue;
    const rest = m.projects.filter((p) => p !== id);
    const s = await store('media', 'readwrite');
    if (rest.length) await wrap(s.put({ ...m, projects: rest }));
    else {
      await wrap(s.delete(m.id));
      await deleteMatteRecord(m.id);
      await deleteFaceRecord(m.id);
      await deleteMotionRecord(m.id);
      await deleteDepthRecord(m.id);
    }
  }
}

export async function listTemplates(): Promise<TemplateRecord[]> {
  const all = await wrap((await store('templates', 'readonly')).getAll() as IDBRequest<TemplateRecord[]>);
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getTemplate(id: string): Promise<TemplateRecord | undefined> {
  return wrap((await store('templates', 'readonly')).get(id) as IDBRequest<TemplateRecord | undefined>);
}

export async function putTemplate(rec: TemplateRecord): Promise<void> {
  await wrap((await store('templates', 'readwrite')).put(rec));
}

export async function deleteTemplate(id: string): Promise<void> {
  await wrap((await store('templates', 'readwrite')).delete(id));
  await dropLinks(templateKey(id));
}

export async function putMedia(asset: MediaAsset, blob: Blob, projectId: string): Promise<void> {
  const s = await store('media', 'readwrite');
  const existing = (await wrap(s.get(asset.id) as IDBRequest<MediaRecord | undefined>)) ?? null;
  const projects = existing ? [...new Set([...existing.projects, projectId])] : [projectId];
  const s2 = await store('media', 'readwrite');
  await wrap(s2.put({ id: asset.id, asset, blob, projects } satisfies MediaRecord));
}

export async function linkMedia(ids: string[], projectId: string): Promise<void> {
  for (const id of ids) {
    const s = await store('media', 'readonly');
    const m = await wrap(s.get(id) as IDBRequest<MediaRecord | undefined>);
    if (!m || m.projects.includes(projectId)) continue;
    await wrap((await store('media', 'readwrite')).put({ ...m, projects: [...m.projects, projectId] }));
  }
}

export async function mediaForProject(projectId: string): Promise<MediaRecord[]> {
  const all = await wrap((await store('media', 'readonly')).getAll() as IDBRequest<MediaRecord[]>);
  return all.filter((m) => m.projects.includes(projectId));
}

export async function unlinkMedia(id: string, projectId: string): Promise<void> {
  const m = await wrap((await store('media', 'readonly')).get(id) as IDBRequest<MediaRecord | undefined>);
  if (!m) return;
  const rest = m.projects.filter((p) => p !== projectId);
  const s = await store('media', 'readwrite');
  if (rest.length) await wrap(s.put({ ...m, projects: rest }));
  else {
    await wrap(s.delete(id));
    await deleteMatteRecord(id);
    await deleteFaceRecord(id);
    await deleteDepthRecord(id).catch(() => {});
    await deleteMotionRecord(id);
    await deleteProxyRecord(id);
  }
}

export async function getMatteRecord(id: string): Promise<MatteRecord | undefined> {
  return wrap((await store('mattes', 'readonly')).get(id) as IDBRequest<MatteRecord | undefined>);
}

export async function putMatteRecord(rec: MatteRecord): Promise<void> {
  await wrap((await store('mattes', 'readwrite')).put(rec));
}

export async function deleteMatteRecord(id: string): Promise<void> {
  await wrap((await store('mattes', 'readwrite')).delete(id));
}

export async function getFaceRecord(id: string): Promise<FaceRecord | undefined> {
  return wrap((await store('faces', 'readonly')).get(id) as IDBRequest<FaceRecord | undefined>);
}

export async function putFaceRecord(rec: FaceRecord): Promise<void> {
  await wrap((await store('faces', 'readwrite')).put(rec));
}

/** Deletes a media file's faces, and the bodies kept beside them under 'body:' and its id. */
export async function deleteFaceRecord(id: string): Promise<void> {
  const s = await store('faces', 'readwrite');
  await wrap(s.delete(id));
  if (!id.startsWith('body:')) await wrap(s.delete('body:' + id));
}

/** Asks the browser to keep this site's storage, so projects aren't cleared under storage pressure. */
export async function requestPersistence(): Promise<void> {
  try {
    if (navigator.storage?.persist) await navigator.storage.persist();
  } catch {
    /* not available */
  }
}

export async function getMotionRecord(id: string): Promise<MotionRecord | undefined> {
  return wrap((await store('motion', 'readonly')).get(id) as IDBRequest<MotionRecord | undefined>);
}

export async function putMotionRecord(rec: MotionRecord): Promise<void> {
  await wrap((await store('motion', 'readwrite')).put(rec));
}

export async function deleteMotionRecord(id: string): Promise<void> {
  await wrap((await store('motion', 'readwrite')).delete(id));
}

export async function getDepthRecord(id: string): Promise<DepthRecord | undefined> {
  return wrap((await store('depth', 'readonly')).get(id) as IDBRequest<DepthRecord | undefined>);
}

export async function putDepthRecord(rec: DepthRecord): Promise<void> {
  await wrap((await store('depth', 'readwrite')).put(rec));
}

export async function deleteDepthRecord(id: string): Promise<void> {
  await wrap((await store('depth', 'readwrite')).delete(id));
}

export async function getProxyRecord(id: string): Promise<ProxyRecord | undefined> {
  return wrap((await store('proxies', 'readonly')).get(id) as IDBRequest<ProxyRecord | undefined>);
}

export async function putProxyRecord(rec: ProxyRecord): Promise<void> {
  await wrap((await store('proxies', 'readwrite')).put(rec));
}

export async function deleteProxyRecord(id: string): Promise<void> {
  await wrap((await store('proxies', 'readwrite')).delete(id));
}

/** A font the person added: kept in this browser and offered for text in every project. */
export interface FontRecord {
  /** A hash of the file, so the same file is kept once. */
  id: string;
  family: string;
  style: string;
  weight: number;
  italic: boolean;
  /** The file's own name. */
  fileName: string;
  blob: Blob;
  addedAt: number;
}

export async function listFonts(): Promise<FontRecord[]> {
  const all = await wrap((await store('fonts', 'readonly')).getAll() as IDBRequest<FontRecord[]>);
  return all.sort((a, b) => a.addedAt - b.addedAt);
}

export async function putFont(rec: FontRecord): Promise<void> {
  await wrap((await store('fonts', 'readwrite')).put(rec));
}

export async function deleteFont(id: string): Promise<void> {
  await wrap((await store('fonts', 'readwrite')).delete(id));
}

/** The brand kit's settings (id 'kit') and its logos (ids starting 'logo:'), kept in this browser for every project. */
export interface BrandKitRecord {
  id: 'kit';
  kit: unknown;
}
export interface BrandLogoRecord {
  id: string;
  name: string;
  blob: Blob;
  width: number;
  height: number;
  addedAt: number;
}

export async function getBrandKit(): Promise<unknown> {
  const r = (await wrap((await store('brand', 'readonly')).get('kit'))) as BrandKitRecord | undefined;
  return r?.kit;
}

export async function putBrandKit(kit: unknown): Promise<void> {
  await wrap((await store('brand', 'readwrite')).put({ id: 'kit', kit }));
}

export async function listBrandLogos(): Promise<BrandLogoRecord[]> {
  const all = (await wrap((await store('brand', 'readonly')).getAll())) as (BrandKitRecord | BrandLogoRecord)[];
  return (all.filter((r) => r.id.startsWith('logo:')) as BrandLogoRecord[]).sort((a, b) => a.addedAt - b.addedAt);
}

export async function putBrandLogo(rec: BrandLogoRecord): Promise<void> {
  await wrap((await store('brand', 'readwrite')).put(rec));
}

export async function deleteBrandLogo(id: string): Promise<void> {
  await wrap((await store('brand', 'readwrite')).delete(id));
}
