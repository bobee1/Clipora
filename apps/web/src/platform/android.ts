/**
 * Clipora for Android (step 140): the same editor inside an Android app (Capacitor, in mobile/). The app puts its
 * bridge on the page as window.Capacitor; in a browser there is none. An Android WebView can't save a download
 * made in the page or open the web share sheet, so files go to the app's ClipFiles plugin in pieces instead.
 */
import { chunkPlan } from '@clipora/core';

interface CapacitorBridge {
  getPlatform(): string;
  isNativePlatform(): boolean;
  isPluginAvailable?(name: string): boolean;
  nativePromise<T = unknown>(plugin: string, method: string, options?: Record<string, unknown>): Promise<T>;
}

export function android(): CapacitorBridge | null {
  const c = (globalThis as { Capacitor?: CapacitorBridge }).Capacitor;
  try {
    return c && typeof c.nativePromise === 'function' && c.isNativePlatform?.() && c.getPlatform?.() === 'android' ? c : null;
  } catch {
    return null;
  }
}

export const isAndroid = (): boolean => android() !== null;

export interface AndroidInfo {
  /** The app's own version, e.g. "0.5.0". */
  version: string;
  /** Android's version, e.g. "14". */
  android: string;
  /** The system WebView's version, which runs the editor. */
  webview: string;
  /** 'release' (signed with Clipora's release key: newer versions install over it) or 'test' (step 141). */
  build?: 'release' | 'test';
}

let info: Promise<AndroidInfo | null> | null = null;
/** The app's version and Android's (null outside the Android app, or from an app too old to say). */
export function androidInfo(): Promise<AndroidInfo | null> {
  const cap = android();
  if (!cap) return Promise.resolve(null);
  info ??= cap.nativePromise<AndroidInfo>('ClipFiles', 'info').catch(() => null);
  return info;
}

/** Where saved files go, in the words of the Files app. */
export const ANDROID_FOLDER = 'Downloads > Clipora';

/** How much of the file goes over the bridge at a time (it travels as text, a third bigger). */
const CHUNK = 3 * 1024 * 1024;

function base64(part: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result);
      resolve(s.slice(s.indexOf(',') + 1));
    };
    r.onerror = () => reject(r.error ?? new Error('Could not read the file'));
    r.readAsDataURL(part);
  });
}

/** Hands the file to the app in pieces; the result is the app's id for it. */
async function handOver(cap: CapacitorBridge, name: string, data: Blob): Promise<string> {
  const { id } = await cap.nativePromise<{ id: string }>('ClipFiles', 'begin', { name });
  try {
    for (const [a, b] of chunkPlan(data.size, CHUNK)) await cap.nativePromise('ClipFiles', 'append', { id, data: await base64(data.slice(a, b)) });
  } catch (e) {
    void cap.nativePromise('ClipFiles', 'discard', { id }).catch(() => {});
    throw e;
  }
  return id;
}

const mimeOf = (data: Blob): string => data.type || 'application/octet-stream';

/** Saves the file in Downloads > Clipora. */
export async function androidSave(name: string, data: Blob): Promise<void> {
  const cap = android();
  if (!cap) throw new Error('Not the Android app');
  const id = await handOver(cap, name, data);
  await cap.nativePromise('ClipFiles', 'save', { id, mime: mimeOf(data) });
}

/** Opens Android's share sheet with the file. */
export async function androidShare(file: File, title: string): Promise<void> {
  const cap = android();
  if (!cap) throw new Error('Not the Android app');
  const id = await handOver(cap, file.name, file);
  await cap.nativePromise('ClipFiles', 'share', { id, mime: mimeOf(file), title });
}
