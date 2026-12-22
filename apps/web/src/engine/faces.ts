/**
 * Faces for retouch: found with MediaPipe's face mesh model (Apache-2.0, bundled with the app, runs on the device),
 * kept per media file in memory for drawing and export, and saved with the project's storage so they're found once.
 */
import scriptUrl from '@mediapipe/face_mesh/face_mesh.js?url';
import simdJs from '@mediapipe/face_mesh/face_mesh_solution_simd_wasm_bin.js?url';
import simdWasm from '@mediapipe/face_mesh/face_mesh_solution_simd_wasm_bin.wasm?url';
import plainJs from '@mediapipe/face_mesh/face_mesh_solution_wasm_bin.js?url';
import plainWasm from '@mediapipe/face_mesh/face_mesh_solution_wasm_bin.wasm?url';
import graph from '@mediapipe/face_mesh/face_mesh.binarypb?url';
import packed from '@mediapipe/face_mesh/face_mesh_solution_packed_assets.data?url';
import packedLoader from '@mediapipe/face_mesh/face_mesh_solution_packed_assets_loader.js?url';
import { blendFaces, FACE_FPS, FACE_POINT_NAMES, FACE_POINTS, FACE_SIZE, MAX_FACES, trackPeople } from '@clipora/core';
import { bumpMedia } from '../state/editor';
import { deleteFaceRecord, getFaceRecord, putFaceRecord } from '../storage/db';

const FILES: Record<string, string> = {
  'face_mesh_solution_simd_wasm_bin.js': simdJs,
  'face_mesh_solution_simd_wasm_bin.wasm': simdWasm,
  'face_mesh_solution_wasm_bin.js': plainJs,
  'face_mesh_solution_wasm_bin.wasm': plainWasm,
  'face_mesh.binarypb': graph,
  'face_mesh_solution_packed_assets.data': packed,
  'face_mesh_solution_packed_assets_loader.js': packedLoader,
};

interface Results {
  multiFaceLandmarks?: { x: number; y: number }[][];
}
interface Mesh {
  setOptions(o: Record<string, unknown>): void;
  onResults(cb: (r: Results) => void): void;
  send(i: { image: CanvasImageSource }): Promise<void>;
  initialize(): Promise<void>;
  reset(): void;
}
type MeshClass = new (o: { locateFile: (f: string) => string }) => Mesh;

/** Long side of the picture handed to the model. */
const INPUT_SIDE = 640;

let ready: Promise<Mesh> | null = null;
let pending: ((r: Results) => void) | null = null;
let failed = false;

/** Whether the face finder has failed to start here (for example where its files can't be loaded). */
export function faceFinderFailed(): boolean {
  return failed;
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load the face finder'));
    document.head.appendChild(s);
  });
}

