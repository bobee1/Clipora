import { S3_MODEL } from './modelList';
export { S3_MODEL };
/**
 * The third Supertonic voice model (Supertone, OpenRAIL-M licence, the same text as the first two), which speaks 31
 * languages, run straight on ONNX Runtime Web: its four parts are a length guesser, a text encoder, a step-by-step
 * sound shaper and a vocoder. Used in the voice worker for dubbing into the languages the other two models don't
 * speak. The files load from this deploy's models folder first, then from Hugging Face, and the browser keeps them.
 */
import * as ort from 'onnxruntime-web/webgpu';
import { modelsHome } from './modelsHome';

/** The languages it speaks. */
export const S3_LANGS = ['en', 'ko', 'ja', 'ar', 'bg', 'cs', 'da', 'de', 'el', 'es', 'et', 'fi', 'fr', 'hi', 'hr', 'hu', 'id', 'it', 'lt', 'lv', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi'];
const PARTS = ['duration_predictor', 'text_encoder', 'vector_estimator', 'vocoder'] as const;
const HUB = 'https://huggingface.co/';
const CACHE = 'clipora-models';

interface Config {
  ae: { sample_rate: number; base_chunk_size: number };
  ttl: { chunk_compress_factor: number; latent_dim: number };
}
interface Loaded {
  cfg: Config;
  index: number[];
  s: Record<(typeof PARTS)[number], ort.InferenceSession>;
}
interface Style {
  ttl: ort.Tensor;
  dp: ort.Tensor;
}

let loading: Promise<Loaded> | null = null;
const styles = new Map<string, Promise<Style>>();

/** The places a file of the model may be, nearest first. */
const placesOf = (base: string, path: string) => [new URL(`${S3_MODEL}/${path}`, modelsHome(base)).href, `${HUB}${S3_MODEL}/resolve/main/${path}`];

/** A real model file, not a web page sent for a missing path (Cloudflare Pages answers those with the app). */
const isPage = (res: Response) => /text\/html/i.test(res.headers.get('content-type') ?? '');

/**
 * Fetches a file of the model, from the browser's copy when it has one; `got` is told the bytes read so far and the
 * size. Files are checked by `ok` before they're kept.
 */
async function fetchFile(base: string, path: string, got: (loaded: number, total: number) => void, ok: (b: ArrayBuffer) => boolean): Promise<ArrayBuffer> {
  let cache: Cache | null = null;
  try {
    cache = await caches.open(CACHE);
  } catch {
    cache = null;
  }
  let last: unknown = null;
  for (const url of placesOf(base, path)) {
    try {
      const kept = (await cache?.match(url)) ?? null;
      if (kept) {
        const buf = await kept.arrayBuffer();
        if (ok(buf)) {
          got(buf.byteLength, buf.byteLength);
          return buf;
        }
        await cache?.delete(url).catch(() => false);
      }
      const res = await fetch(url);
      if (!res.ok) {
        last = new Error(`HTTP ${res.status}`);
        continue;
      }
      if (isPage(res)) continue;
      const total = Number(res.headers.get('content-length')) || 0;
      const reader = res.body?.getReader();
      let buf: ArrayBuffer;
      if (!reader) buf = await res.arrayBuffer();
      else {
        const chunks: Uint8Array[] = [];
        let n = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          n += value.length;
          got(n, total || n);
        }
        const all = new Uint8Array(n);
        let at = 0;
        for (const c of chunks) {
          all.set(c, at);
          at += c.length;
        }
        buf = all.buffer;
      }
      if (!ok(buf)) continue;
      got(buf.byteLength, buf.byteLength);
      await cache?.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => {});
      return buf;
    } catch (e) {
      last = e;
    }
  }
  throw new Error(`The voice model's file ${path} could not be downloaded${last ? ': ' + (last as Error).message : ''}`);
}

const json = (buf: ArrayBuffer) => {
  try {
    return JSON.parse(new TextDecoder().decode(buf)) as unknown;
  } catch {
    return null;
  }
};
/** An ONNX file starts with a protobuf field, never with "<" or "{". */
const isOnnx = (buf: ArrayBuffer) => buf.byteLength > 1024 && ![0x3c, 0x7b].includes(new Uint8Array(buf, 0, 1)[0]!);

/** Loads the model once; `progress` is told the share of its files downloaded. */
export function loadS3(base: string, gpu: boolean, progress: (share: number) => void): Promise<Loaded> {
  loading ??= (async () => {
    const sizes = new Map<string, [number, number]>();
    const tell = (k: string) => (l: number, t: number) => {
      sizes.set(k, [l, t]);
      let a = 0;
      let b = 0;
      for (const [x, y] of sizes.values()) {
        a += x;
        b += y;
      }
      if (b > 0) progress(a / b);
    };
    const cfgBuf = await fetchFile(base, 'onnx/tts.json', tell('cfg'), (b) => !!(json(b) as Config | null)?.ae);
    const idxBuf = await fetchFile(base, 'onnx/unicode_indexer.json', tell('idx'), (b) => Array.isArray(json(b)));
    const cfg = json(cfgBuf) as Config;
    const index = json(idxBuf) as number[];
    const bufs = await Promise.all(PARTS.map((p) => fetchFile(base, `onnx/${p}.onnx`, tell(p), isOnnx)));
    const make = async (eps: string[]) => {
      const out = {} as Loaded['s'];
      for (let i = 0; i < PARTS.length; i++) out[PARTS[i]!] = await ort.InferenceSession.create(new Uint8Array(bufs[i]!), { executionProviders: eps, graphOptimizationLevel: 'all' });
      return out;
    };
    let s: Loaded['s'];
    if (gpu) {
      try {
        s = await make(['webgpu', 'wasm']);
      } catch (e) {
        console.warn('The voice model on the GPU failed, using the CPU:', e);
        s = await make(['wasm']);
      }
    } else s = await make(['wasm']);
    return { cfg, index, s };
  })();
  loading.catch(() => (loading = null));
  return loading;
}

