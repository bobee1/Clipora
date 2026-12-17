/**
 * Remove-background mattes, per media file: kept in memory for drawing and export, and saved with the project's
 * storage so they're worked out once.
 */
import { MATTE_FPS, matteCurve } from '@clipora/core';
import { bumpMedia } from '../state/editor';
import { deleteMatteRecord, getMatteRecord, putMatteRecord } from '../storage/db';
import type { MatteFrame } from './segment';

interface Matte {
  w: number;
  h: number;
  video: boolean;
  frames: Map<number, Uint8Array>;
}

const mattes = new Map<string, Matte>();
const loading = new Map<string, Promise<void>>();

/** How far away a video frame's matte can be used for another frame, in frames. */
const REACH = Math.round(MATTE_FPS / 3);

export function isMatteLoading(mediaId: string): boolean {
  return loading.has(mediaId);
}

export function hasMatte(mediaId: string): boolean {
  return !!mattes.get(mediaId)?.frames.size;
}

/** Object mattes asked for once already, so a missing one isn't looked up in storage on every frame. */
const asked = new Set<string>();

/**
 * The matte for a frame index, or the nearest one close enough. `mediaId` is a matte's name: the media's id for its
 * people, or that id with a fingerprint for an object (see matteKey).
 */
export function matteAt(mediaId: string | undefined, index: number): MatteFrame | null {
  const m = mediaId ? mattes.get(mediaId) : undefined;
  if (!m && mediaId?.includes('~') && !asked.has(mediaId)) {
    asked.add(mediaId);
    void loadMatte(mediaId);
  }
  if (!m || !m.frames.size) return null;
  if (!m.video) {
    const d = m.frames.values().next().value;
    return d ? { w: m.w, h: m.h, data: d } : null;
  }
  for (let d = 0; d <= REACH; d++) {
    const a = m.frames.get(index - d) ?? m.frames.get(index + d);
    if (a) return { w: m.w, h: m.h, data: a };
  }
  return null;
}

/** Frame indexes from..to (inclusive) that have no matte yet; with `step`, only every step-th frame is needed. */
export function missingFrames(mediaId: string, from: number, to: number, video: boolean, step = 1): number[] {
  const m = mattes.get(mediaId);
  if (!video) return m?.frames.size ? [] : [0];
  const out: number[] = [];
  for (let i = from; i <= to; i++) {
    if (m?.frames.has(i)) continue;
    // A sparse matte counts a frame as done when a worked-out frame is within half a step.
    if (step > 1 && m) {
      let near = false;
      for (let d = 1; d <= Math.floor(step / 2) && !near; d++) near = m.frames.has(i - d) || m.frames.has(i + d);
      if (near) continue;
    }
    out.push(i);
  }
  return out;
}

/** The worked-out frame of a matte, exactly at `index`, or null. */
export function matteFrame(key: string, index: number): MatteFrame | null {
  const m = mattes.get(key);
  const d = m?.frames.get(index);
  return m && d ? { w: m.w, h: m.h, data: d } : null;
}

export function putMatteFrame(mediaId: string, index: number, f: MatteFrame, video: boolean): void {
  let m = mattes.get(mediaId);
  if (!m || m.w !== f.w || m.h !== f.h) {
    m = { w: f.w, h: f.h, video, frames: new Map() };
    mattes.set(mediaId, m);
  }
  m.frames.set(index, f.data);
  processed.clear();
}

export function dropMatte(mediaId: string): void {
  mattes.delete(mediaId);
  processed.clear();
}

async function gzip(data: Uint8Array): Promise<Blob> {
  if (typeof CompressionStream === 'undefined') return new Blob([data]);
  const s = new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(s).blob();
}

async function gunzip(b: Blob, size: number): Promise<Uint8Array> {
  if (b.size === size || typeof DecompressionStream === 'undefined') return new Uint8Array(await b.arrayBuffer());
  const s = b.stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** Saves a media file's matte. */
export async function saveMatte(mediaId: string): Promise<void> {
  const m = mattes.get(mediaId);
  if (!m) return;
  const indices = [...m.frames.keys()].sort((a, b) => a - b);
  const n = m.w * m.h;
  const all = new Uint8Array(n * indices.length);
  indices.forEach((i, k) => all.set(m.frames.get(i)!, k * n));
  try {
    await putMatteRecord({ id: mediaId, w: m.w, h: m.h, video: m.video, indices, data: await gzip(all) });
  } catch (e) {
    console.warn('Could not save the background matte', e);
  }
}

/** Reads a media file's saved matte, if it has one, then redraws. */
export function loadMatte(mediaId: string): Promise<void> {
  if (mattes.has(mediaId)) return Promise.resolve();
  let p = loading.get(mediaId);
  if (p) return p;
  p = (async () => {
    try {
      const rec = await getMatteRecord(mediaId);
      if (!rec || mattes.has(mediaId)) return;
      const n = rec.w * rec.h;
      const all = await gunzip(rec.data, n * rec.indices.length);
      const frames = new Map<number, Uint8Array>();
      rec.indices.forEach((i, k) => frames.set(i, all.subarray(k * n, (k + 1) * n)));
      mattes.set(mediaId, { w: rec.w, h: rec.h, video: rec.video, frames });
      processed.clear();
      bumpMedia();
    } catch (e) {
      console.warn('Could not read the background matte', e);
    } finally {
      loading.delete(mediaId);
    }
  })();
  loading.set(mediaId, p);
  return p;
}

export async function forgetMatte(mediaId: string): Promise<void> {
  dropMatte(mediaId);
  try {
    await deleteMatteRecord(mediaId);
  } catch {
    /* gone already */
  }
}

/**
 * A matte as a small picture, white where kept, with the edge setting applied. A few are kept so playback and
 * export don't redo the same frame.
 */
const processed = new Map<string, OffscreenCanvas | HTMLCanvasElement>();
const curves = new Map<number, Uint8Array>();

export function mattePicture(f: MatteFrame, edge: number): OffscreenCanvas | HTMLCanvasElement {
  const e = Math.round(edge * 100) / 100;
  const key = `${e}`;
  const cached = processed.get(key);
  if (cached && (cached as { __src?: Uint8Array }).__src === f.data) return cached;
  let curve = curves.get(e);
  if (!curve) {
    curve = matteCurve(e);
    curves.set(e, curve);
  }
  const c: OffscreenCanvas | HTMLCanvasElement =
    cached ?? (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(f.w, f.h) : document.createElement('canvas'));
  if (c.width !== f.w) c.width = f.w;
  if (c.height !== f.h) c.height = f.h;
  const ctx = c.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
  const img = ctx.createImageData(f.w, f.h);
  const px = img.data;
  for (let i = 0; i < f.data.length; i++) {
    const o = i * 4;
    px[o] = 255;
    px[o + 1] = 255;
    px[o + 2] = 255;
    px[o + 3] = curve[f.data[i]!]!;
  }
  ctx.putImageData(img, 0, 0);
  (c as { __src?: Uint8Array }).__src = f.data;
  processed.set(key, c);
  if (processed.size > 8) processed.delete(processed.keys().next().value!);
  return c;
}
