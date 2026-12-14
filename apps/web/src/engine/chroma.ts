/**
 * The chroma key without WebGL2: the same sums as the GPU pass (keepAlpha from core), run on a small copy of the
 * picture. Slower and without the shadow, spill and soft-edge extras, but the key colour still goes.
 */
import { keepAlpha, type ClipChroma } from '@clipora/core';

const MAX_SIDE = 640;
let scratch: { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D } | null = null;

export function keyOnCpu(src: CanvasImageSource, outW: number, outH: number, k: ClipChroma): HTMLCanvasElement | OffscreenCanvas | null {
  const f = Math.min(1, MAX_SIDE / Math.max(outW, outH));
  const w = Math.max(1, Math.round(outW * f));
  const h = Math.max(1, Math.round(outH * f));
  if (!scratch) {
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) return null;
    scratch = { canvas, ctx };
  }
  const { canvas, ctx } = scratch;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  ctx.clearRect(0, 0, w, h);
  try {
    ctx.drawImage(src, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const px: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) {
      px[0] = d[i]! / 255;
      px[1] = d[i + 1]! / 255;
      px[2] = d[i + 2]! / 255;
      d[i + 3] = Math.round(d[i + 3]! * keepAlpha(px, k));
    }
    ctx.putImageData(img, 0, 0);
  } catch {
    return null;
  }
  return canvas;
}
