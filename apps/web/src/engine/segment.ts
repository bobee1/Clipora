/**
 * Finds the people in a picture with MediaPipe's selfie segmentation model (Apache-2.0, bundled with the app, runs on
 * the device). The script and its model files load the first time remove background is used.
 */
import scriptUrl from '@mediapipe/selfie_segmentation/selfie_segmentation.js?url';
import simdJs from '@mediapipe/selfie_segmentation/selfie_segmentation_solution_simd_wasm_bin.js?url';
import simdWasm from '@mediapipe/selfie_segmentation/selfie_segmentation_solution_simd_wasm_bin.wasm?url';
import plainJs from '@mediapipe/selfie_segmentation/selfie_segmentation_solution_wasm_bin.js?url';
import plainWasm from '@mediapipe/selfie_segmentation/selfie_segmentation_solution_wasm_bin.wasm?url';
import graph from '@mediapipe/selfie_segmentation/selfie_segmentation.binarypb?url';
import model from '@mediapipe/selfie_segmentation/selfie_segmentation.tflite?url';
import modelWide from '@mediapipe/selfie_segmentation/selfie_segmentation_landscape.tflite?url';

const FILES: Record<string, string> = {
  'selfie_segmentation_solution_simd_wasm_bin.js': simdJs,
  'selfie_segmentation_solution_simd_wasm_bin.wasm': simdWasm,
  'selfie_segmentation_solution_wasm_bin.js': plainJs,
  'selfie_segmentation_solution_wasm_bin.wasm': plainWasm,
  'selfie_segmentation.binarypb': graph,
  'selfie_segmentation.tflite': model,
  'selfie_segmentation_landscape.tflite': modelWide,
};

interface Results {
  segmentationMask: CanvasImageSource & { width: number; height: number };
}
interface Segmenter {
  setOptions(o: { modelSelection: 0 | 1; selfieMode: boolean }): void;
  onResults(cb: (r: Results) => void): void;
  send(i: { image: CanvasImageSource }): Promise<void>;
  initialize(): Promise<void>;
  close(): Promise<void>;
}
type SegmenterClass = new (o: { locateFile: (f: string) => string }) => Segmenter;

/** A matte: one byte per pixel, 255 where there's a person. */
export interface MatteFrame {
  w: number;
  h: number;
  data: Uint8Array;
}

/** Long side of a stored matte, in pixels. The edge is smoothed when it's scaled up. */
export const MATTE_SIDE = 256;
/** Long side of the picture handed to the model (it works at 256 x 256 inside). */
const INPUT_SIDE = 512;

let ready: Promise<Segmenter> | null = null;
let pending: ((r: Results) => void) | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load the background remover'));
    document.head.appendChild(s);
  });
}

function segmenter(): Promise<Segmenter> {
  ready ??= (async () => {
    const w = window as unknown as { SelfieSegmentation?: SegmenterClass };
    if (!w.SelfieSegmentation) await loadScript(scriptUrl);
    const Cls = w.SelfieSegmentation;
    if (!Cls) throw new Error('The background remover did not start');
    const seg = new Cls({ locateFile: (f) => FILES[f] ?? f });
    seg.setOptions({ modelSelection: 0, selfieMode: false });
    seg.onResults((r) => {
      const p = pending;
      pending = null;
      p?.(r);
    });
    await seg.initialize();
    return seg;
  })();
  ready.catch(() => {
    ready = null;
  });
  return ready;
}

let input: HTMLCanvasElement | null = null;
let output: HTMLCanvasElement | null = null;
let queue: Promise<unknown> = Promise.resolve();

/** Size of a matte for a picture of w x h. */
export function matteSize(w: number, h: number): { w: number; h: number } {
  const s = MATTE_SIDE / Math.max(1, w, h);
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** Works out where the people are in one picture. Calls run one at a time. */
export function segment(src: CanvasImageSource, w: number, h: number): Promise<MatteFrame> {
  const run = async (): Promise<MatteFrame> => {
    const seg = await segmenter();
    const s = Math.min(1, INPUT_SIDE / Math.max(w, h));
    input ??= document.createElement('canvas');
    input.width = Math.max(1, Math.round(w * s));
    input.height = Math.max(1, Math.round(h * s));
    input.getContext('2d')!.drawImage(src, 0, 0, input.width, input.height);
    const got = new Promise<Results>((r) => (pending = r));
    await seg.send({ image: input });
    const res = await got;
    const size = matteSize(w, h);
    output ??= document.createElement('canvas');
    output.width = size.w;
    output.height = size.h;
    const ctx = output.getContext('2d', { willReadFrequently: true })!;
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.drawImage(res.segmentationMask, 0, 0, size.w, size.h);
    const px = ctx.getImageData(0, 0, size.w, size.h).data;
    const data = new Uint8Array(size.w * size.h);
    // The mask arrives as red, as alpha, or both, depending on the GPU path: the smaller of the two is the coverage.
    for (let i = 0; i < data.length; i++) data[i] = Math.min(px[i * 4]!, px[i * 4 + 3]!);
    return { ...size, data };
  };
  const p = queue.then(run, run);
  queue = p.catch(() => undefined);
  return p;
}
