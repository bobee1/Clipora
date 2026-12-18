import { needsProxy, proxyFps, proxyFrames, proxyFrameTime, proxySize, proxyStatus, PROXY_KEY_EVERY } from '@clipora/core';
import { createStore, useStore } from '../state/createStore';
import { bumpMedia, editor, toast } from '../state/editor';
import { canExport, Cancelled, encodeMp4 } from '../export/encode';
import { FrameGrab } from './frames';
import * as db from '../storage/db';
import { closeVideo, openVideo } from './derive';
import { allMedia, getMedia, type RuntimeMedia } from './library';

/**
 * Proxy media: with proxies on, every heavy video in the open project (bigger than 1280 x 720, or a very high data
 * rate) gets a small copy, made one at a time in the background and kept in this browser. Preview plays and scrubs
 * the copy; export, and the tools that read pictures (cut-outs, tracking, stabilize), always use the full file.
 */

const PREF = 'clipora.proxies';
/** Data rate of a proxy: plenty for 960 x 540 at 30 frames a second. */
const PROXY_BITRATE = 2_500_000;

export interface ProxyState {
  /** Proxies on: make them, and play from them. Kept for this browser, like an app setting. */
  on: boolean;
  /** The media file whose proxy is being made, and how far along it is. */
  making: string | null;
  progress: number;
  /** This browser can't make video files, so no proxies. */
  unsupported: boolean;
}

function readPref(): boolean {
  try {
    return localStorage.getItem(PREF) === '1';
  } catch {
    return false;
  }
}

export const proxies = createStore<ProxyState>({ on: readPref(), making: null, progress: 0, unsupported: false });
export const useProxies = <T>(sel: (s: ProxyState) => T) => useStore(proxies, sel);

/** What the preview plays for a media file: its proxy when proxies are on and one is ready, else the file itself. */
export function previewUrl(m: RuntimeMedia): string {
  return proxies.get().on && m.proxy ? m.proxy.url : m.url;
}

/** Files whose saved proxy has been looked up (or found missing), per loaded copy of the file. */
const looked = new WeakSet<RuntimeMedia>();
const looking = new WeakSet<RuntimeMedia>();
/** Files whose proxy could not be made; not tried again until proxies are switched off and on. */
const failed = new Set<string>();
let stopNow = false;

/** Heavy videos in the open project, with how many have a proxy and which are still to make. */
export function proxyReport(): { heavy: number; ready: number; todo: string[] } {
  const list = allMedia().map((m) => m.asset);
  return proxyStatus(list, (id) => !!getMedia(id)?.proxy);
}

function lookUp(m: RuntimeMedia): void {
  if (looked.has(m) || looking.has(m)) return;
  looking.add(m);
  db.getProxyRecord(m.asset.id)
    .then((rec) => {
      if (rec && getMedia(m.asset.id) === m && !m.proxy) {
        m.proxy = { url: URL.createObjectURL(rec.blob), w: rec.w, h: rec.h };
        bumpMedia();
      }
    })
    .catch(() => undefined)
    .finally(() => {
      looked.add(m);
      looking.delete(m);
      void next();
    });
}

/** Looks up saved proxies for newly loaded heavy videos, then makes any that are missing. */
function sync(): void {
  for (const m of allMedia()) if (needsProxy(m.asset)) lookUp(m);
  void next();
}

async function next(): Promise<void> {
  const s = proxies.get();
  if (!s.on || s.making || s.unsupported) return;
  const m = allMedia().find((x) => needsProxy(x.asset) && !x.proxy && looked.has(x) && !failed.has(x.asset.id));
  if (!m) return;
  if (!canExport()) {
    proxies.set({ unsupported: true });
    return;
  }
  await make(m);
  void next();
}

async function make(m: RuntimeMedia): Promise<void> {
  const id = m.asset.id;
  stopNow = false;
  proxies.set({ making: id, progress: 0 });
  try {
    const v = await openVideo(m.url);
    const grab = await FrameGrab.open(m.blob, v);
    try {
      const [w, h] = proxySize(v.videoWidth, v.videoHeight);
      const fps = proxyFps(undefined);
      const dur = isFinite(v.duration) && v.duration > 0 ? v.duration : m.asset.duration;
      const r = await encodeMp4({
        width: w,
        height: h,
        fps,
        frameCount: proxyFrames(dur, fps),
        audio: null,
        bitrate: PROXY_BITRATE,
        keyEvery: PROXY_KEY_EVERY,
        onProgress: (f) => proxies.set({ progress: f }),
        isCancelled: () => stopNow || !proxies.get().on || getMedia(id) !== m,
        draw: async (ctx, i) => {
          ctx.drawImage((await grab.at(proxyFrameTime(i, fps, dur))).el, 0, 0, w, h);
        },
      });
      await db.putProxyRecord({ id, w, h, fps, blob: r.blob }).catch(() => undefined);
      if (getMedia(id) === m) {
        m.proxy = { url: URL.createObjectURL(r.blob), w, h };
        bumpMedia();
      }
    } finally {
      grab.close();
      closeVideo(v);
    }
  } catch (e) {
    if (!(e instanceof Cancelled)) {
      failed.add(id);
      toast(`Could not make a proxy for ${m.asset.name}: ${(e as Error).message}`, 5000);
    }
  } finally {
    proxies.set({ making: null, progress: 0 });
  }
}

/** Switches proxies on or off for this browser. On starts making any that are missing. */
export function setProxies(on: boolean): void {
  try {
    localStorage.setItem(PREF, on ? '1' : '0');
  } catch {
    /* private mode: on for this visit only */
  }
  if (on) failed.clear();
  else stopNow = true;
  proxies.set({ on });
  bumpMedia();
  sync();
}

/** Deletes the proxies of the open project's videos. With proxies on they are made again. */
export async function deleteProxies(): Promise<void> {
  stopNow = true;
  for (const m of allMedia()) {
    if (!m.proxy) continue;
    URL.revokeObjectURL(m.proxy.url);
    m.proxy = undefined;
    await db.deleteProxyRecord(m.asset.id).catch(() => undefined);
  }
  bumpMedia();
  // Let a proxy being made see the stop before the next one starts.
  setTimeout(() => {
    stopNow = false;
    sync();
  }, 50);
}

let lastVersion = -1;
/** Starts watching the media library. Called once at start-up. */
export function startProxies(): void {
  editor.subscribe(() => {
    const v = editor.get().mediaVersion;
    if (v === lastVersion) return;
    lastVersion = v;
    sync();
  });
}
