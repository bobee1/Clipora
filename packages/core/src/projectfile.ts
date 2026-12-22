/**
 * Project files: one .clipora file holding a project, every media file it uses and the fonts its text needs, so the
 * project can move to another browser or computer and open exactly as it was. The file is a ZIP (see zip.ts) with a
 * clipora.json table of contents.
 */
import { sceneClips } from './compound';
import { migrate } from './project';
import type { MediaAsset, Project } from './types';

export const PROJECT_FILE_EXT = 'clipora';
export const PROJECT_FILE_FORMAT = 'clipora-project';
export const PROJECT_FILE_VERSION = 1;
export const MANIFEST_NAME = 'clipora.json';

export interface PackedMedia {
  asset: MediaAsset;
  /** Path of the file inside the package. */
  file: string;
}

export interface PackedFont {
  id: string;
  family: string;
  style: string;
  weight: number;
  italic: boolean;
  fileName: string;
  file: string;
}

/** Work Clipora keeps about a media file (a cut-out matte, found faces, camera motion) so it needn't be redone. */
export interface PackedExtra {
  kind: 'matte' | 'faces' | 'bodies' | 'motion' | 'depth';
  mediaId: string;
  /** Everything but a matte's picture data. */
  meta: unknown;
  /** The matte's data, for kind 'matte'. */
  file?: string;
}

export interface ProjectManifest {
  format: typeof PROJECT_FILE_FORMAT;
  version: number;
  savedAt: string;
  app: string;
  project: Project;
  media: PackedMedia[];
  fonts: PackedFont[];
  extras: PackedExtra[];
  /** The small first-frame picture shown on the home screen, as a JPEG data URL. */
  thumb?: string;
}

const EXT_OF_MIME: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/apng': 'png',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
};

/** A safe path for a media file in the package: its id and its own extension. */
export function mediaFilePath(a: MediaAsset): string {
  const fromName = /\.([a-z0-9]{1,5})$/i.exec(a.name)?.[1]?.toLowerCase();
  const ext = fromName ?? EXT_OF_MIME[a.mime.split(';')[0]!.trim()] ?? 'bin';
  return `media/${a.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.${ext}`;
}

export function fontFilePath(f: { id: string; fileName: string }): string {
  const ext = /\.(ttf|otf|woff2?)$/i.exec(f.fileName)?.[1]?.toLowerCase() ?? 'font';
  return `fonts/${f.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40)}.${ext}`;
}

/** Every font family the project's text uses, inside compound clips too. */
export function projectFontFamilies(p: Project): string[] {
  const out = new Set<string>();
  for (const { clip } of sceneClips(p)) if (clip.text?.font) out.add(clip.text.font);
  const walk = (clips: Project['clips']) => {
    for (const c of clips) {
      if (c.text?.font) out.add(c.text.font);
      if (c.compound) walk(c.compound.clips);
    }
  };
  walk(p.clips);
  return [...out];
}

/** Every media id the project uses, inside compound clips too. */
export function projectMediaIds(p: Project): string[] {
  const out = new Set<string>();
  const walk = (clips: Project['clips']) => {
    for (const c of clips) {
      if (c.mediaId) out.add(c.mediaId);
      if (c.processed?.mediaId) out.add(c.processed.mediaId);
      if (c.vocals) out.add(c.vocals.voice).add(c.vocals.music);
      if (c.multicam) for (const a of c.multicam.angles) out.add(a.mediaId);
      if (c.compound) walk(c.compound.clips);
    }
  };
  walk(p.clips);
  return [...out];
}

export function makeManifest(project: Project, media: PackedMedia[], fonts: PackedFont[], extras: PackedExtra[], savedAt = new Date()): ProjectManifest {
  return { format: PROJECT_FILE_FORMAT, version: PROJECT_FILE_VERSION, savedAt: savedAt.toISOString(), app: 'Clipora', project, media, fonts, extras };
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const isPath = (x: unknown): x is string => typeof x === 'string' && /^(media|fonts|extras)\/[a-zA-Z0-9_.-]{1,80}$/.test(x) && !x.includes('..');

/**
 * Checks a package's table of contents and returns it with the project brought up to date, or a plain reason why
 * it can't be opened. Only the files it lists, by safe paths, are ever read.
 */
export function readManifest(raw: unknown, files: Set<string>): { ok: true; manifest: ProjectManifest; missing: string[] } | { ok: false; why: string } {
  if (!isObj(raw) || raw.format !== PROJECT_FILE_FORMAT) return { ok: false, why: 'This isn’t a Clipora project file.' };
  if (typeof raw.version !== 'number' || raw.version > PROJECT_FILE_VERSION)
    return { ok: false, why: 'This project file was saved by a newer Clipora. Update Clipora, then open it again.' };
  let project: Project;
  try {
    project = migrate(raw.project);
  } catch {
    return { ok: false, why: 'The project inside this file is damaged.' };
  }
  const media: PackedMedia[] = [];
  const missing: string[] = [];
  for (const m of Array.isArray(raw.media) ? raw.media : []) {
    if (!isObj(m) || !isObj(m.asset) || typeof m.asset.id !== 'string' || !isPath(m.file)) continue;
    if (!files.has(m.file)) {
      missing.push(String(m.asset.name ?? m.file));
      continue;
    }
    media.push({ asset: m.asset as unknown as MediaAsset, file: m.file });
  }
  const fonts: PackedFont[] = [];
  for (const f of Array.isArray(raw.fonts) ? raw.fonts : []) {
    if (!isObj(f) || typeof f.id !== 'string' || typeof f.family !== 'string' || !isPath(f.file) || !files.has(f.file)) continue;
    fonts.push({
      id: f.id,
      family: f.family,
      style: String(f.style ?? 'Regular'),
      weight: Number(f.weight) || 400,
      italic: !!f.italic,
      fileName: String(f.fileName ?? f.file),
      file: f.file,
    });
  }
  const extras: PackedExtra[] = [];
  for (const e of Array.isArray(raw.extras) ? raw.extras : []) {
    if (!isObj(e) || !['matte', 'faces', 'bodies', 'motion', 'depth'].includes(String(e.kind)) || typeof e.mediaId !== 'string') continue;
    const withFile = e.kind === 'matte' || e.kind === 'depth';
    if (withFile && (!isPath(e.file) || !files.has(e.file))) continue;
    extras.push({ kind: e.kind as PackedExtra['kind'], mediaId: e.mediaId, meta: e.meta, file: withFile ? (e.file as string) : undefined });
  }
  const manifest = makeManifest(project, media, fonts, extras);
  manifest.savedAt = typeof raw.savedAt === 'string' ? raw.savedAt : manifest.savedAt;
  if (typeof raw.thumb === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(raw.thumb) && raw.thumb.length < 400_000) manifest.thumb = raw.thumb;
  return { ok: true, manifest, missing };
}

/** A file name for the package from the project's name. */
export function projectFileName(name: string): string {
  return (name.trim() || 'Clipora project').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80) + '.' + PROJECT_FILE_EXT;
}
