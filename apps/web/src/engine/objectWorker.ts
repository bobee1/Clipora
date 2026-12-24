import { OBJECT_MODEL } from './modelList';
export { OBJECT_MODEL };
/**
 * Smart cutout in its own thread: SlimSAM, a small segment-anything model, finds the object under a click. The
 * picture is read once per frame (the slow part) and each set of clicks on it then takes a moment. The model files
 * load from Clipora's own address first (a models folder beside the app), then from Hugging Face, and the browser
 * keeps them for next time.
 */
import { AutoProcessor, env, RawImage, SamModel, Tensor, type Processor } from '@huggingface/transformers';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { isOrtThread, pointOrt } from './ortRuntime';
import { pointAtModels } from './modelsHome';


export type ObjectIn =
  | {
      type: 'run';
      id: number;
      base: string;
      /** Names the picture, so more clicks on the same frame reuse what was read from it. */
      frameKey: string;
      /** RGBA pixels, w by h. Left out when the worker already has `frameKey`. */
      image?: { w: number; h: number; data: Uint8ClampedArray };
      /** Clicks in shares of the picture, and whether each marks a part to keep. */
      points: { x: number; y: number; keep: boolean }[];
      /** A box round the object, in shares of the picture. */
      box?: [number, number, number, number];
      /** Long side of the matte to send back. */
      side: number;
    }
  | { type: 'cancel'; id: number };

export type ObjectOut =
  | { type: 'progress'; id: number; progress: number }
  | {
      type: 'done';
      id: number;
      w: number;
      h: number;
      data: Uint8Array;
      score: number;
    }
  | { type: 'missing'; id: number }
  | { type: 'error'; id: number; message: string };

const post = (m: ObjectOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

interface Loaded {
  model: SamModel;
  processor: Processor;
}
let loaded: Promise<Loaded> | null = null;

function load(id: number, base: string): Promise<Loaded> {
  if (loaded) return loaded;
  env.useBrowserCache = true;
  const onnx = env.backends.onnx as { wasm?: object };
  const files = new Map<string, { loaded: number; total: number }>();
  const progress_callback = (e: { status: string; file?: string; loaded?: number; total?: number }) => {
    if (e.status !== 'progress' || !e.file) return;
    files.set(e.file, { loaded: e.loaded ?? 0, total: e.total ?? 0 });
    let l = 0;
    let t = 0;
    for (const f of files.values()) {
      l += f.loaded;
      t += f.total;
    }
    if (t > 0) post({ type: 'progress', id, progress: l / t });
  };
  loaded = (async () => {
    await pointOrt(onnx.wasm, ortWasm, base);
    await pointAtModels(env, base, OBJECT_MODEL);
    const [model, processor] = await Promise.all([
      SamModel.from_pretrained(OBJECT_MODEL, {
        device: 'wasm',
        dtype: 'q8',
        progress_callback,
      }) as Promise<SamModel>,
      AutoProcessor.from_pretrained(OBJECT_MODEL, { progress_callback }),
    ]);
    return { model, processor };
  })();
  loaded.catch(() => {
    loaded = null;
  });
  return loaded;
}

/** What was read from the last picture. */
let last: {
  key: string;
  w: number;
  h: number;
  inputs: Record<string, unknown>;
  embeds: Record<string, Tensor>;
} | null = null;
let current = -1;

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

if (!isOrtThread()) self.onmessage = async (ev: MessageEvent<ObjectIn>) => {
  const m = ev.data;
  if (m.type === 'cancel') {
    if (current === m.id) current = -1;
    return;
  }
  current = m.id;
  try {
    const { model, processor } = await load(m.id, m.base);
    if (current !== m.id) return;
    if (!last || last.key !== m.frameKey) {
      if (!m.image) {
        post({ type: 'missing', id: m.id });
        return;
      }
      const img = new RawImage(m.image.data, m.image.w, m.image.h, 4).rgb();
      const inputs = (await processor(img)) as Record<string, unknown>;
      const embeds = (await model.get_image_embeddings(inputs as { pixel_values: Tensor })) as Record<string, Tensor>;
      last = { key: m.frameKey, w: m.image.w, h: m.image.h, inputs, embeds };
    }
    if (current !== m.id) return;
    const { w, h, inputs, embeds } = last;
    const sizes = inputs.original_sizes as number[][];
    const reshaped = inputs.reshaped_input_sizes as number[][];
    const toPx = (x: number, y: number) => [x * w, y * h];
    const pts = m.points.map((p) => toPx(p.x, p.y));
    const labels = m.points.map((p) => (p.keep ? 1 : 0));
    // The processor puts the clicks and the box into the model's own 1024-pixel space.
    const proc = processor as unknown as {
      image_processor: {
        reshape_input_points(p: unknown, o: number[][], r: number[][], box?: boolean): Tensor;
        add_input_labels(l: unknown, p: Tensor): Tensor;
      };
    };
    const ip = proc.image_processor;
    const run: Record<string, unknown> = { ...embeds };
    if (pts.length) {
      run.input_points = ip.reshape_input_points([[pts]], sizes, reshaped);
      run.input_labels = ip.add_input_labels([[labels]], run.input_points as Tensor);
    }
    if (m.box) {
      const [x0, y0] = toPx(m.box[0], m.box[1]);
      const [x1, y1] = toPx(m.box[2], m.box[3]);
      run.input_boxes = ip.reshape_input_points([[[x0, y0, x1, y1]]], sizes, reshaped, true);
    }
    const out = (await model(run)) as {
      iou_scores: Tensor;
      pred_masks: Tensor;
    };
    if (current !== m.id) return;
    // Three guesses come back, from small to whole; the model's own score picks one.
    const scores = out.iou_scores.data as Float32Array;
    let best = 0;
    for (let i = 1; i < scores.length; i++) if (scores[i]! > scores[best]!) best = i;
    const [, , , mh, mw] = out.pred_masks.dims as number[];
    const logits = (out.pred_masks.data as Float32Array).subarray(best * mh! * mw!, (best + 1) * mh! * mw!);
    // The masks cover the picture scaled to fit 1024 pixels and padded at the right and bottom.
    const rh = reshaped[0]![0]!;
    const rw = reshaped[0]![1]!;
    const vw = (rw / 1024) * mw!;
    const vh = (rh / 1024) * mh!;
    const s = m.side / Math.max(w, h);
    const ow = Math.max(1, Math.round(w * s));
    const oh = Math.max(1, Math.round(h * s));
    const data = new Uint8Array(ow * oh);
    const at = (x: number, y: number) =>
      logits[Math.min(mh! - 1, Math.max(0, y)) * mw! + Math.min(mw! - 1, Math.max(0, x))]!;
    for (let y = 0; y < oh; y++) {
      const fy = ((y + 0.5) / oh) * vh - 0.5;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      for (let x = 0; x < ow; x++) {
        const fx = ((x + 0.5) / ow) * vw - 0.5;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const v =
          (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) +
          (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
        // A little sharper than the plain sigmoid, so the edge setting has room to soften it.
        data[y * ow + x] = Math.round(255 * sigmoid(v * 1.5));
      }
    }
    post({ type: 'done', id: m.id, w: ow, h: oh, data, score: scores[best]! }, [data.buffer]);
  } catch (e) {
    post({
      type: 'error',
      id: m.id,
      message: (e as Error)?.message ?? String(e),
    });
  }
};
