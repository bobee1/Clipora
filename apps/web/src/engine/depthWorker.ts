/**
 * Depth for 3D zoom, in its own thread: Depth Anything V2 Small (Apache-2.0), 8-bit, run with ONNX Runtime Web on the
 * CPU through Transformers.js. It takes a photo and returns how near each part is, as one byte per pixel (255 nearest),
 * at the size Clipora keeps (see depthSize), spread over near edges and softened for drawing (prepareDepth).
 * The model files load from Clipora's own address first (a models folder beside the app), then from Hugging Face.
 */
import { env, pipeline, RawImage, type DepthEstimationPipeline } from '@huggingface/transformers';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { depthSize, prepareDepth } from '@clipora/core';
import { isOrtThread, pointOrt } from './ortRuntime';
import { pointAtModels } from './modelsHome';

export const DEPTH_MODEL = 'onnx-community/depth-anything-v2-small';

export type DepthIn =
  | { type: 'run'; id: number; base: string; w: number; h: number; rgba: Uint8ClampedArray }
  | { type: 'cancel'; id: number };

export type DepthOut =
  | { type: 'progress'; id: number; stage: 'download' | 'depth'; progress: number }
  | { type: 'done'; id: number; w: number; h: number; depth: Uint8Array }
  | { type: 'error'; id: number; message: string };

const post = (m: DepthOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

let estimator: Promise<DepthEstimationPipeline> | null = null;
let current = -1;

function load(id: number, base: string): Promise<DepthEstimationPipeline> {
  if (estimator) return estimator;
  env.useBrowserCache = true;
  const files = new Map<string, { loaded: number; total: number }>();
  estimator = (async () => {
    await pointOrt((env.backends.onnx as { wasm?: object }).wasm, ortWasm, base);
    await pointAtModels(env, base, DEPTH_MODEL);
    return (await pipeline('depth-estimation', DEPTH_MODEL, {
      device: 'wasm',
      dtype: 'q8',
      progress_callback: (e: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (e.status !== 'progress' || !e.file) return;
        files.set(e.file, { loaded: e.loaded ?? 0, total: e.total ?? 0 });
        let l = 0;
        let t = 0;
        for (const f of files.values()) {
          l += f.loaded;
          t += f.total;
        }
        if (t > 0) post({ type: 'progress', id, stage: 'download', progress: l / t });
      },
    })) as DepthEstimationPipeline;
  })();
  estimator.catch(() => (estimator = null));
  return estimator;
}

/** Nearest-neighbour shrink of a one-channel map to the kept size. */
function shrink(src: Uint8Array | Uint8ClampedArray, sw: number, sh: number, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(sh - 1, Math.floor(((y + 0.5) * sh) / h));
    for (let x = 0; x < w; x++) out[y * w + x] = src[sy * sw + Math.min(sw - 1, Math.floor(((x + 0.5) * sw) / w))]!;
  }
  return out;
}

if (!isOrtThread()) self.onmessage = async (ev: MessageEvent<DepthIn>) => {
  const m = ev.data;
  if (m.type === 'cancel') {
    if (current === m.id) current = -1;
    return;
  }
  current = m.id;
  try {
    const run = await load(m.id, m.base);
    if (current !== m.id) return;
    post({ type: 'progress', id: m.id, stage: 'depth', progress: 0 });
    const image = new RawImage(m.rgba, m.w, m.h, 4).rgb();
    const out = (await run(image)) as unknown as { depth: RawImage };
    if (current !== m.id) return;
    const d = out.depth;
    const one = d.channels === 1 ? (d.data as Uint8Array) : (d.grayscale().data as Uint8Array);
    // Stretch to the full range, so a photo of a far landscape still has its near and far ends.
    let lo = 255;
    let hi = 0;
    for (const v of one) (lo = Math.min(lo, v)), (hi = Math.max(hi, v));
    const size = depthSize(d.width, d.height);
    const small = shrink(one, d.width, d.height, size.w, size.h);
    if (hi > lo) for (let i = 0; i < small.length; i++) small[i] = Math.round(((small[i]! - lo) * 255) / (hi - lo));
    const depth = prepareDepth(small, size.w, size.h, Math.max(1, Math.round(size.w / 170)), Math.max(1, Math.round(size.w / 256)));
    post({ type: 'done', id: m.id, w: size.w, h: size.h, depth }, [depth.buffer]);
  } catch (e) {
    post({ type: 'error', id: m.id, message: (e as Error).message || String(e) });
  }
};
