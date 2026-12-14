import type { MediaAsset, Project } from '@clipora/core';

/** Local storage for projects and their media, in the browser's IndexedDB. */

const DB_NAME = 'clipora';
const VERSION = 1;

export interface ProjectRecord {
  id: string;
  project: Project;
  /** Small JPEG data URL of the first frame. */
  thumb: string;
  updatedAt: number;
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
    };
    req.onsuccess = () => resolve(req.result);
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

async function store(name: 'projects' | 'media', mode: IDBTransactionMode): Promise<IDBObjectStore> {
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

export async function deleteProject(id: string): Promise<void> {
  await wrap((await store('projects', 'readwrite')).delete(id));
  // Drop media no other project uses.
  const media = await wrap((await store('media', 'readonly')).getAll() as IDBRequest<MediaRecord[]>);
  for (const m of media) {
    if (!m.projects.includes(id)) continue;
    const rest = m.projects.filter((p) => p !== id);
    const s = await store('media', 'readwrite');
    if (rest.length) await wrap(s.put({ ...m, projects: rest }));
    else await wrap(s.delete(m.id));
  }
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
  else await wrap(s.delete(id));
}

/** Asks the browser to keep this site's storage, so projects aren't cleared under storage pressure. */
export async function requestPersistence(): Promise<void> {
  try {
    if (navigator.storage?.persist) await navigator.storage.persist();
  } catch {
    /* not available */
  }
}