/** A voice (F1 to F5, M1 to M5): its two style tensors. */
export function s3Voice(base: string, voice: string): Promise<Style> {
  if (!/^[FM][1-5]$/.test(voice)) return Promise.reject(new Error('Unknown voice'));
  let p = styles.get(voice);
  if (!p) {
    p = (async () => {
      type T = { data: unknown[]; dims: number[] };
      const buf = await fetchFile(base, `voice_styles/${voice}.json`, () => {}, (b) => !!(json(b) as { style_ttl?: T } | null)?.style_ttl);
      const j = json(buf) as { style_ttl: T; style_dp: T };
      const t = (x: T) => new ort.Tensor('float32', Float32Array.from((x.data as number[]).flat(Infinity) as number[]), x.dims);
      return { ttl: t(j.style_ttl), dp: t(j.style_dp) };
    })();
    p.catch(() => styles.delete(voice));
    styles.set(voice, p);
  }
  return p;
}

/** The text cleaned as the model was trained to read it, with its language tags round it. */
export function s3Text(text: string, lang: string): string {
  let t = text.normalize('NFKD');
  t = t.replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}]+/gu, '');
  const swap: Record<string, string> = { '–': '-', '‑': '-', '—': '-', _: ' ', '\u201C': '"', '\u201D': '"', '\u2018': "'", '\u2019': "'", '´': "'", '`': "'", '[': ' ', ']': ' ', '|': ' ', '/': ' ', '#': ' ', '→': ' ', '←': ' ' };
  for (const [k, v] of Object.entries(swap)) t = t.replaceAll(k, v);
  t = t.replace(/[♥☆♡©\\]/g, '');
  t = t.replaceAll('@', ' at ');
  t = t.replace(/ ([,.!?;:'])/g, '$1');
  t = t.replace(/"{2,}/g, '"').replace(/'{2,}/g, "'");
  t = t.replace(/\s+/g, ' ').trim();
  if (!/[.!?;:,'")\]}…。」』】〉》›»]$/.test(t)) t += '.';
  return `<${lang}>${t}</${lang}>`;
}

/** One normal random number. */
function gauss(): number {
  const u = Math.max(1e-12, Math.random());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
}

/**
 * Speaks one piece of text: the sound and its sample rate. `steps` is how many times the sound is refined (more is
 * cleaner and slower); `speed` above 1 is faster.
 */
export async function s3Speak(m: Loaded, style: Style, text: string, lang: string, steps: number, speed: number): Promise<{ audio: Float32Array; rate: number }> {
  const t = s3Text(text, lang);
  const chars = Array.from(t);
  const ids = BigInt64Array.from(chars.map((c) => BigInt(Math.max(0, m.index[c.codePointAt(0)!] ?? 0))));
  const n = ids.length;
  const textIds = new ort.Tensor('int64', ids, [1, n]);
  const textMask = new ort.Tensor('float32', new Float32Array(n).fill(1), [1, 1, n]);
  const dp = await m.s.duration_predictor.run({ text_ids: textIds, style_dp: style.dp, text_mask: textMask });
  const seconds = (dp.duration!.data as Float32Array)[0]! / (Math.max(0.5, speed) + 0.05);
  const enc = await m.s.text_encoder.run({ text_ids: textIds, style_ttl: style.ttl, text_mask: textMask });
  const rate = m.cfg.ae.sample_rate;
  const chunk = m.cfg.ae.base_chunk_size * m.cfg.ttl.chunk_compress_factor;
  const wavLen = Math.floor(seconds * rate);
  const len = Math.max(1, Math.floor((wavLen + chunk - 1) / chunk));
  const dim = m.cfg.ttl.latent_dim * m.cfg.ttl.chunk_compress_factor;
  let latent = new Float32Array(dim * len);
  for (let i = 0; i < latent.length; i++) latent[i] = gauss();
  const latentMask = new ort.Tensor('float32', new Float32Array(len).fill(1), [1, 1, len]);
  const total = new ort.Tensor('float32', Float32Array.from([steps]), [1]);
  for (let k = 0; k < steps; k++) {
    const out = await m.s.vector_estimator.run({
      noisy_latent: new ort.Tensor('float32', latent, [1, dim, len]),
      text_emb: enc.text_emb!,
      style_ttl: style.ttl,
      text_mask: textMask,
      latent_mask: latentMask,
      total_step: total,
      current_step: new ort.Tensor('float32', Float32Array.from([k]), [1]),
    });
    latent = Float32Array.from(out.denoised_latent!.data as Float32Array);
  }
  const voc = await m.s.vocoder.run({ latent: new ort.Tensor('float32', latent, [1, dim, len]) });
  const wav = voc.wav_tts!.data as Float32Array;
  return { audio: wav.slice(0, Math.min(wav.length, wavLen)), rate };
}
