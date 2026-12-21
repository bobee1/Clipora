/**
 * Draws a beat glitch on a clip's finished picture: red moved one way and blue the other, and bands of rows pushed
 * sideways. Done on the CPU on a copy, only in the few frames after a beat that carry a glitch.
 */
import { beatGlitchAt, glitchPattern, glitchPixels, type Clip } from '@clipora/core';

type Canvas2 = OffscreenCanvas | HTMLCanvasElement;
type Ctx2 = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** Pictures bigger than this on their longest side are glitched at this size; a glitch is rough anyway. */
const MAX_SIDE = 2048;

let scratch: { canvas: Canvas2; ctx: Ctx2 } | null = null;

function canvasOf(w: number, h: number): { canvas: Canvas2; ctx: Ctx2 } | null {
  if (!scratch) {
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as Ctx2 | null;
    if (!ctx) return null;
    scratch = { canvas, ctx };
  }
  if (scratch.canvas.width !== w) scratch.canvas.width = w;
  if (scratch.canvas.height !== h) scratch.canvas.height = h;
  return scratch;
}

/** The clip's picture with its beat glitch at time t, or null when there is no glitch right now. */
export function glitchedPicture(clip: Clip, t: number, pic: CanvasImageSource, w: number, h: number): CanvasImageSource | null {
  const g = beatGlitchAt(clip, t - clip.start);
  if (!g) return null;
  const sc = Math.min(1, MAX_SIDE / Math.max(1, w, h));
  const W = Math.max(2, Math.round(w * sc));
  const H = Math.max(2, Math.round(h * sc));
  const s = canvasOf(W, H);
  if (!s) return null;
  try {
    s.ctx.setTransform(1, 0, 0, 1, 0, 0);
    s.ctx.globalAlpha = 1;
    s.ctx.globalCompositeOperation = 'source-over';
    s.ctx.filter = 'none';
    s.ctx.clearRect(0, 0, W, H);
    s.ctx.drawImage(pic, 0, 0, W, H);
    const src = s.ctx.getImageData(0, 0, W, H);
    const out = s.ctx.createImageData(W, H);
    glitchPixels(src.data, out.data, W, H, glitchPattern(g.strength, g.seed, W, H));
    s.ctx.putImageData(out, 0, 0);
    return s.canvas;
  } catch (e) {
    // A picture from another site can't be read back; it is drawn without the glitch.
    console.warn('Beat glitch skipped', e);
    return null;
  }
}
