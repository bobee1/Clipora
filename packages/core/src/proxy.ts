import type { MediaAsset } from './types';

/**
 * Proxy media: a small copy of a heavy video, used to play and scrub in the editor while the full file is kept for
 * export. A video is heavy when it is bigger than 1280 x 720 or its data rate is above about 16 Mbit/s.
 */

/** Long side of a proxy, in pixels: 960 x 540 for a 16:9 video. */
export const PROXY_SIDE = 960;
/** The proxy never runs faster than this many frames a second. */
export const PROXY_FPS_MAX = 30;
/** Above this many pixels on the long side a video gets a proxy. */
export const HEAVY_SIDE = 1280;
/** Above this data rate (bits a second) a video gets a proxy, whatever its size. */
export const HEAVY_RATE = 16_000_000;
/** A keyframe every this many proxy frames, so scrubbing lands quickly. */
export const PROXY_KEY_EVERY = 10;

/** True for a video file that plays more smoothly from a proxy. Made files (reversed copies, frozen frames) never do. */
export function needsProxy(a: Pick<MediaAsset, 'kind' | 'width' | 'height' | 'size' | 'duration' | 'derived'>): boolean {
  if (a.kind !== 'video' || a.derived) return false;
  if (Math.max(a.width, a.height) > HEAVY_SIDE) return true;
  return a.duration > 0 && (a.size * 8) / a.duration > HEAVY_RATE;
}

/** A proxy's size for a w x h video: the same shape, long side at most PROXY_SIDE, even numbers for the encoder. */
export function proxySize(w: number, h: number): [number, number] {
  const k = Math.min(1, PROXY_SIDE / Math.max(1, w, h));
  return [Math.max(2, Math.round((w * k) / 2) * 2), Math.max(2, Math.round((h * k) / 2) * 2)];
}

/** Frame rate of a proxy for a video playing at `fps` (unknown or odd rates make 30). */
export function proxyFps(fps: number | undefined): number {
  if (!fps || !isFinite(fps) || fps <= 0) return PROXY_FPS_MAX;
  return Math.min(PROXY_FPS_MAX, Math.round(fps));
}

/** Number of frames in a proxy of a `duration`-second video at `fps`, and the source time of frame i (its middle). */
export function proxyFrames(duration: number, fps: number): number {
  return Math.max(1, Math.round(duration * fps));
}

export function proxyFrameTime(i: number, fps: number, duration: number): number {
  return Math.max(0, Math.min(duration - 0.001, (i + 0.5) / fps));
}

/** How the proxies of a project stand: heavy videos, how many have a proxy, and the ones still to make. */
export function proxyStatus(assets: Pick<MediaAsset, 'id' | 'kind' | 'width' | 'height' | 'size' | 'duration' | 'derived'>[], ready: (id: string) => boolean): { heavy: number; ready: number; todo: string[] } {
  const heavy = assets.filter(needsProxy);
  const todo = heavy.filter((a) => !ready(a.id)).map((a) => a.id);
  return { heavy: heavy.length, ready: heavy.length - todo.length, todo };
}
