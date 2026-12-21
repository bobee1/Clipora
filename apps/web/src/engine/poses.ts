/**
 * Bodies for body retouch: found with MediaPipe's pose model (Apache-2.0, bundled with the app, runs on the device),
 * one person per frame, kept per media file in memory for drawing and export, and saved with the project's storage
 * beside the faces so they're found once.
 */
import scriptUrl from '@mediapipe/pose/pose.js?url';
import simdJs from '@mediapipe/pose/pose_solution_simd_wasm_bin.js?url';
import simdWasm from '@mediapipe/pose/pose_solution_simd_wasm_bin.wasm?url';
import simdData from '@mediapipe/pose/pose_solution_simd_wasm_bin.data?url';
import plainJs from '@mediapipe/pose/pose_solution_wasm_bin.js?url';
import plainWasm from '@mediapipe/pose/pose_solution_wasm_bin.wasm?url';
import graph from '@mediapipe/pose/pose_web.binarypb?url';
import packed from '@mediapipe/pose/pose_solution_packed_assets.data?url';
import packedLoader from '@mediapipe/pose/pose_solution_packed_assets_loader.js?url';
import model from '@mediapipe/pose/pose_landmark_full.tflite?url';
import { blendBodies, BODY_POINT_NAMES, BODY_POINTS, BODY_SIZE, FACE_FPS } from '@clipora/core';
import { bumpMedia } from '../state/editor';
import { deleteFaceRecord, getFaceRecord, putFaceRecord } from '../storage/db';

const FILES: Record<string, string> = {
  'pose_solution_simd_wasm_bin.js': simdJs,
  'pose_solution_simd_wasm_bin.wasm': simdWasm,
  'pose_solution_simd_wasm_bin.data': simdData,
  'pose_solution_wasm_bin.js': plainJs,
  'pose_solution_wasm_bin.wasm': plainWasm,
  'pose_web.binarypb': graph,
  'pose_solution_packed_assets.data': packed,
  'pose_solution_packed_assets_loader.js': packedLoader,
  'pose_landmark_full.tflite': model,
};

interface Results {
  poseLandmarks?: { x: number; y: number; visibility?: number }[];
}
interface PoseModel {
  setOptions(o: Record<string, unknown>): void;
  onResults(cb: (r: Results) => void): void;
  send(i: { image: CanvasImageSource }): Promise<void>;
  initialize(): Promise<void>;
  reset(): void;
}
type PoseClass = new (o: { locateFile: (f: string) => string }) => PoseModel;

/** Long side of the picture handed to the model. */
const INPUT_SIDE = 640;
/** Bodies are saved beside the faces, under this key. */
const key = (mediaId: string) => 'body:' + mediaId;

let ready: Promise<PoseModel> | null = null;
let pending: ((r: Results) => void) | null = null;
let failed = false;

/** Whether the body finder has failed to start here (for example where its files can't be loaded). */
export function bodyFinderFailed(): boolean {
  return failed;
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load the body finder'));
    document.head.appendChild(s);
  });
}

