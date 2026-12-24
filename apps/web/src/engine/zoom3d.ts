import { workerBase } from '../state/modelSource';
/**
 * 3D zoom for photos: each photo's depth (how near each part is), found once on the device by a small depth model and
 * kept with the media, and the warp that draws the photo as if a camera moved through it. The warp runs on WebGL2:
 * for each pixel it finds the point of the photo that lands there, a few steps of guessing the depth there and
 * moving the guess (see zoom3d.ts in the core package). Until a photo's depth is ready, and without WebGL2, the
 * photo moves as a flat picture, so the preview never waits. Export waits for the depth first (zoom3dReady).
 */
import { depthSize, zoom3dCamera, zoom3dOf, type Clip, type Project } from '@clipora/core';
import { bumpMedia } from '../state/editor';
import { createStore, useStore } from '../state/createStore';
import { getMedia } from '../media/library';
import { deleteDepthRecord, getDepthRecord, putDepthRecord } from '../storage/db';
import type { DepthIn, DepthOut } from './depthWorker';

export interface DepthMap {
  w: number;
  h: number;
  data: Uint8Array;
  /** Changes whenever the map does, so the GPU copy is renewed. */
  version: number;
}

interface DepthJob {
  phase: 'idle' | 'working';
  mediaId: string | null;
  /** What's happening: the depth model downloading, or reading the photo. */
  label: string;
  progress: number;
}
export const depthJob = createStore<DepthJob>({ phase: 'idle', mediaId: null, label: '', progress: 0 });
export const useDepthJob = <T,>(sel: (s: DepthJob) => T) => useStore(depthJob, sel);

const maps = new Map<string, DepthMap>();
const loading = new Map<string, Promise<DepthMap | null>>();
/** Photos whose depth couldn't be found this session; tried again only when asked. */
const failed = new Map<string, string>();
let version = 0;

export function depthFor(mediaId: string | undefined): DepthMap | undefined {
  return mediaId ? maps.get(mediaId) : undefined;
}

export function depthError(mediaId: string | undefined): string | undefined {
  return mediaId ? failed.get(mediaId) : undefined;
}

export function dropDepth(mediaId: string): void {
  maps.delete(mediaId);
  failed.delete(mediaId);
  dropTexture(mediaId);
}

export async function forgetDepth(mediaId: string): Promise<void> {
  dropDepth(mediaId);
  try {
    await deleteDepthRecord(mediaId);
  } catch {
    /* nothing kept */
  }
}

/** Puts a depth map in place (the model's, one read from storage, or a test's) and redraws. */
export function putDepth(mediaId: string, w: number, h: number, data: Uint8Array, save = true): DepthMap {
  const m: DepthMap = { w, h, data, version: ++version };
  maps.set(mediaId, m);
  failed.delete(mediaId);
  dropTexture(mediaId);
  if (save) void putDepthRecord({ id: mediaId, w, h, data: new Blob([data as BlobPart]) }).catch((e) => console.warn('Could not save the depth', e));
  bumpMedia();
  return m;
}

async function fromStorage(mediaId: string): Promise<DepthMap | null> {
  try {
    const rec = await getDepthRecord(mediaId);
    if (!rec || rec.w <= 0 || rec.h <= 0) return null;
    const data = new Uint8Array(await rec.data.arrayBuffer());
    if (data.length !== rec.w * rec.h) return null;
    if (maps.has(mediaId)) return maps.get(mediaId)!;
    return putDepth(mediaId, rec.w, rec.h, data, false);
  } catch {
    return null;
  }
}

// ---- The depth model, in its own thread ----

let worker: Worker | null = null;
let runId = 0;
const queue: string[] = [];
let busy = false;

/**
 * The photo's depth: from memory, then from storage, else worked out by the model (which downloads once). Resolves
 * null when it can't be found; `retry` tries again a photo that failed before.
 */
export function ensureDepth(mediaId: string, retry = false): Promise<DepthMap | null> {
  const have = maps.get(mediaId);
  if (have) return Promise.resolve(have);
  if (failed.has(mediaId) && !retry) return Promise.resolve(null);
  let p = loading.get(mediaId);
  if (p) return p;
  failed.delete(mediaId);
  p = (async () => {
    try {
      const kept = await fromStorage(mediaId);
      if (kept) return kept;
      return await queued(mediaId);
    } catch (e) {
      const msg = (e as Error).message || String(e);
      failed.set(mediaId, msg);
      console.warn('Could not find the depth of the photo:', msg);
      bumpMedia();
      return null;
    } finally {
      loading.delete(mediaId);
    }
  })();
  loading.set(mediaId, p);
  return p;
}

export function isDepthLoading(mediaId: string | undefined): boolean {
  return !!mediaId && loading.has(mediaId);
}

