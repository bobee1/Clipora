/**
 * Vocal isolation, in its own thread: the two halves of a Spleeter two-stem model (voice, and everything else),
 * run with ONNX Runtime Web on the CPU. The model files load from Clipora's own address first (a models folder
 * beside the app), then from Hugging Face, and are kept in the browser's cache for next time.
 */
import * as ort from 'onnxruntime-web/webgpu';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { isOrtThread, pointOrt } from './ortRuntime';
import { separateVoice, SEP_BINS, SEP_SPLIT } from '@clipora/core';
import { modelsHome } from './modelsHome';

export const VOCALS_REPO = 'csukuangfj/sherpa-onnx-spleeter-2stems-int8';
const FILES = ['vocals.int8.onnx', 'accompaniment.int8.onnx'] as const;

export type VocalsIn =
  | { type: 'run'; id: number; left: Float32Array; right: Float32Array; base: string }
  | { type: 'cancel'; id: number };

export type VocalsOut =
  | { type: 'progress'; id: number; stage: 'download' | 'separate'; progress: number }
  | { type: 'done'; id: number; left: Float32Array; right: Float32Array }
  | { type: 'error'; id: number; message: string };

const post = (m: VocalsOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

/** A model file: from the cache, then Clipora's own models folder, then Hugging Face. */
async function fetchModel(name: string, base: string, onBytes: (loaded: number, total: number) => void): Promise<Uint8Array> {
  const remote = `https://huggingface.co/${VOCALS_REPO}/resolve/main/${name}`;
  const cache = await caches.open('clipora-models').catch(() => null);
  const hit = await cache?.match(remote);
  if (hit) {
    const b = new Uint8Array(await hit.arrayBuffer());
    onBytes(b.length, b.length);
    return b;
  }
  let res: Response | null = null;
  try {
    const local = await fetch(new URL(`${VOCALS_REPO}/${name}`, modelsHome(base)));
    if (local.ok && !/text\/html/.test(local.headers.get('content-type') ?? '')) res = local;
  } catch {
    /* not served here */
  }
  res ??= await fetch(remote);
  if (!res.ok || !res.body) throw new Error(`Failed to load the separation model (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 26_300_000;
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
  await cache?.put(remote, new Response(out, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => {});
  return out;
}

let sessions: Promise<ort.InferenceSession[]> | null = null;

function load(id: number, base: string): Promise<ort.InferenceSession[]> {
  if (sessions) return sessions;
  const got = [0, 0];
  const want = [0, 0];
  sessions = Promise.all(
    FILES.map(async (f, i) => {
      const bytes = await fetchModel(f, base, (l, t) => {
        got[i] = l;
        want[i] = t;
        post({ type: 'progress', id, stage: 'download', progress: (got[0]! + got[1]!) / Math.max(1, want[0]! + want[1]! || 1) });
      });
      await pointOrt(ort.env.wasm, ortWasm, base);
      return ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
    }),
  );
  sessions.catch(() => (sessions = null));
  return sessions;
}

let current = -1;

if (!isOrtThread()) self.onmessage = async (ev: MessageEvent<VocalsIn>) => {
  const m = ev.data;
  if (m.type === 'cancel') {
    if (current === m.id) current = -1;
    return;
  }
  current = m.id;
  try {
    const [voiceNet, musicNet] = await load(m.id, m.base);
    if (current !== m.id) return;
    post({ type: 'progress', id: m.id, stage: 'separate', progress: 0 });
    const run = async (x: Float32Array) => {
      const t = new ort.Tensor('float32', x, [2, 1, SEP_SPLIT, SEP_BINS]);
      const v = await voiceNet!.run({ x: t });
      const a = await musicNet!.run({ x: t });
      return { voice: v['y']!.data as Float32Array, music: a['y']!.data as Float32Array };
    };
    const out = await separateVoice(
      [m.left, m.right],
      run,
      (x) => post({ type: 'progress', id: m.id, stage: 'separate', progress: x }),
      () => current !== m.id,
    );
    if (!out || current !== m.id) return;
    post({ type: 'done', id: m.id, left: out[0], right: out[1] }, [out[0].buffer, out[1].buffer]);
  } catch (e) {
    post({ type: 'error', id: m.id, message: (e as Error)?.message ?? String(e) });
  }
};
