import type { TextStyle } from '@clipora/core';

export interface TextLayout {
  lines: string[];
  widths: number[];
  lineHeight: number;
  width: number;
  height: number;
  font: string;
  pad: number;
}

export function fontString(s: TextStyle, px: number): string {
  return `${s.italic ? 'italic ' : ''}${s.bold ? 700 : 400} ${px}px "${s.font}", Inter, sans-serif`;
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function applySpacing(ctx: Ctx2D, s: TextStyle, k: number): void {
  const c = ctx as Ctx2D & { letterSpacing?: string };
  if ('letterSpacing' in c) c.letterSpacing = `${s.letterSpacing * k}px`;
}

/** Measures text in output pixels. `k` converts project pixels to output pixels. */
export function layoutText(ctx: Ctx2D, s: TextStyle, k: number): TextLayout {
  const px = s.size * k;
  const font = fontString(s, px);
  ctx.font = font;
  applySpacing(ctx, s, k);
  const lines = (s.content || ' ').split('\n');
  const widths = lines.map((l) => ctx.measureText(l || ' ').width);
  const lineHeight = px * s.lineHeight;
  const pad = s.background ? px * 0.3 : 0;
  return {
    lines,
    widths,
    lineHeight,
    width: Math.max(1, ...widths) + pad * 2,
    height: lineHeight * lines.length + pad * 2,
    font,
    pad,
  };
}

/** Draws text centred on (0,0). */
export function drawText(ctx: Ctx2D, s: TextStyle, k: number, L: TextLayout = layoutText(ctx, s, k)): void {
  const px = s.size * k;
  ctx.font = L.font;
  applySpacing(ctx, s, k);
  ctx.textBaseline = 'middle';
  ctx.textAlign = s.align;
  const left = -L.width / 2 + L.pad;
  const right = L.width / 2 - L.pad;
  const xFor = s.align === 'left' ? left : s.align === 'right' ? right : 0;
  if (s.background) {
    ctx.fillStyle = s.background;
    const r = Math.min(px * 0.25, L.height / 2);
    ctx.beginPath();
    (ctx as CanvasRenderingContext2D).roundRect(-L.width / 2, -L.height / 2, L.width, L.height, r);
    ctx.fill();
  }
  const top = -L.height / 2 + L.pad + L.lineHeight / 2;
  L.lines.forEach((line, i) => {
    const y = top + i * L.lineHeight;
    ctx.save();
    if (s.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = px * 0.12;
      ctx.shadowOffsetY = px * 0.04;
    }
    if (s.strokeWidth > 0) {
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineWidth = s.strokeWidth * k * 2;
      ctx.strokeStyle = s.strokeColor;
      ctx.strokeText(line, xFor, y);
      ctx.shadowColor = 'transparent';
    }
    ctx.fillStyle = s.color;
    ctx.fillText(line, xFor, y);
    ctx.restore();
    if (s.underline) {
      const w = L.widths[i]!;
      const x0 = s.align === 'left' ? left : s.align === 'right' ? right - w : -w / 2;
      ctx.fillStyle = s.color;
      ctx.fillRect(x0, y + px * 0.42, w, Math.max(1, px * 0.06));
    }
  });
}