function queued(mediaId: string): Promise<DepthMap> {
  return new Promise((resolve, reject) => {
    const go = async () => {
      busy = true;
      try {
        resolve(await runModel(mediaId));
      } catch (e) {
        reject(e);
      } finally {
        busy = false;
        depthJob.set({ phase: 'idle', mediaId: null, label: '', progress: 0 });
        const next = queue.shift();
        if (next) waiting.get(next)?.();
      }
    };
    if (!busy) void go();
    else {
      queue.push(mediaId);
      waiting.set(mediaId, () => {
        waiting.delete(mediaId);
        void go();
      });
    }
  });
}
const waiting = new Map<string, () => void>();

/** The photo's pixels, its longer side at most `max`. */
function pixelsOf(img: ImageBitmap, max = 768): { w: number; h: number; rgba: Uint8ClampedArray } {
  const s = Math.min(1, max / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * s));
  const h = Math.max(1, Math.round(img.height * s));
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  return { w, h, rgba: ctx.getImageData(0, 0, w, h).data };
}

async function runModel(mediaId: string): Promise<DepthMap> {
  const have = maps.get(mediaId);
  if (have) return have;
  const m = getMedia(mediaId);
  if (!m?.image) throw new Error('The photo is not loaded yet');
  const px = pixelsOf(m.image);
  depthJob.set({ phase: 'working', mediaId, label: 'Getting the depth model ready', progress: 0 });
  if (!worker) worker = new Worker(new URL('./depthWorker.ts', import.meta.url), { type: 'module' });
  const wk = worker;
  const id = ++runId;
  const out = await new Promise<{ w: number; h: number; depth: Uint8Array }>((resolve, reject) => {
    const onMsg = (ev: MessageEvent<DepthOut>) => {
      const r = ev.data;
      if (r.id !== id) return;
      if (r.type === 'progress') {
        depthJob.set({
          phase: 'working',
          mediaId,
          label: r.stage === 'download' ? 'Downloading the depth model (once)' : 'Finding what is near and far',
          progress: r.stage === 'download' ? r.progress : 0,
        });
        return;
      }
      wk.removeEventListener('message', onMsg);
      wk.removeEventListener('error', onErr);
      if (r.type === 'done') resolve(r);
      else reject(new Error(r.message));
    };
    const onErr = (e: ErrorEvent) => {
      wk.removeEventListener('message', onMsg);
      wk.removeEventListener('error', onErr);
      worker?.terminate();
      worker = null;
      reject(new Error(e.message || 'The depth model stopped'));
    };
    wk.addEventListener('message', onMsg);
    wk.addEventListener('error', onErr);
    const msg: DepthIn = { type: 'run', id, base: workerBase(), w: px.w, h: px.h, rgba: px.rgba };
    wk.postMessage(msg, [px.rgba.buffer]);
  });
  return putDepth(mediaId, out.w, out.h, out.depth);
}

/** Every photo in the project that has 3D zoom, with its depth found (or tried) before export. */
export async function zoom3dReady(p: Project, onLabel?: (label: string) => void): Promise<void> {
  const ids = new Set<string>();
  const walk = (clips: Clip[]) => {
    for (const c of clips) {
      if (zoom3dOf(c) && c.mediaId) ids.add(c.mediaId);
      if (c.compound?.clips) walk(c.compound.clips);
    }
  };
  walk(p.clips);
  for (const id of ids) {
    if (maps.has(id)) continue;
    onLabel?.('Finding the depth of photos');
    await ensureDepth(id);
  }
}

// ---- Drawing ----

type GLCanvas = OffscreenCanvas | HTMLCanvasElement;

const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const WARP = `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform sampler2D u_depth;
uniform float u_hasDepth;
uniform vec4 u_crop;
uniform float u_base;
uniform float u_zoom;
uniform vec2 u_shift;
in vec2 v_uv;
out vec4 outColor;
float depthAt(vec2 s) {
  if (u_hasDepth < 0.5) return 0.5;
  return texture(u_depth, u_crop.xy + clamp(s, 0.0, 1.0) * u_crop.zw).r;
}
void main() {
  vec2 p = v_uv;
  float d = 0.5;
  vec2 s = p;
  // Which point of the photo lands here: guess its depth, move the guess, and again. Halfway steps settle at edges.
  for (int i = 0; i < 10; i++) {
    float k = u_base + u_zoom * d;
    s = 0.5 + (p - 0.5 - u_shift * (d - 0.5)) / k;
    float nd = depthAt(s);
    d = i < 4 ? nd : mix(d, nd, 0.5);
  }
  float k = u_base + u_zoom * d;
  s = 0.5 + (p - 0.5 - u_shift * (d - 0.5)) / k;
  outColor = texture(u_src, clamp(s, 0.0, 1.0));
}`;

interface GLState {
  canvas: GLCanvas;
  gl: WebGL2RenderingContext;
  prog: WebGLProgram;
  loc: Record<string, WebGLUniformLocation | null>;
  src: WebGLTexture;
  flat: WebGLTexture;
  depths: Map<string, { tex: WebGLTexture; version: number }>;
}

