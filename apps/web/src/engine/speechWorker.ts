/**
 * Speech to text for auto captions, in its own thread: Whisper, run with ONNX Runtime Web (WebGPU when the
 * browser has it, otherwise WebAssembly). The model files load from Clipora's own address first (a models folder
 * beside the app), then from Hugging Face, and the browser keeps them for next time.
 */
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import * as ort from 'onnxruntime-web/webgpu';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { isOrtThread, pointOrt } from './ortRuntime';
import { pointAtModels } from './modelsHome';

export const SPEECH_MODEL = 'onnx-community/whisper-base_timestamped';

export type SpeechIn =
  | {
      type: 'run';
      id: number;
      audio: Float32Array;
      language: string | null;
      base: string;
      /** 'translate' hears any language and writes English (for dubbing); the default writes what was said. */
      task?: 'transcribe' | 'translate';
    }
  | { type: 'cancel'; id: number }
  /** Starts the runtime on a tiny model, to check the engine itself loads where the speech model can't be fetched. */
  | { type: 'probe'; id: number; model: Uint8Array; base: string };

export type SpeechOut =
  | {
      type: 'progress';
      id: number;
      stage: 'download' | 'listen';
      progress: number;
    }
  | {
      type: 'done';
      id: number;
      words: { w: string; t0: number; t1: number }[];
      language?: string;
    }
  | { type: 'error'; id: number; message: string }
  | { type: 'probe'; id: number; output: number[] };

const post = (m: SpeechOut) => (self as unknown as Worker).postMessage(m);

let asr: Promise<AutomaticSpeechRecognitionPipeline> | null = null;
const files = new Map<string, { loaded: number; total: number }>();

function setup(base: string) {
  env.useBrowserCache = true;
}

/** True when the browser offers WebGPU and a GPU adapter behind it; the API alone can be there with no adapter. */
async function gpuReady(): Promise<boolean> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    return !!gpu && !!(await gpu.requestAdapter());
  } catch {
    return false;
  }
}

async function open(id: number, gpu: boolean, base: string): Promise<AutomaticSpeechRecognitionPipeline> {
  files.clear();
  await pointOrt((env.backends.onnx as { wasm?: object }).wasm, ortWasm, base);
  await pointAtModels(env, base, SPEECH_MODEL);
  return pipeline('automatic-speech-recognition', SPEECH_MODEL, {
    device: gpu ? 'webgpu' : 'wasm',
    dtype: { encoder_model: 'fp32', decoder_model_merged: gpu ? 'fp32' : 'q8' },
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
  }) as Promise<AutomaticSpeechRecognitionPipeline>;
}

/** The speech model on the GPU when there is one, otherwise (or if the GPU can't run it) on the CPU. */
function load(id: number, base: string): Promise<AutomaticSpeechRecognitionPipeline> {
  if (asr) return asr;
  setup(base);
  asr = (async () => {
    if (await gpuReady()) {
      try {
        return await open(id, true, base);
      } catch (e) {
        console.warn('Speech model on the GPU failed, using the CPU:', e);
      }
    }
    return open(id, false, base);
  })();
  asr.catch(() => (asr = null));
  return asr;
}

let current = -1;

if (!isOrtThread()) self.onmessage = async (ev: MessageEvent<SpeechIn>) => {
  const m = ev.data;
  if (m.type === 'cancel') {
    if (current === m.id) current = -1;
    return;
  }
  if (m.type === 'probe') {
    try {
      setup(m.base);
      await pointOrt(ort.env.wasm, ortWasm, m.base);
      const session = await ort.InferenceSession.create(m.model, {
        executionProviders: ['wasm'],
      });
      const x = new ort.Tensor('float32', Float32Array.from([-2, -0.5, 0.5, 3]), [4]);
      const y = (await session.run({ x }))['y']!;
      post({
        type: 'probe',
        id: m.id,
        output: Array.from(y.data as Float32Array),
      });
    } catch (e) {
      post({
        type: 'error',
        id: m.id,
        message: (e as Error)?.message ?? String(e),
      });
    }
    return;
  }
  current = m.id;
  try {
    const run = await load(m.id, m.base);
    if (current !== m.id) return;
    // Thirty seconds at a time with five seconds of overlap, which Whisper stitches back together.
    const CHUNK = 30;
    const total = m.audio.length / 16000;
    const words: { w: string; t0: number; t1: number }[] = [];
    let lang: string | undefined;
    for (let start = 0; start < total; start += CHUNK - 5) {
      if (current !== m.id) return;
      post({
        type: 'progress',
        id: m.id,
        stage: 'listen',
        progress: Math.min(0.99, start / total),
      });
      const a = Math.floor(start * 16000);
      const piece = m.audio.subarray(a, Math.min(m.audio.length, a + CHUNK * 16000));
      if (piece.length < 1600) break;
      const out = (await run(piece, {
        return_timestamps: 'word',
        language: m.language ?? undefined,
        task: m.task ?? 'transcribe',
      })) as {
        text: string;
        chunks?: { text: string; timestamp: [number, number | null] }[];
      };
      // Words in the overlap belong to whichever piece saw them further from its edge.
      const keepFrom = start === 0 ? 0 : 2.5;
      const keepTo = start + CHUNK >= total ? Infinity : CHUNK - 2.5;
      for (const c of out.chunks ?? []) {
        const t0 = c.timestamp[0];
        const t1 = c.timestamp[1] ?? t0 + 0.3;
        const mid = (t0 + t1) / 2;
        if (mid < keepFrom || mid >= keepTo) continue;
        const w = c.text.trim();
        if (w) words.push({ w, t0: t0 + start, t1: t1 + start });
      }
      if (start + CHUNK >= total) break;
    }
    if (current !== m.id) return;
    post({ type: 'done', id: m.id, words, language: lang });
  } catch (e) {
    post({
      type: 'error',
      id: m.id,
      message: (e as Error)?.message ?? String(e),
    });
  }
};
