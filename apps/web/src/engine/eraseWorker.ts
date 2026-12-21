/**
 * AI remove, in its own thread: MI-GAN (Picsart AI Research, MIT licence), a small model that fills a marked part of
 * a picture from what is around it. Its pipeline file takes the picture and the mask at any size, works on the part
 * round the mask and returns the whole picture with the part filled. It runs with ONNX Runtime Web on the CPU. The
 * model file loads from Clipora's own address first (a models folder beside the app), then from Hugging Face, and
 * is kept in the browser's cache for next time.
 */
import * as ort from 'onnxruntime-web/webgpu';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { isOrtThread, pointOrt } from './ortRuntime';
import { modelsHome } from './modelsHome';

export const ERASE_REPO = 'andraniksargsyan/migan';
export const ERASE_FILE = 'migan_pipeline_v2.onnx';

export type EraseIn =
  | {
      type: 'run';
      id: number;
      base: string;
      w: number;
      h: number;
      /** RGBA pixels, w by h. */
      rgba: Uint8ClampedArray;
      /** One byte per pixel: 255 where the picture is to be filled. */
      mask: Uint8Array;
    }
  | { type: 'cancel'; id: number };

export type EraseOut =
  | { type: 'progress'; id: number; stage: 'download' | 'fill'; progress: number }
  | { type: 'done'; id: number; rgba: Uint8ClampedArray }
  | { type: 'error'; id: number; message: string };

const post = (m: EraseOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

async function fetchModel(base: string, onBytes: (loaded: number, total: number) => void): Promise<Uint8Array> {
  const remote = `https://huggingface.co/${ERASE_REPO}/resolve/main/${ERASE_FILE}`;
  const cache = await caches.open('clipora-models').catch(() => null);
  const hit = await cache?.match(remote);
  if (hit) {
    const b = new Uint8Array(await hit.arrayBuffer());
    if (b.length > 1_000_000) {
      onBytes(b.length, b.length);
      return b;
    }
    await cache?.delete(remote);
  }
  let res: Response | null = null;
  try {
    const local = await fetch(new URL(`${ERASE_REPO}/${ERASE_FILE}`, modelsHome(base)));
    if (local.ok && !/text\/html/.test(local.headers.get('content-type') ?? '')) res = local;
  } catch {
    /* not served here */
  }
  res ??= await fetch(remote);
  if (!res.ok || !res.body) throw new Error(`Failed to load the AI remove model (${res.status})`);
  if (/text\/html/.test(res.headers.get('content-type') ?? '')) throw new Error('The AI remove model could not be found');
  const total = Number(res.headers.get('content-length')) || 28_079_181;
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    loaded += value.length;
    onBytes(loaded, total);
  }
  const out = new Uint8Array(loaded);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  if (out.length < 1_000_000) throw new Error('The AI remove model file is damaged');
  await cache?.put(remote, new Response(out, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => {});
  return out;
}

let session: Promise<ort.InferenceSession> | null = null;
let current = -1;

function load(id: number, base: string): Promise<ort.InferenceSession> {
  if (session) return session;
  session = (async () => {
    const bytes = await fetchModel(base, (l, t) => post({ type: 'progress', id, stage: 'download', progress: Math.min(1, l / Math.max(1, t)) }));
    await pointOrt(ort.env.wasm, ortWasm, base);
    return ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
  })();
  session.catch(() => (session = null));
  return session;
}

if (!isOrtThread()) self.onmessage = async (ev: MessageEvent<EraseIn>) => {
  const m = ev.data;
  if (m.type === 'cancel') {
    if (current === m.id) current = -1;
    return;
  }
  current = m.id;
  try {
    const s = await load(m.id, m.base);
    if (current !== m.id) return;
    post({ type: 'progress', id: m.id, stage: 'fill', progress: 0 });
    const { w, h } = m;
    const n = w * h;
    const img = new Uint8Array(3 * n);
    const mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      img[i] = m.rgba[4 * i]!;
      img[n + i] = m.rgba[4 * i + 1]!;
      img[2 * n + i] = m.rgba[4 * i + 2]!;
      // The model reads 0 as the part to fill and 255 as the part to keep.
      mask[i] = m.mask[i] ? 0 : 255;
    }
    const out = await s.run({
      [s.inputNames[0]!]: new ort.Tensor('uint8', img, [1, 3, h, w]),
      [s.inputNames[1]!]: new ort.Tensor('uint8', mask, [1, 1, h, w]),
    });
    if (current !== m.id) return;
    const r = out[s.outputNames[0]!]!;
    const d = r.data as Uint8Array;
    if (r.dims[2] !== h || r.dims[3] !== w) throw new Error('The AI remove model gave a picture of another size');
    const rgba = new Uint8ClampedArray(4 * n);
    for (let i = 0; i < n; i++) {
      rgba[4 * i] = d[i]!;
      rgba[4 * i + 1] = d[n + i]!;
      rgba[4 * i + 2] = d[2 * n + i]!;
      rgba[4 * i + 3] = 255;
    }
    post({ type: 'done', id: m.id, rgba }, [rgba.buffer]);
  } catch (e) {
    post({ type: 'error', id: m.id, message: (e as Error).message || String(e) });
  }
};