let state: GLState | null | undefined;

function texture(gl: WebGL2RenderingContext): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

function init(): GLState | null {
  try {
    const canvas: GLCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(2, 2) : document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false }) as WebGL2RenderingContext | null;
    if (!gl) return null;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('3D zoom shader: ' + gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, WARP));
    gl.bindAttribLocation(prog, 0, 'a_pos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('3D zoom program: ' + gl.getProgramInfoLog(prog));
    const loc: Record<string, WebGLUniformLocation | null> = {};
    for (const n of ['u_src', 'u_depth', 'u_hasDepth', 'u_crop', 'u_base', 'u_zoom', 'u_shift']) loc[n] = gl.getUniformLocation(prog, n);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const src = texture(gl);
    const flat = texture(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([128]));
    return { canvas, gl, prog, loc, src, flat, depths: new Map() };
  } catch (e) {
    console.warn('3D zoom is drawn flat here:', e);
    return null;
  }
}

function dropTexture(mediaId: string): void {
  const t = state?.depths.get(mediaId);
  if (t && state) {
    state.gl.deleteTexture(t.tex);
    state.depths.delete(mediaId);
  }
}

function depthTexture(s: GLState, mediaId: string, m: DepthMap): WebGLTexture {
  const have = s.depths.get(mediaId);
  if (have && have.version === m.version) return have.tex;
  const { gl } = s;
  const tex = have?.tex ?? texture(gl);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, m.w, m.h, 0, gl.RED, gl.UNSIGNED_BYTE, m.data);
  s.depths.set(mediaId, { tex, version: m.version });
  return tex;
}

/** The largest side the moved photo is drawn at; bigger boxes are stretched from it. */
const MAX_SIDE = 2560;

let flatCanvas: OffscreenCanvas | null = null;

/**
 * The photo as the camera sees it at time t, at its drawn size (w x h project pixels on screen), or null when the
 * clip has no 3D zoom. `pic` is the finished picture of the part of the photo the clip shows (its crop).
 */
export function zoom3dPicture(clip: Clip, t: number, pic: CanvasImageSource, w: number, h: number): CanvasImageSource | null {
  const z = zoom3dOf(clip);
  if (!z) return null;
  const cam = zoom3dCamera(z, clip.duration > 0 ? (t - clip.start) / clip.duration : 0);
  const sc = Math.min(1, MAX_SIDE / Math.max(1, w, h));
  const ow = Math.max(2, Math.round(w * sc));
  const oh = Math.max(2, Math.round(h * sc));
  const map = depthFor(clip.mediaId);
  if (!map && clip.mediaId && !loading.has(clip.mediaId) && !failed.has(clip.mediaId)) void ensureDepth(clip.mediaId);
  if (state === undefined) state = init();
  if (state) {
    const s = state;
    const { gl } = s;
    try {
      if (s.canvas.width !== ow || s.canvas.height !== oh) {
        s.canvas.width = ow;
        s.canvas.height = oh;
      }
      gl.viewport(0, 0, ow, oh);
      gl.useProgram(s.prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, s.src);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pic as TexImageSource);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, map && clip.mediaId ? depthTexture(s, clip.mediaId, map) : s.flat);
      gl.uniform1i(s.loc.u_src!, 0);
      gl.uniform1i(s.loc.u_depth!, 1);
      gl.uniform1f(s.loc.u_hasDepth!, map ? 1 : 0);
      const cr = clip.crop ?? { x: 0, y: 0, w: 1, h: 1 };
      gl.uniform4f(s.loc.u_crop!, cr.x, cr.y, cr.w, cr.h);
      gl.uniform1f(s.loc.u_base!, cam.base);
      gl.uniform1f(s.loc.u_zoom!, cam.zoom);
      gl.uniform2f(s.loc.u_shift!, cam.shiftX, cam.shiftY);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return s.canvas;
    } catch (e) {
      console.warn('3D zoom drawing failed; drawing flat', e);
    }
  }
  // Without WebGL2: the photo grows and slides as a flat picture, at the middle depth.
  if (!flatCanvas) flatCanvas = new OffscreenCanvas(ow, oh);
  if (flatCanvas.width !== ow || flatCanvas.height !== oh) {
    flatCanvas.width = ow;
    flatCanvas.height = oh;
  }
  const ctx = flatCanvas.getContext('2d')!;
  ctx.clearRect(0, 0, ow, oh);
  const k = cam.base + cam.zoom * 0.5;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(pic, (ow - ow * k) / 2, (oh - oh * k) / 2, ow * k, oh * k);
  return flatCanvas;
}

/** For tests: whether the warp runs on the GPU here. */
export function zoom3dOnGpu(): boolean {
  if (state === undefined) state = init();
  return !!state;
}

/** The kept size for a photo of w x h, for tests that put a depth map in place. */
export { depthSize };
