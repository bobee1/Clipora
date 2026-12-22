/**
 * Translation for captions, in its own thread: a small Marian translation model for one pair of languages, run with
 * ONNX Runtime Web on the CPU. The model files load from Clipora's own address first (a models folder beside the
 * app), then from Hugging Face, and the browser keeps them for next time.
 */
import { env, pipeline, Tensor, type TranslationPipeline } from '@huggingface/transformers';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { isOrtThread, pointOrt } from './ortRuntime';
import { pointAtModels } from './modelsHome';

export type TranslateIn =
  | { type: 'run'; id: number; model: string; texts: string[]; base: string }
  | { type: 'cancel'; id: number };

export type TranslateOut =
  | {
      type: 'progress';
      id: number;
      stage: 'download' | 'translate';
      progress: number;
    }
  | { type: 'done'; id: number; texts: string[] }
  | { type: 'error'; id: number; message: string };

const post = (m: TranslateOut) => (self as unknown as Worker).postMessage(m);

function setup(base: string) {
  env.useBrowserCache = true;
}

/** Models already open, newest last; only a few are kept, as each takes memory. */
const open = new Map<string, Promise<TranslationPipeline>>();
let loading: Promise<unknown> = Promise.resolve();

function load(id: number, model: string, base: string): Promise<TranslationPipeline> {
  const have = open.get(model);
  if (have) return have;
  setup(base);
  const files = new Map<string, { loaded: number; total: number }>();
  // One model at a time: where the files come from is set on the library as a whole.
  const p = (loading = loading
    .catch(() => undefined)
    .then(async () => {
      await pointOrt((env.backends.onnx as { wasm?: object }).wasm, ortWasm, base);
      await pointAtModels(env, base, model);
      return pipeline('translation', model, {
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
      }) as Promise<TranslationPipeline>;
    })) as Promise<TranslationPipeline>;
  open.set(model, p);
  p.catch(() => open.delete(model));
  while (open.size > 2) {
    const [oldest, gone] = open.entries().next().value as [string, Promise<TranslationPipeline>];
    open.delete(oldest);
    void gone.then((x) => x.dispose()).catch(() => {});
  }
  return p;
}

/** A line that starts with a target language tag, for a model that writes several languages (">>pt_br<< ..."). */
const LANG_TAG = /^(>>\w+<<)\s*/;
/** A line for a model that writes many languages and is told both ("<<m2m:en:ja>> ..."), such as M2M-100. */
const M2M_TAG = /^<<m2m:(\w+):(\w+)>>\s*/;

/**
 * Translates one line into the language its tag names. The library's tokenizer splits such a tag into ordinary
 * pieces, so the model never sees it; here the tag goes in as the single token the model was trained with.
 */
async function toLanguage(run: TranslationPipeline, tag: string, text: string): Promise<string> {
  if (!text.trim()) return text;
  const tok = run.tokenizer as unknown as { get_vocab(): Map<string, number>; encode(t: string): number[]; decode(ids: number[] | bigint[], o: object): string };
  const langId = tok.get_vocab().get(tag);
  if (langId === undefined) throw new Error(`This translation model can't write ${tag}`);
  const ids = [langId, ...tok.encode(text)];
  const input_ids = new Tensor('int64', BigInt64Array.from(ids.map((x) => BigInt(x))), [1, ids.length]);
  const attention_mask = new Tensor('int64', new BigInt64Array(ids.length).fill(1n), [1, ids.length]);
  const model = run.model as unknown as { generate(o: object): Promise<{ tolist(): bigint[][] }> };
  const gen = await model.generate({ input_ids, attention_mask, max_new_tokens: 128 });
  return tok.decode(gen.tolist()[0]!, { skip_special_tokens: true }).trim();
}

let current = -1;

if (!isOrtThread()) self.onmessage = async (ev: MessageEvent<TranslateIn>) => {
  const m = ev.data;
  if (m.type === 'cancel') {
    if (current === m.id) current = -1;
    return;
  }
  current = m.id;
  try {
    const run = await load(m.id, m.model, m.base);
    if (current !== m.id) return;
    const out: string[] = [];
    // One line at a time: run as a batch, the shorter lines are padded and the model adds stray words to them.
    for (let i = 0; i < m.texts.length; i++) {
      if (current !== m.id) return;
      post({
        type: 'progress',
        id: m.id,
        stage: 'translate',
        progress: i / m.texts.length,
      });
      const text = m.texts[i]!;
      const m2m = text.match(M2M_TAG);
      if (m2m) {
        const body = text.slice(m2m[0].length);
        const r = body.trim() ? ((await run(body, { src_lang: m2m[1], tgt_lang: m2m[2], max_new_tokens: 200 } as Record<string, unknown>)) as { translation_text: string }[]) : [{ translation_text: body }];
        out.push((r[0]?.translation_text ?? '').trim());
        continue;
      }
      const tagged = text.match(LANG_TAG);
      if (tagged) {
        out.push(await toLanguage(run, tagged[1]!, text.slice(tagged[0].length)));
        continue;
      }
      const res = text.trim()
        ? ((await run(text, { max_new_tokens: 128 })) as {
            translation_text: string;
          }[])
        : [];
      out.push(res[0]?.translation_text ?? text);
    }
    if (current !== m.id) return;
    post({ type: 'done', id: m.id, texts: out });
  } catch (e) {
    post({
      type: 'error',
      id: m.id,
      message: (e as Error)?.message ?? String(e),
    });
  }
};
