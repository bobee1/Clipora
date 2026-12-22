/**
 * Working offline (step 122). After the first visit a service worker keeps Clipora's own files on the device, so the
 * editor opens, edits and exports with no connection. The files fall in two groups:
 * - the app: the page, its scripts, styles, fonts, icons and legal pages, kept as soon as Clipora is first opened;
 * - the AI tools' engines: the face, body and background finders and the engine the downloaded models run on, kept
 *   when a tool first uses them, or all at once when the person saves the AI tools for offline use.
 * Models a tool downloads (speech, voices, translation and the rest) are kept by the tools themselves after first use.
 */

export type OfflineGroup = 'app' | 'tools' | 'skip';

/** One built file, by its path from the app's folder, and its size in bytes. */
export interface OfflineFile {
  p: string;
  s: number;
}

export interface OfflinePlan {
  /** Changes whenever any file changes, so a new deploy is kept beside the old one until it is ready. */
  version: string;
  app: OfflineFile[];
  tools: OfflineFile[];
  appBytes: number;
  toolsBytes: number;
}

/** Files only the AI tools load: their worker scripts, WebAssembly, packed model data and the finders' loaders. */
const TOOL_FILE = /(Worker-[\w-]+\.js$|^ort-wasm|^face_mesh|^pose[_-]|^selfie_segmentation|\.(wasm|data|tflite|binarypb)$)/;

/** Which group a built file belongs to; server settings, the service worker itself and models folders are left out. */
export function offlineGroup(path: string): OfflineGroup {
  const p = path.replace(/\\/g, '/').replace(/^\.?\//, '');
  const name = p.split('/').pop() ?? p;
  if (!p || p === '_headers' || p === '_redirects' || p === 'sw.js' || name.startsWith('.') || p.endsWith('.map')) return 'skip';
  if (p.startsWith('models/')) return 'skip';
  if (p.startsWith('assets/') && TOOL_FILE.test(name)) return 'tools';
  return 'app';
}

/** A short, stable fingerprint (FNV-1a, 32 bits) of a text, as 8 hex digits. */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Sorts a build's files into the two groups and names the version from the build and every file's name and size. */
export function offlinePlan(files: readonly OfflineFile[], build: string): OfflinePlan {
  const sorted = [...files].map((f) => ({ p: f.p.replace(/\\/g, '/').replace(/^\.?\//, ''), s: f.s })).sort((a, b) => (a.p < b.p ? -1 : a.p > b.p ? 1 : 0));
  const app = sorted.filter((f) => offlineGroup(f.p) === 'app');
  const tools = sorted.filter((f) => offlineGroup(f.p) === 'tools');
  const sum = (l: OfflineFile[]) => l.reduce((n, f) => n + f.s, 0);
  const tag = build.replace(/[^\w.-]+/g, '-').replace(/^-|-$/g, '') || 'build';
  return {
    version: `${tag}-${fingerprint([...app, ...tools].map((f) => `${f.p}:${f.s}`).join('\n'))}`,
    app,
    tools,
    appBytes: sum(app),
    toolsBytes: sum(tools),
  };
}

/** What the service worker reports: how many of each group's files are kept on this device. */
export interface OfflineCounts {
  version: string;
  appHave: number;
  appTotal: number;
  toolsHave: number;
  toolsTotal: number;
  toolsBytes: number;
  toolsHaveBytes: number;
  /** The person asked to keep every AI tool's files. */
  toolsSaved: boolean;
}

export type OfflineReadiness = 'unavailable' | 'preparing' | 'ready';

/** Whether Clipora can open with no connection yet. */
export function offlineReadiness(c: OfflineCounts | null, supported: boolean): OfflineReadiness {
  if (!supported) return 'unavailable';
  if (!c || c.appTotal === 0 || c.appHave < c.appTotal) return 'preparing';
  return 'ready';
}

/** How the AI tools stand offline, in words for the settings window. */
export function toolsOfflineText(c: OfflineCounts | null): string {
  if (!c || !c.toolsTotal) return 'Not known yet';
  if (c.toolsHave >= c.toolsTotal) return 'Saved on this device';
  if (c.toolsSaved) return `${c.toolsHave} of ${c.toolsTotal} files saved; save again to finish`;
  if (c.toolsHave > 0) return `Those you've used are saved (${c.toolsHave} of ${c.toolsTotal} files)`;
  return 'Not saved yet';
}
