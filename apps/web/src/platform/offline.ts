import { isDesktop } from './desktop';
import { isNativeApp } from './nativeApp';
import { offlineReadiness, type OfflineCounts } from '@clipora/core';
import { createStore, useStore } from '../state/createStore';

/**
 * Working offline (step 122): registers the service worker that keeps Clipora's files on this device, and tracks
 * whether the device is online and how much is kept. The service worker is in apps/web/sw/sw.js.
 */
export interface OfflineState {
  /** The browser and this address allow a service worker (not the private preview page, not the dev server). */
  supported: boolean;
  online: boolean;
  counts: OfflineCounts | null;
  /** Saving the AI tools: bytes done of total, or null when not saving. */
  saving: { done: number; total: number } | null;
}

export const offline = createStore<OfflineState>({
  supported: false,
  online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  counts: null,
  saving: null,
});
export const useOffline = <T,>(pick: (s: OfflineState) => T) => useStore(offline, pick);
export const useOnline = () => useStore(offline, (s) => s.online);
export const useOfflineReady = () => useStore(offline, (s) => (isDesktop() ? 'ready' : offlineReadiness(s.counts, s.supported)));

/** Whether a service worker can run here: a built Clipora, opened as its own page, over https or on this computer. */
export function canWorkOffline(): boolean {
  try {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return false;
    if (isNativeApp()) return false; // the phone apps have their files already
    if (window.top !== window) return false;
    if (/[?&]nosw(=|&|$)/.test(location.search)) return false;
    const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    return location.protocol === 'https:' || (location.protocol === 'http:' && local);
  } catch {
    return false;
  }
}

let reg: ServiceWorkerRegistration | null = null;

/** Sends a message to the service worker and gets each answer until `last` says the job is over. */
function ask(type: string, onMsg?: (m: { type: string; [k: string]: unknown }) => void): Promise<{ type: string; counts?: OfflineCounts; failed?: number; message?: string }> {
  return new Promise((resolve, reject) => {
    const sw = navigator.serviceWorker.controller ?? reg?.active ?? null;
    if (!sw) return reject(new Error('Clipora is still getting ready to work offline'));
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => {
      const m = e.data as { type: string; counts?: OfflineCounts; message?: string };
      if (m.type === 'progress') onMsg?.(m);
      else {
        ch.port1.close();
        if (m.type === 'error') reject(new Error(m.message));
        else resolve(m);
      }
    };
    sw.postMessage({ type }, [ch.port2]);
  });
}

/** Asks the service worker how much of Clipora is kept on this device. */
export async function refreshOffline(): Promise<OfflineCounts | null> {
  if (!offline.get().supported) return null;
  try {
    const r = await ask('counts');
    if (r.counts) offline.set({ counts: r.counts });
    return r.counts ?? null;
  } catch {
    return null;
  }
}

/** Keeps every AI tool's files on this device, reporting progress. */
export async function saveToolsOffline(): Promise<{ ok: boolean; failed: number }> {
  if (!offline.get().supported || offline.get().saving) return { ok: false, failed: 0 };
  offline.set({ saving: { done: 0, total: offline.get().counts?.toolsBytes ?? 0 } });
  try {
    const r = await ask('save-tools', (m) => offline.set({ saving: { done: Number(m.done) || 0, total: Number(m.total) || 0 } }));
    if (r.counts) offline.set({ counts: r.counts });
    return { ok: !r.failed, failed: r.failed ?? 0 };
  } finally {
    offline.set({ saving: null });
  }
}

/** Removes the AI tools' files from this device; the app itself stays. */
export async function forgetToolsOffline(): Promise<void> {
  if (!offline.get().supported) return;
  const r = await ask('forget-tools');
  if (r.counts) offline.set({ counts: r.counts });
}

/** Starts working offline: follows the connection, and registers the service worker where it can run. */
export function startOffline(): void {
  const net = () => offline.set({ online: navigator.onLine !== false });
  window.addEventListener('online', net);
  window.addEventListener('offline', net);
  // and a look every few seconds, for a browser that doesn't always say when the connection comes back
  setInterval(() => {
    if ((navigator.onLine !== false) !== offline.get().online) net();
  }, 4000);
  if (!canWorkOffline()) return;
  offline.set({ supported: true });
  const go = () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((r) => {
        reg = r;
        return navigator.serviceWorker.ready;
      })
      .then(() => refreshOffline())
      .catch((e) => {
        console.warn('Offline support could not start:', e);
        offline.set({ supported: false });
      });
  };
  navigator.serviceWorker.addEventListener('message', (e) => {
    if ((e.data as { type?: string })?.type === 'clipora-offline') void refreshOffline();
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => void refreshOffline());
  if (document.readyState === 'complete') go();
  else window.addEventListener('load', go, { once: true });
}

/**
 * The message for a tool whose files or model couldn't be fetched: offline, it says the tool's files aren't saved
 * on this device yet; online, the tool's own message.
 */
export const OFFLINE_TOOL_NOTE = "You're offline, and this tool's files aren't on this device yet. Use it once while online, and it works offline after that.";
const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

export const BUSY_NOTE = 'The site the AI models come from is limiting downloads right now. Try again in a few minutes.';

export function downloadNote(online: string, reason = ''): string {
  if (isOffline()) return OFFLINE_TOOL_NOTE;
  // Hugging Face answers 429 when too many files were asked for from one place in a short time.
  if (/\b429\b|Too Many Requests/i.test(reason)) return BUSY_NOTE;
  return online;
}

/** A tool's failure message: offline, when the failure was a download, the offline note; otherwise `prefix` and the reason. */
export function toolFailure(prefix: string, msg: string): string {
  if (isOffline() && /fetch|network|load|Failed to|404|CORS|could not be downloaded|import/i.test(msg)) return OFFLINE_TOOL_NOTE;
  if (/\b429\b|Too Many Requests/i.test(msg)) return BUSY_NOTE;
  return prefix + msg;
}
