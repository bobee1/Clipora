/**
 * Clipora's phone apps: Android (step 140) and iPhone and iPad (step 142). Each is the same editor inside an app made
 * with Capacitor (mobile/), which puts its bridge on the page as window.Capacitor; in a browser there is none. The
 * apps' web views can't save a download made in the page or open the web share sheet, so files go to the app's
 * ClipFiles plugin in pieces instead: Android saves them in Downloads > Clipora, iOS in the Files app under
 * On My iPhone (or iPad) > Clipora.
 */
import { chunkPlan } from '@clipora/core';

interface CapacitorBridge {
  getPlatform(): string;
  isNativePlatform(): boolean;
  nativePromise<T = unknown>(plugin: string, method: string, options?: Record<string, unknown>): Promise<T>;
}

export type NativeOs = 'android' | 'ios';

function bridge(): { cap: CapacitorBridge; os: NativeOs } | null {
  const c = (globalThis as { Capacitor?: CapacitorBridge }).Capacitor;
  try {
    if (!c || typeof c.nativePromise !== 'function' || !c.isNativePlatform?.()) return null;
    const os = c.getPlatform?.();
    return os === 'android' || os === 'ios' ? { cap: c, os } : null;
  } catch {
    return null;
  }
}

/** 'android' or 'ios' inside Clipora's phone apps, null in a browser or the desktop app. */
export const nativeOs = (): NativeOs | null => bridge()?.os ?? null;
export const isNativeApp = (): boolean => bridge() !== null;
export const isAndroid = (): boolean => nativeOs() === 'android';
export const isIosApp = (): boolean => nativeOs() === 'ios';

export interface NativeInfo {
  /** The app's own version, e.g. "0.5.0". */
  version: string;
  /** Android's or iOS's version, e.g. "14" or "18.2". */
  android?: string;
  ios?: string;
  /** The web view's version (Android). */
  webview?: string;
  /** "iPhone" or "iPad" (iOS). */
  device?: string;
  /** 'release' (signed for release: newer versions install over it) or 'test'. */
  build?: 'release' | 'test';
}

let info: Promise<NativeInfo | null> | null = null;
let known: NativeInfo | null = null;
/** The app's version and the system's (null outside the phone apps, or from an app too old to say). */
export function nativeInfo(): Promise<NativeInfo | null> {
  const b = bridge();
  if (!b) return Promise.resolve(null);
  // an early ask can come before the app's plugin answers: a failure isn't kept, so the next ask tries again
  const p = (info ??= b.cap.nativePromise<NativeInfo>('ClipFiles', 'info').then(
    (i) => (known = i),
    () => {
      info = null;
      return null;
    },
  ));
  return p;
}

/** What the phone apps call the device: "iPhone", "iPad" or "phone". */
export const deviceWord = (): string => (isIosApp() ? (known?.device === 'iPad' ? 'iPad' : 'iPhone') : 'phone');

/** Where saved files go, in the words of the Files app. */
export const nativeFolder = (): string => (isIosApp() ? `Files > On My ${deviceWord()} > Clipora` : 'Downloads > Clipora');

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

/** Saves the file where the phone app keeps them (see nativeFolder). */
export async function nativeSave(name: string, data: Blob): Promise<void> {
  const b = bridge();
  if (!b) throw new Error('Not a phone app');
  const id = await handOver(b.cap, name, data);
  await b.cap.nativePromise('ClipFiles', 'save', { id, mime: mimeOf(data) });
}

/** Opens the phone's share sheet with the file. */
export async function nativeShare(file: File, title: string): Promise<void> {
  const b = bridge();
  if (!b) throw new Error('Not a phone app');
  const id = await handOver(b.cap, file.name, file);
  await b.cap.nativePromise('ClipFiles', 'share', { id, mime: mimeOf(file), title });
}
