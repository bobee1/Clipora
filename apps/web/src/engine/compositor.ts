import {
  valueAt,
  visualStackAt,
  type Clip,
  type Project,
} from '@clipora/core';
import { layoutText, drawText } from './text';

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface Picture {
  el: CanvasImageSource;
  w: number;
  h: number;
}

/** Where the compositor gets pictures from. Preview and export each supply their own. */
export interface FrameSource {
  picture(clip: Clip, t: number): Picture | null;
}

/** A clip's box in project pixels: centre, size and rotation, at timeline time t. */
export interface ClipBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
}

let measureCtx: CanvasRenderingContext2D | null = null;
function measurer(): CanvasRenderingContext2D {
  measureCtx ??= document.createElement('canvas').getContext('2d')!;
  return measureCtx;
}

/** Natural size of a clip before its scale is applied, in project pixels. */
export function baseSize(p: Project, clip: Clip, pic: { w: number; h: number } | null): { w: number; h: number } {
  if (clip.kind === 'text' && clip.text) {
    const L = layoutText(measurer(), clip.text, 1);
    return { w: L.width, h: L.height };
  }
  if (clip.kind === 'color' || !pic || !pic.w || !pic.h) return { w: p.width, h: p.height };
  const s = Math.min(p.width / pic.w, p.height / pic.h);
  return { w: pic.w * s, h: pic.h * s };
}

export function clipBox(p: Project, clip: Clip, t: number, pic: { w: number; h: number } | null): ClipBox {
  const lt = t - clip.start;
  const tr = clip.transform;
  const scale = valueAt(tr.scale, lt);
  const b = baseSize(p, clip, pic);
  return {
    cx: p.width / 2 + valueAt(tr.x, lt) * p.width,
    cy: p.height / 2 + valueAt(tr.y, lt) * p.height,
    w: b.w * scale,
    h: b.h * scale,
    rotation: valueAt(tr.rotation, lt),
    opacity: Math.max(0, Math.min(1, valueAt(tr.opacity, lt))),
  };
}

function drawBackground(ctx: Ctx2D, p: Project, t: number, W: number, H: number, src: FrameSource, k: number, main: Clip | undefined) {
  ctx.fillStyle = p.background.kind === 'color' ? p.background.color : '#000';
  ctx.fillRect(0, 0, W, H);
  if (p.background.kind !== 'blur' || !main || (main.kind !== 'video' && main.kind !== 'image')) return;
  const pic = src.picture(main, t);
  if (!pic || !pic.w || !pic.h) return;
  const s = Math.max(W / pic.w, H / pic.h) * 1.08;
  ctx.save();
  ctx.filter = `blur(${Math.round(p.background.blur * k)}px) brightness(0.8)`;
  ctx.drawImage(pic.el, (W - pic.w * s) / 2, (H - pic.h * s) / 2, pic.w * s, pic.h * s);
  ctx.restore();
}

/**
 * Draws the project at timeline time t into a W x H context.
 * The same function renders the preview and every exported frame.
 */
export function renderFrame(ctx: Ctx2D, p: Project, t: number, W: number, H: number, src: FrameSource): void {
  const k = W / p.width;
  const stack = visualStackAt(p, t);
  const mainId = p.tracks.find((tr) => tr.kind === 'main')?.id;
  drawBackground(ctx, p, t, W, H, src, k, stack.find((c) => c.trackId === mainId));
  for (const clip of stack) {
    const pic = clip.kind === 'video' || clip.kind === 'image' ? src.picture(clip, t) : null;
    if ((clip.kind === 'video' || clip.kind === 'image') && !pic) continue;
    const box = clipBox(p, clip, t, pic);
    if (box.opacity <= 0 || box.w <= 0 || box.h <= 0) continue;
    ctx.save();
    ctx.globalAlpha = box.opacity;
    ctx.translate(box.cx * k, box.cy * k);
    if (box.rotation) ctx.rotate((box.rotation * Math.PI) / 180);
    const w = box.w * k;
    const h = box.h * k;
    if (clip.kind === 'color') {
      ctx.fillStyle = clip.color ?? '#000';
      ctx.fillRect(-w / 2, -h / 2, w, h);
    } else if (clip.kind === 'text' && clip.text) {
      const scale = box.w / Math.max(1, baseSize(p, clip, null).w);
      ctx.scale(scale, scale);
      drawText(ctx, clip.text, k);
    } else if (pic) {
      ctx.drawImage(pic.el, -w / 2, -h / 2, w, h);
    }
    ctx.restore();
  }
}