function mesh(): Promise<Mesh> {
  ready ??= (async () => {
    const w = window as unknown as { FaceMesh?: MeshClass };
    if (!w.FaceMesh) await loadScript(scriptUrl);
    const Cls = w.FaceMesh;
    if (!Cls) throw new Error('The face finder did not start');
    const m = new Cls({ locateFile: (f) => FILES[f] ?? f });
    m.setOptions({ maxNumFaces: MAX_FACES, refineLandmarks: false, selfieMode: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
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
/** The part of the frame that last had faces, tried first next time so tracking carries on. */
let lastWindow = 0;

const IDS = FACE_POINT_NAMES.map((n) => FACE_POINTS[n]);

/** Parts of a w x h frame to look in: the whole frame, then squares across its long side (faces look bigger there). */
function windows(w: number, h: number): { x: number; y: number; w: number; h: number }[] {
  const out = [{ x: 0, y: 0, w, h }];
  const s = Math.min(w, h);
  if (Math.max(w, h) / s < 1.2) return out;
  const n = Math.max(2, Math.ceil(Math.max(w, h) / s) + 1);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    out.push(w > h ? { x: (w - s) * t, y: 0, w: s, h: s } : { x: 0, y: (h - s) * t, w: s, h: s });
  }
  // The middle square first: that's where people usually are.
  const mid = out.splice(1 + Math.floor((n - 1) / 2), 1)[0]!;
  out.splice(1, 0, mid);
  return out;
}

/** Faces from two looks at a picture that are the same face: their noses this close (shares of the picture). */
const SAME_FACE = 0.04;

/**
 * Finds the faces in one picture: each as FACE_SIZE numbers (points as shares of the picture). Calls run one at a
 * time. `fresh` starts tracking over, for a photo or a jump in a video. A wide or tall picture is also looked at in
 * square parts, since the model sees small faces in a whole wide frame poorly. Usually the first part with faces is
 * enough; with `everyone` every part is looked at and the faces put together, so a group is found whole.
 */
export function findFaces(src: CanvasImageSource, w: number, h: number, fresh = false, everyone = false): Promise<Float32Array[]> {
  const run = async (): Promise<Float32Array[]> => {
    const m = await mesh();
    const all = windows(w, h);
    if (fresh) lastWindow = 0;
    // For everyone, the squares alone cover the whole frame and see small faces better than the whole frame does.
    const order = everyone ? (all.length > 1 ? all.map((_, i) => i).slice(1) : [0]) : [lastWindow, ...all.map((_, i) => i).filter((i) => i !== lastWindow)];
    let first = true;
    const got: Float32Array[] = [];
    const nose = FACE_POINT_NAMES.indexOf('noseTip') * 2;
    for (const wi of order) {
      const win = all[wi]!;
      if (fresh || everyone || !first || wi !== lastWindow) m.reset();
      first = false;
      const s = Math.min(1, INPUT_SIDE / Math.max(win.w, win.h));
      input ??= document.createElement('canvas');
      input.width = Math.max(1, Math.round(win.w * s));
      input.height = Math.max(1, Math.round(win.h * s));
      input.getContext('2d')!.drawImage(src, win.x, win.y, win.w, win.h, 0, 0, input.width, input.height);
      const wait = new Promise<Results>((r) => (pending = r));
      await m.send({ image: input });
      const res = await wait;
      const found = (res.multiFaceLandmarks ?? []).slice(0, MAX_FACES);
      if (!found.length) continue;
      const faces = found.map((lm) => {
        const f = new Float32Array(FACE_SIZE);
        IDS.forEach((id, k) => {
          f[k * 2] = (win.x + (lm[id]?.x ?? 0) * win.w) / w;
          f[k * 2 + 1] = (win.y + (lm[id]?.y ?? 0) * win.h) / h;
        });
        return f;
      });
      if (!everyone) {
        lastWindow = wi;
        return faces;
      }
      for (const f of faces) {
        if (got.length >= MAX_FACES) break;
        if (got.some((g) => Math.hypot(g[nose]! - f[nose]!, g[nose + 1]! - f[nose + 1]!) < SAME_FACE)) continue;
        got.push(f);
      }
    }
    lastWindow = 0;
    return got;
  };
  const p = queue.then(run, run);
  queue = p.catch(() => undefined);
  return p;
}

interface Faces {
  video: boolean;
  frames: Map<number, Float32Array[]>;
  /** Frames looked at for everyone in them. */
  deep: Set<number>;
}

const store = new Map<string, Faces>();
const loading = new Map<string, Promise<void>>();

/** How far apart two found video frames can be and still be blended, in frames. */
const REACH = FACE_FPS;

export function isFacesLoading(mediaId: string): boolean {
  return loading.has(mediaId);
}

export function hasFaces(mediaId: string | undefined): boolean {
  return !!mediaId && !!store.get(mediaId)?.frames.size;
}

/** The faces at a source time: blended between the found frames around it. Empty where none are known. */
export function facesAt(mediaId: string | undefined, sourceTime: number, video: boolean): Float32Array[] {
  const m = mediaId ? store.get(mediaId) : undefined;
  if (!m || !m.frames.size) return [];
  if (!m.video || !video) return m.frames.values().next().value ?? [];
  const x = Math.max(0, sourceTime * FACE_FPS);
  const lo = Math.floor(x);
  let a = -1;
  let b = -1;
  for (let d = 0; d <= REACH && (a < 0 || b < 0); d++) {
    if (a < 0 && m.frames.has(lo - d)) a = lo - d;
    if (b < 0 && m.frames.has(lo + 1 + d)) b = lo + 1 + d;
  }
  if (a < 0 && b < 0) return [];
  if (a < 0) return m.frames.get(b)!;
  if (b < 0) return m.frames.get(a)!;
  return blendFaces(m.frames.get(a)!, m.frames.get(b)!, (x - a) / (b - a));
}

/** Person numbers of each found frame's faces, worked out again whenever the frames change. */
const tracks = new Map<string, Map<number, number[]>>();

function idsOf(mediaId: string): Map<number, number[]> {
  let t = tracks.get(mediaId);
  if (!t) {
    const m = store.get(mediaId);
    t = m ? trackPeople([...m.frames.entries()]) : new Map();
    tracks.set(mediaId, t);
  }
  return t;
}

/**
 * The faces at a source time, as facesAt gives them, with each one's person number (see trackPeople). Between two
 * found frames the faces are those of the nearer one, so they take that frame's numbers.
 */
export function peopleAt(mediaId: string | undefined, sourceTime: number, video: boolean): { faces: Float32Array[]; ids: number[] } {
  const faces = facesAt(mediaId, sourceTime, video);
  const m = mediaId ? store.get(mediaId) : undefined;
  if (!m || !faces.length) return { faces, ids: [] };
  if (!m.video || !video) return { faces, ids: idsOf(mediaId!).get(m.frames.keys().next().value!) ?? faces.map((_, i) => i + 1) };
  const x = Math.max(0, sourceTime * FACE_FPS);
  const lo = Math.floor(x);
  let a = -1;
  let b = -1;
  for (let d = 0; d <= REACH && (a < 0 || b < 0); d++) {
    if (a < 0 && m.frames.has(lo - d)) a = lo - d;
    if (b < 0 && m.frames.has(lo + 1 + d)) b = lo + 1 + d;
  }
  const near = a < 0 ? b : b < 0 ? a : x - a < b - x ? a : b;
  const ids = idsOf(mediaId!).get(near) ?? [];
  return { faces, ids: faces.map((_, i) => ids[i] ?? 0) };
}

/**
 * The people found in frames from..to (a photo: its one frame): each one's number, the frame they're seen largest
 * in, and their face there, for showing who is who.
 */
export function peopleIn(mediaId: string | undefined, from: number, to: number, video: boolean): { id: number; frame: number; face: Float32Array }[] {
  const m = mediaId ? store.get(mediaId) : undefined;
  if (!m) return [];
  const ids = idsOf(mediaId!);
  const best = new Map<number, { frame: number; face: Float32Array; size: number }>();
  const ci = FACE_POINT_NAMES.indexOf('cheekLeft') * 2;
  const cj = FACE_POINT_NAMES.indexOf('cheekRight') * 2;
  for (const [i, faces] of m.frames) {
    if (video && m.video && (i < from || i > to)) continue;
    faces.forEach((f, k) => {
      const id = ids.get(i)?.[k];
      if (!id) return;
      const size = Math.hypot(f[cj]! - f[ci]!, f[cj + 1]! - f[ci + 1]!);
      const had = best.get(id);
      if (!had || size > had.size) best.set(id, { frame: i, face: f, size });
    });
  }
  return [...best.entries()].sort((a, b) => a[0] - b[0]).map(([id, v]) => ({ id, frame: v.frame, face: v.face }));
}

/** Frame indexes from..to (inclusive) that haven't been looked at yet; with `deep`, not looked at for everyone. */
export function missingFaceFrames(mediaId: string, from: number, to: number, video: boolean, deep = false): number[] {
  const m = store.get(mediaId);
  const has = (i: number) => (deep ? !!m?.deep.has(i) : !!m?.frames.has(i));
  if (!video) return (deep ? has(0) : !!m?.frames.size) ? [] : [0];
  const out: number[] = [];
  for (let i = from; i <= to; i++) if (!has(i)) out.push(i);
  return out;
}

/** Keeps what was found in one frame (an empty list too, so the frame isn't looked at again). */
export function putFaceFrame(mediaId: string, index: number, faces: Float32Array[], video: boolean, deep = false): void {
  let m = store.get(mediaId);
  if (!m) {
    m = { video, frames: new Map(), deep: new Set() };
    store.set(mediaId, m);
  }
  m.frames.set(index, faces);
  if (deep) m.deep.add(index);
  tracks.delete(mediaId);
}

export function dropFaces(mediaId: string): void {
  store.delete(mediaId);
  tracks.delete(mediaId);
}

export async function saveFaces(mediaId: string): Promise<void> {
  const m = store.get(mediaId);
  if (!m) return;
  const frames = [...m.frames.entries()].sort((a, b) => a[0] - b[0]).map(([i, fs]) => [i, fs.map((f) => Array.from(f))] as [number, number[][]]);
  try {
    await putFaceRecord({ id: mediaId, video: m.video, frames, deep: [...m.deep] });
  } catch (e) {
    console.warn('Could not save the faces', e);
  }
}

/** Reads a media file's saved faces, if it has some, then redraws. */
export function loadFaces(mediaId: string): Promise<void> {
  if (store.has(mediaId)) return Promise.resolve();
  let p = loading.get(mediaId);
  if (p) return p;
  p = (async () => {
    try {
      const rec = await getFaceRecord(mediaId);
      if (!rec || store.has(mediaId)) return;
      // Faces found before makeup came (step 77) have fewer points: find them again rather than draw makeup from nothing.
      if (rec.frames.some(([, fs]) => fs.some((f) => f.length < FACE_SIZE))) {
        await deleteFaceRecord(mediaId).catch(() => undefined);
        bumpMedia();
        return;
      }
      store.set(mediaId, { video: rec.video, frames: new Map(rec.frames.map(([i, fs]) => [i, fs.map((f) => Float32Array.from(f))])), deep: new Set(rec.deep ?? []) });
      tracks.delete(mediaId);
      bumpMedia();
    } catch (e) {
      console.warn('Could not read the faces', e);
    } finally {
      loading.delete(mediaId);
    }
  })();
  loading.set(mediaId, p);
  return p;
}

export async function forgetFaces(mediaId: string): Promise<void> {
  dropFaces(mediaId);
  try {
    await deleteFaceRecord(mediaId);
  } catch {
    /* nothing kept */
  }
}

/** How many frames have been looked at, and in how many a face was found. */
export function faceStats(mediaId: string | undefined): { frames: number; withFaces: number } {
  const m = mediaId ? store.get(mediaId) : undefined;
  if (!m) return { frames: 0, withFaces: 0 };
  let withFaces = 0;
  for (const f of m.frames.values()) if (f.length) withFaces++;
  return { frames: m.frames.size, withFaces };
}
