import { workerBase } from '../state/modelSource';
/**
 * AI remove on a picture: the marks drawn as a mask at the picture's size, grown a little so edges and soft shadows
 * go too, the part round them sent to the fill model (eraseWorker.ts), and the filled pixels blended back in with a
 * soft edge. Used for photos (a cleaned copy of the file) and for each frame of a video's processed copy.
 */
import { eraseMask, growMask, maskBounds, type ClipErase } from '@clipora/core';
import { createStore, useStore } from '../state/createStore';
import type { EraseIn, EraseOut } from './eraseWorker';

interface EraseJob {
  phase: 'idle' | 'working';
  clipId: string | null;
  /** What's happening: the model downloading, or filling. */
  label: string;
  progress: number;
}
export const eraseJob = createStore<EraseJob>({ phase: 'idle', clipId: null, label: '', progress: 0 });
export const useEraseJob = <T,>(sel: (s: EraseJob) => T) => useStore(eraseJob, sel);

export interface FillRequest {
  w: number;
  h: number;
  rgba: Uint8ClampedArray;
  /** 255 where the picture is to be filled. */
  mask: Uint8Array;
}

let worker: Worker | null = null;
let runId = 0;
let cancelPending: (() => void) | null = null;

/** Fills the masked part of a picture with the model worker; resolves the whole picture, filled. */
function fillWithModel(req: FillRequest, onLabel?: (label: string, progress: number) => void): Promise<Uint8ClampedArray> {
  if (!worker) worker = new Worker(new URL('./eraseWorker.ts', import.meta.url), { type: 'module' });
  const wk = worker;
  const id = ++runId;
  return new Promise((resolve, reject) => {
    const done = () => {
      wk.removeEventListener('message', on);
      wk.removeEventListener('error', onErr);
      cancelPending = null;
    };
    const on = (ev: MessageEvent<EraseOut>) => {
      const m = ev.data;
      if (m.id !== id) return;
      if (m.type === 'progress') {
        onLabel?.(m.stage === 'download' ? 'Downloading the AI remove model (once)' : 'Filling', m.stage === 'download' ? m.progress : 0);
        return;
      }
      done();
      if (m.type === 'done') resolve(m.rgba);
      else reject(new Error(m.message));
    };
    const onErr = (e: ErrorEvent) => {
      done();
      worker?.terminate();
      worker = null;
      reject(new Error(e.message || 'The AI remove model stopped'));
    };
    cancelPending = () => {
      done();
      wk.postMessage({ type: 'cancel', id } satisfies EraseIn);
      reject(new Error('Stopped'));
    };
    wk.addEventListener('message', on);
    wk.addEventListener('error', onErr);
    const msg: EraseIn = { type: 'run', id, base: workerBase(), w: req.w, h: req.h, rgba: req.rgba, mask: req.mask };
    wk.postMessage(msg, [req.rgba.buffer]);
  });
}

/**
 * For tests: a plain stand-in that fills the masked part with the average colour round it, so checks don't wait for
 * the model. `run` can be swapped back to the model.
 */
export function standInFill(req: FillRequest): Promise<Uint8ClampedArray> {
  const { w, h, rgba, mask } = req;
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (mask[i]) continue;
      // Only pixels next to the mask count, so the fill takes the colour right round it.
      const near = (x > 0 && mask[i - 1]) || (x < w - 1 && mask[i + 1]) || (y > 0 && mask[i - w]) || (y < h - 1 && mask[i + w]);
      if (!near) continue;
      r += rgba[4 * i]!;
      g += rgba[4 * i + 1]!;
      b += rgba[4 * i + 2]!;
      n++;
    }
  }
  const out = new Uint8ClampedArray(rgba);
  if (n)
    for (let i = 0; i < w * h; i++) {
      if (!mask[i]) continue;
      out[4 * i] = r / n;
      out[4 * i + 1] = g / n;
      out[4 * i + 2] = b / n;
      out[4 * i + 3] = 255;
    }
  return Promise.resolve(out);
}

/** The filler in use: the model, or a test's stand-in. */
export const eraseModel = {
  run: fillWithModel as (req: FillRequest, onLabel?: (label: string, progress: number) => void) => Promise<Uint8ClampedArray>,
  standIn(on: boolean) {
    this.run = on ? (req) => standInFill(req) : fillWithModel;
  },
  /** How many pictures have been filled, for tests. */
  count: 0,
};

export function cancelErase(): void {
  cancelPending?.();
}

