/**
 * Text to speech, in its own thread: the Supertonic voice model (OpenRAIL-M licence), run with ONNX Runtime Web
 * (WebGPU when the browser has a GPU adapter, otherwise WebAssembly). Like the speech model for captions, the
 * files load from a models folder beside the app first, then from Hugging Face, and the browser keeps them.
 */
import { env, pipeline, type TextToAudioPipeline } from '@huggingface/transformers';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { isOrtThread, pointOrt } from './ortRuntime';
import { modelsHome, pointAtModels } from './modelsHome';

export const TTS_MODEL = 'onnx-community/Supertonic-TTS-ONNX';
const HUB = 'https://huggingface.co/';

export type TtsIn =
  | {
      type: 'run';
      id: number;
      pieces: string[];
      voice: string;
      speed: number;
      steps: number;
      gap: number;
      base: string;
    }
  | { type: 'cancel'; id: number };

export type TtsOut =
  | {
      type: 'progress';
      id: number;
      stage: 'download' | 'speak';
      progress: number;
    }
  | { type: 'done'; id: number; audio: Float32Array; rate: number }
  | { type: 'error'; id: number; message: string };

const post = (m: TtsOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

let tts: Promise<TextToAudioPipeline> | null = null;
const files = new Map<string, { loaded: number; total: number }>();
const voices = new Map<string, Float32Array>();

function setup(base: string) {
  env.useBrowserCache = true;
}

async function gpuReady(): Promise<boolean> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    return !!gpu && !!(await gpu.requestAdapter());
  } catch {
    return false;
  }
}

async function open(id: number, gpu: boolean, base: string): Promise<TextToAudioPipeline> {
  files.clear();
  await pointOrt((env.backends.onnx as { wasm?: object }).wasm, ortWasm, base);
  await pointAtModels(env, base, TTS_MODEL);
  return pipeline('text-to-speech', TTS_MODEL, {
    device: gpu ? 'webgpu' : 'wasm',
    dtype: 'fp32',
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
  }) as unknown as Promise<TextToAudioPipeline>;
}

function load(id: number, base: string): Promise<TextToAudioPipeline> {
  if (tts) return tts;
  setup(base);
  tts = (async () => {
    if (await gpuReady()) {
      try {
        return await open(id, true, base);
      } catch (e) {
        console.warn('Voice model on the GPU failed, using the CPU:', e);
      }
    }
    return open(id, false, base);
  })();
  tts.catch(() => (tts = null));
  return tts;
}

/** True for a voice style file: float numbers, none of them odd, and not a web page (which starts with "<"). */
export function isVoiceStyle(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 512 || buf.byteLength % 4) return false;
  const first = new Uint8Array(buf, 0, 16);
  if (first[0] === 0x3c || (first[0] === 0xef && first[3] === 0x3c)) return false;
  const v = new Float32Array(buf);
  for (let i = 0; i < v.length; i++) if (!Number.isFinite(v[i]!) || Math.abs(v[i]!) > 1e3) return false;
  return true;
}

/** A voice's style file: from the models folder beside the app, else from Hugging Face; kept by the browser. */
async function voiceStyle(voice: string, base: string): Promise<Float32Array> {
  const have = voices.get(voice);
  if (have) return have;
  if (!/^[FM][1-5]$/.test(voice)) throw new Error('Unknown voice');
  const path = `${TTS_MODEL}/voices/${voice}.bin`;
  const urls = [new URL(path, modelsHome(base)).href, `${HUB}${TTS_MODEL}/resolve/main/voices/${voice}.bin`];
  let cache: Cache | null = null;
  try {
    cache = await caches.open('clipora-voices');
  } catch {
    cache = null;
  }
  for (const url of urls) {
    try {
      const kept = (await cache?.match(url)) ?? null;
      const res = kept ?? (await fetch(url));
      // A host that answers every missing path with the app's own page (Cloudflare Pages does) sends HTML here:
      // that is no voice, and an older Clipora may have kept such a page in the cache.
      const html = /text\/html/i.test(res.headers.get('content-type') ?? '');
      const buf = res.ok && !html ? await res.arrayBuffer() : null;
      if (!buf || !isVoiceStyle(buf)) {
        if (kept) await cache?.delete(url).catch(() => false);
        continue;
      }
      if (!kept) await cache?.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => {});
      const style = new Float32Array(buf);
      voices.set(voice, style);
      return style;
    } catch {
      /* try the next place */
    }
  }
  throw new Error('The voice could not be downloaded');
}

let current = -1;

if (!isOrtThread()) self.onmessage = async (ev: MessageEvent<TtsIn>) => {
  const m = ev.data;
  if (m.type === 'cancel') {
    if (current === m.id) current = -1;
    return;
  }
  current = m.id;
  const gone = () => current !== m.id && (post({ type: 'error', id: m.id, message: 'cancelled' }), true);
  try {
    const run = await load(m.id, m.base);
    const style = await voiceStyle(m.voice, m.base);
    if (gone()) return;
    const parts: Float32Array[] = [];
    let rate = 44100;
    for (let i = 0; i < m.pieces.length; i++) {
      if (gone()) return;
      post({
        type: 'progress',
        id: m.id,
        stage: 'speak',
        progress: i / m.pieces.length,
      });
      const out = (await run(m.pieces[i]!, {
        speaker_embeddings: style,
        num_inference_steps: m.steps,
        speed: m.speed,
      } as never)) as unknown as { audio: Float32Array; sampling_rate: number };
      rate = out.sampling_rate;
      parts.push(out.audio);
      if (i < m.pieces.length - 1) parts.push(new Float32Array(Math.round(m.gap * rate)));
    }
    if (gone()) return;
    const len = parts.reduce((n, p) => n + p.length, 0);
    const audio = new Float32Array(len);
    let at = 0;
    for (const p of parts) {
      audio.set(p, at);
      at += p.length;
    }
    post({ type: 'done', id: m.id, audio, rate }, [audio.buffer]);
  } catch (e) {
    post({
      type: 'error',
      id: m.id,
      message: (e as Error)?.message ?? String(e),
    });
  }
};