function finder(): Promise<PoseModel> {
  ready ??= (async () => {
    const w = window as unknown as { Pose?: PoseClass };
    if (!w.Pose) await loadScript(scriptUrl);
    const Cls = w.Pose;
    if (!Cls) throw new Error('The body finder did not start');
    const m = new Cls({ locateFile: (f) => FILES[f] ?? f });
    m.setOptions({ modelComplexity: 1, smoothLandmarks: false, enableSegmentation: false, selfieMode: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
    m.onResults((r) => {
      const p = pending;
      pending = null;
      p?.(r);
    });
    await m.initialize();
    return m;
  })();
  ready.then(
    () => (failed = false),
    () => {
      failed = true;
      ready = null;
    },
  );
  return ready;
}

let input: HTMLCanvasElement | null = null;
let queue: Promise<unknown> = Promise.resolve();
const IDS = BODY_POINT_NAMES.map((n) => BODY_POINTS[n]);

/**
 * Finds the body in one picture: BODY_SIZE numbers (x, y as shares of the picture and how surely each point is
 * seen), or null when there is no one. Calls run one at a time; `fresh` starts tracking over.
 */
export function findBody(src: CanvasImageSource, w: number, h: number, fresh = false): Promise<Float32Array | null> {
  const run = async (): Promise<Float32Array | null> => {
    const m = await finder();
    if (fresh) m.reset();
    const s = Math.min(1, INPUT_SIDE / Math.max(w, h));
    input ??= document.createElement('canvas');
    input.width = Math.max(1, Math.round(w * s));
    input.height = Math.max(1, Math.round(h * s));
    input.getContext('2d')!.drawImage(src, 0, 0, input.width, input.height);
    const got = new Promise<Results>((r) => (pending = r));
    await m.send({ image: input });
    const lm = (await got).poseLandmarks;
    if (!lm?.length) return null;
    const b = new Float32Array(BODY_SIZE);
    IDS.forEach((id, k) => {
      const p = lm[id];
      b[k * 3] = p?.x ?? 0;
      b[k * 3 + 1] = p?.y ?? 0;
      // A point outside the picture is not seen, however sure the model is of where it would be.
      const inside = !!p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
      b[k * 3 + 2] = inside ? (p.visibility ?? 1) : 0;
    });
    return b;
  };
  const p = queue.then(run, run);
  queue = p.catch(() => undefined);
  return p;
}

interface Bodies {
  video: boolean;
  frames: Map<number, Float32Array | null>;
}

const store = new Map<string, Bodies>();
const loading = new Map<string, Promise<void>>();
/** How far apart two found video frames can be and still be blended, in frames. */
const REACH = FACE_FPS;

export function isBodyLoading(mediaId: string): boolean {
  return loading.has(mediaId);
}

/** The body at a source time: blended between the found frames around it; null where none is known. */
export function bodyAt(mediaId: string | undefined, sourceTime: number, video: boolean): Float32Array | null {
  const m = mediaId ? store.get(mediaId) : undefined;
  if (!m || !m.frames.size) return null;
  if (!m.video || !video) return m.frames.values().next().value ?? null;
  const x = Math.max(0, sourceTime * FACE_FPS);
  const lo = Math.floor(x);
  let a = -1;
  let b = -1;
  for (let d = 0; d <= REACH && (a < 0 || b < 0); d++) {
    if (a < 0 && m.frames.get(lo - d)) a = lo - d;
    if (b < 0 && m.frames.get(lo + 1 + d)) b = lo + 1 + d;
  }
  if (a < 0 && b < 0) return null;
  if (a < 0) return m.frames.get(b)!;
  if (b < 0) return m.frames.get(a)!;
  return blendBodies(m.frames.get(a)!, m.frames.get(b)!, (x - a) / (b - a));
}

/** Frame indexes from..to (inclusive) not looked at yet. */
export function missingBodyFrames(mediaId: string, from: number, to: number, video: boolean): number[] {
  const m = store.get(mediaId);
  if (!video) return m?.frames.size ? [] : [0];
  const out: number[] = [];
  for (let i = from; i <= to; i++) if (!m?.frames.has(i)) out.push(i);
  return out;
}

/** Keeps what was found in one frame (nothing too, so the frame isn't looked at again). */
export function putBodyFrame(mediaId: string, index: number, body: Float32Array | null, video: boolean): void {
  let m = store.get(mediaId);
  if (!m) {
    m = { video, frames: new Map() };
    store.set(mediaId, m);
  }
  m.frames.set(index, body);
}

export function dropBodies(mediaId: string): void {
  store.delete(mediaId);
}

export async function saveBodies(mediaId: string): Promise<void> {
  const m = store.get(mediaId);
  if (!m) return;
  const frames = [...m.frames.entries()].sort((a, b) => a[0] - b[0]).map(([i, b]) => [i, b ? [Array.from(b)] : []] as [number, number[][]]);
  try {
    await putFaceRecord({ id: key(mediaId), video: m.video, frames });
  } catch (e) {
    console.warn('Could not save the bodies', e);
  }
}

/** Reads a media file's saved bodies, if it has some, then redraws. */
export function loadBodies(mediaId: string): Promise<void> {
  if (store.has(mediaId)) return Promise.resolve();
  let p = loading.get(mediaId);
  if (p) return p;
  p = (async () => {
    try {
      const rec = await getFaceRecord(key(mediaId));
      if (!rec || store.has(mediaId)) return;
      store.set(mediaId, { video: rec.video, frames: new Map(rec.frames.map(([i, bs]) => [i, bs[0]?.length === BODY_SIZE ? Float32Array.from(bs[0]) : null])) });
      bumpMedia();
    } catch (e) {
      console.warn('Could not read the bodies', e);
    } finally {
      loading.delete(mediaId);
    }
  })();
  loading.set(mediaId, p);
  return p;
}

export async function forgetBodies(mediaId: string): Promise<void> {
  dropBodies(mediaId);
  await deleteFaceRecord(key(mediaId)).catch(() => undefined);
}

/** How many frames have been looked at, and in how many a body was found. */
export function bodyStats(mediaId: string | undefined): { frames: number; withBody: number } {
  const m = mediaId ? store.get(mediaId) : undefined;
  if (!m) return { frames: 0, withBody: 0 };
  let withBody = 0;
  for (const b of m.frames.values()) if (b) withBody++;
  return { frames: m.frames.size, withBody };
}