/** A softened copy of a 0/255 mask (box blur of radius r), as 0 to 1. */
function feather(m: Uint8Array, w: number, h: number, r: number): Float32Array {
  const a = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += m[y * w + Math.min(w - 1, Math.max(0, x))]!;
    for (let x = 0; x < w; x++) {
      a[y * w + x] = s / (2 * r + 1);
      s += m[y * w + Math.min(w - 1, x + r + 1)]! - m[y * w + Math.max(0, x - r)]!;
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += a[Math.min(h - 1, Math.max(0, y)) * w + x]!;
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / (2 * r + 1) / 255;
      s += a[Math.min(h - 1, y + r + 1) * w + x]! - a[Math.max(0, y - r) * w + x]!;
    }
  }
  return out;
}

/** The marks drawn at a picture's size, grown so edges and soft shadows go too. Kept for the frames of one video. */
export function eraseMaskAt(e: ClipErase, w: number, h: number, more = 0): Uint8Array {
  const grow = Math.max(2, Math.round(Math.min(w, h) * (0.008 + more)));
  return growMask(eraseMask(e, w, h), w, h, grow);
}

/**
 * The picture (w x h) with the marked part removed, as a new canvas. Only the part round the marks goes to the
 * model, so a large photo costs about the same as a small one. `mask` can be given when many frames share it.
 */
/**
 * Kept between the frames of one video: the part round the marks as it was last sent to the model, and what came
 * back. A frame whose part hasn't changed (a still shot, a logo over a steady background) reuses the fill.
 */
export interface EraseReuse {
  part?: Uint8ClampedArray;
  filled?: Uint8ClampedArray;
  /** The mask of that part and where it was, so a moved mask never reuses a fill. */
  mask?: Uint8Array;
  at?: string;
  /** Frames that reused the fill before, for tests and the report. */
  reused: number;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Average difference per colour value between two pictures of the same size, from a sample of their pixels. */
function partChange(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  const n = a.length / 4;
  const step = Math.max(1, Math.floor(n / 6000));
  let s = 0;
  let k = 0;
  for (let i = 0; i < n; i += step) {
    s += Math.abs(a[4 * i]! - b[4 * i]!) + Math.abs(a[4 * i + 1]! - b[4 * i + 1]!) + Math.abs(a[4 * i + 2]! - b[4 * i + 2]!);
    k += 3;
  }
  return k ? s / k : 0;
}

export async function erasePicture(
  src: CanvasImageSource,
  w: number,
  h: number,
  e: ClipErase,
  mask?: Uint8Array,
  onLabel?: (label: string, progress: number) => void,
  reuse?: EraseReuse,
): Promise<OffscreenCanvas> {
  const out = new OffscreenCanvas(w, h);
  const g = out.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(src, 0, 0, w, h);
  const m = mask ?? eraseMaskAt(e, w, h);
  const b = maskBounds(m, w, h);
  if (!b) return out;
  // The part sent to the model: the marks with room round them for the model to see what fills the gap.
  const pad = Math.round(Math.max(b.w, b.h) * 0.75 + 48);
  const rx = Math.max(0, b.x - pad);
  const ry = Math.max(0, b.y - pad);
  const rw = Math.min(w, b.x + b.w + pad) - rx;
  const rh = Math.min(h, b.y + b.h + pad) - ry;
  const img = g.getImageData(rx, ry, rw, rh);
  const part = new Uint8Array(rw * rh);
  for (let y = 0; y < rh; y++) part.set(m.subarray((ry + y) * w + rx, (ry + y) * w + rx + rw), y * rw);
  let filled: Uint8ClampedArray;
  const where = `${rx},${ry},${rw},${rh}`;
  if (reuse?.part && reuse.filled && reuse.at === where && sameBytes(reuse.mask!, part) && partChange(reuse.part, img.data) < 1.5) {
    filled = reuse.filled;
    reuse.reused++;
  } else {
    filled = await eraseModel.run({ w: rw, h: rh, rgba: new Uint8ClampedArray(img.data), mask: part }, onLabel);
    eraseModel.count++;
    if (reuse) {
      reuse.part = new Uint8ClampedArray(img.data);
      reuse.filled = filled;
      reuse.mask = part;
      reuse.at = where;
    }
  }
  // Blend the filled part in with a soft edge just outside the marks; inside them the fill is used as it is.
  const soft = feather(part, rw, rh, Math.max(1, Math.round(Math.min(w, h) * 0.003)));
  const d = img.data;
  for (let i = 0; i < rw * rh; i++) {
    const a = part[i] ? 1 : soft[i]!;
    if (a <= 0) continue;
    d[4 * i] = d[4 * i]! + (filled[4 * i]! - d[4 * i]!) * a;
    d[4 * i + 1] = d[4 * i + 1]! + (filled[4 * i + 1]! - d[4 * i + 1]!) * a;
    d[4 * i + 2] = d[4 * i + 2]! + (filled[4 * i + 2]! - d[4 * i + 2]!) * a;
  }
  g.putImageData(img, rx, ry);
  return out;
}
