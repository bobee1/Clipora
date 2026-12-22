/**
 * Text to speech, in its own thread: the Supertonic voice model (OpenRAIL-M licence), run with ONNX Runtime Web
 * (WebGPU when the browser has a GPU adapter, otherwise WebAssembly). Like the speech model for captions, the
 * files load from a models folder beside the app first, then from Hugging Face, and the browser keeps them.
 */
import { env, pipeline, type TextToAudioPipeline } from '@huggingface/transformers';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { isOrtThread, pointOrt } from './ortRuntime';
import { modelsHome, pointAtModels } from './modelsHome';
import * as ort from 'onnxruntime-web/webgpu';
import { loadS3, s3Speak, s3Voice, S3_LANGS } from './supertonic3';

export const TTS_MODEL = 'onnx-community/Supertonic-TTS-ONNX';
/** The second Supertonic voice model (same licence), which also speaks Spanish, French and Portuguese, for dubbing. */
export const TTS_MODEL_MULTI = 'onnx-community/Supertonic-TTS-2-ONNX';
/** Languages the second model speaks, besides English. */
export const MULTI_LANGS = ['es', 'fr', 'pt'];
const modelFor = (lang: string | undefined) => (lang && MULTI_LANGS.includes(lang) ? TTS_MODEL_MULTI : TTS_MODEL);
/** Languages only the third model speaks: everything but English and the second model's. */
const usesS3 = (lang: string | undefined) => !!lang && lang !== 'en' && !MULTI_LANGS.includes(lang) && S3_LANGS.includes(lang);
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
      /** The language to speak; English when absent. */
      lang?: string;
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

const tts = new Map<string, Promise<TextToAudioPipeline>>();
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

async function open(id: number, gpu: boolean, base: string, model: string): Promise<TextToAudioPipeline> {
  files.clear();
  await pointOrt((env.backends.onnx as { wasm?: object }).wasm, ortWasm, base);
  await pointAtModels(env, base, model);
  return pipeline('text-to-speech', model, {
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

function load(id: number, base: string, model: string): Promise<TextToAudioPipeline> {
  const have = tts.get(model);
  if (have) return have;
  setup(base);
  const p = (async () => {
    if (await gpuReady()) {
      try {
        return await open(id, true, base, model);
      } catch (e) {
        console.warn('Voice model on the GPU failed, using the CPU:', e);
      }
    }
    return open(id, false, base, model);
  })();
  tts.set(model, p);
  p.catch(() => tts.delete(model));
  return p;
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
async function voiceStyle(voice: string, base: string, model = TTS_MODEL): Promise<Float32Array> {
  const have = voices.get(model + '/' + voice);
  if (have) return have;
  if (!/^[FM][1-5]$/.test(voice)) throw new Error('Unknown voice');
  const path = `${model}/voices/${voice}.bin`;
  const urls = [new URL(path, modelsHome(base)).href, `${HUB}${model}/resolve/main/voices/${voice}.bin`];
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
      voices.set(model + '/' + voice, style);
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
    if (usesS3(m.lang)) {
      await pointOrt(ort.env.wasm as never, ortWasm, m.base);
      const s3 = await loadS3(m.base, await gpuReady(), (share) => post({ type: 'progress', id: m.id, stage: 'download', progress: share }));
      const style = await s3Voice(m.base, m.voice);
      if (gone()) return;
      const parts: Float32Array[] = [];
      let rate = 44100;
      for (let i = 0; i < m.pieces.length; i++) {
        if (gone()) return;
        post({ type: 'progress', id: m.id, stage: 'speak', progress: i / m.pieces.length });
        const out = await s3Speak(s3, style, m.pieces[i]!, m.lang!, Math.max(2, m.steps), m.speed);
        rate = out.rate;
        parts.push(out.audio);
        if (i < m.pieces.length - 1) parts.push(new Float32Array(Math.round(m.gap * rate)));
      }
      if (gone()) return;
      const audio = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) {
        audio.set(p, at);
        at += p.length;
      }
      post({ type: 'done', id: m.id, audio, rate }, [audio.buffer]);
      return;
    }
    const model = modelFor(m.lang);
    const run = await load(m.id, m.base, model);
    const style = await voiceStyle(m.voice, m.base, model);
    // The second model is told the language of each piece by a tag round it.
    const say = (t: string) => (model === TTS_MODEL_MULTI ? `<${m.lang}>${t}</${m.lang}>` : t);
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
      const out = (await run(say(m.pieces[i]!), {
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
