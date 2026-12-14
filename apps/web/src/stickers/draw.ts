/** Small drawing helpers for the sticker library. Every sticker draws into a box 100 units tall (and 100 × aspect wide). */
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const INK = '#1c1b29';
export const C = {
  yellow: '#ffcc33',
  gold: '#ffb020',
  orange: '#ff8a3d',
  red: '#ff4d5e',
  coral: '#ff6b6b',
  pink: '#ff7eb6',
  purple: '#8b5cf6',
  blue: '#3d8bff',
  sky: '#7cc6ff',
  teal: '#22c3b5',
  green: '#3ccf6e',
  leaf: '#2fae5a',
  white: '#ffffff',
  cream: '#fff4dc',
  grey: '#c9ccd6',
  mouth: '#7a1f2b',
};

const cache = new Map<string, Path2D>();
/** An SVG path string as a Path2D, made once. */
export function P(d: string): Path2D {
  let p = cache.get(d);
  if (!p) cache.set(d, (p = new Path2D(d)));
  return p;
}

/** Fills a path and outlines it in ink (line 0 for no outline). */
export function fill(g: Ctx2D, d: string | Path2D, color: string, line = 4): void {
  const p = typeof d === 'string' ? P(d) : d;
  g.fillStyle = color;
  g.fill(p);
  if (line > 0) stroke(g, p, INK, line);
}

export function stroke(g: Ctx2D, d: string | Path2D, color = INK, w = 4): void {
  g.lineWidth = w;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = color;
  g.stroke(typeof d === 'string' ? P(d) : d);
}

export function circle(g: Ctx2D, x: number, y: number, r: number, color: string, line = 4): void {
  const p = new Path2D();
  p.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
  fill(g, p, color, line);
}

export function ellipse(g: Ctx2D, x: number, y: number, rx: number, ry: number, color: string, line = 0): void {
  const p = new Path2D();
  p.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), 0, 0, Math.PI * 2);
  fill(g, p, color, line);
}

export function rrect(x: number, y: number, w: number, h: number, r: number): Path2D {
  const p = new Path2D();
  r = Math.min(r, w / 2, h / 2);
  p.moveTo(x + r, y);
  p.arcTo(x + w, y, x + w, y + h, r);
  p.arcTo(x + w, y + h, x, y + h, r);
  p.arcTo(x, y + h, x, y, r);
  p.arcTo(x, y, x + w, y, r);
  p.closePath();
  return p;
}

/** A star (or a burst, with many points) as a path string. */
export function starD(cx: number, cy: number, R: number, r: number, n: number, rot = -90, sx = 1): string {
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const a = ((rot + (i * 180) / n) * Math.PI) / 180;
    const rr = i % 2 ? r : R;
    d += (i ? 'L' : 'M') + (cx + Math.cos(a) * rr * sx).toFixed(2) + ' ' + (cy + Math.sin(a) * rr).toFixed(2) + ' ';
  }
  return d + 'Z';
}

/** A heart 100 units wide, centred on 50,50. */
export const HEART = 'M50 88 C22 68 6 50 10 32 C14 14 38 10 50 28 C62 10 86 14 90 32 C94 50 78 68 50 88 Z';
export const CLOUD = 'M26 76 C11 76 8 57 21 52 C19 35 40 28 48 40 C55 24 79 27 78 46 C93 46 94 74 75 76 Z';

/** Draws fn in a frame moved to x,y, scaled by s (1 = 100 units) and turned by rot degrees, around its 50,50. */
export function at(g: Ctx2D, x: number, y: number, s: number, rot: number, fn: () => void): void {
  g.save();
  g.translate(x, y);
  if (rot) g.rotate((rot * Math.PI) / 180);
  g.scale(s, s);
  g.translate(-50, -50);
  fn();
  g.restore();
}

/** Bold label text with an ink outline. */
export function label(g: Ctx2D, text: string, x: number, y: number, size: number, color = C.white, opts: { font?: string; weight?: number; line?: number; maxW?: number } = {}): void {
  g.save();
  g.font = `${opts.weight ?? 800} ${size}px "${opts.font ?? 'Montserrat'}", Inter, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const w = g.measureText(text).width;
  if (opts.maxW && w > opts.maxW) {
    g.translate(x, y);
    g.scale(opts.maxW / w, 1);
    g.translate(-x, -y);
  }
  const line = opts.line ?? size * 0.16;
  if (line > 0) {
    g.lineWidth = line;
    g.lineJoin = 'round';
    g.strokeStyle = INK;
    g.strokeText(text, x, y);
  }
  g.fillStyle = color;
  g.fillText(text, x, y);
  g.restore();
}

/** Where t sits in a repeating period, 0 to 1. */
export const cyc = (t: number, period: number): number => (((t % period) + period) % period) / period;
export const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
export const ease = (x: number): number => 1 - (1 - clamp01(x)) ** 3;

/** Draws a path as if a pen were tracing it: share 0 to 1 of a path about `len` units long. */
export function drawOn(g: Ctx2D, d: string, share: number, len: number, color = INK, w = 6): void {
  if (share <= 0) return;
  g.save();
  g.setLineDash([len * share, len + 10]);
  stroke(g, d, color, w);
  g.restore();
}

/** A pen stroke that draws in over `draw` seconds, holds, and starts again every `period` seconds. */
export const penShare = (t: number, draw = 1, period = 2.6): number => ease((((t % period) + period) % period) / draw);

/** Mixes a colour with white (k > 0) or black (k < 0). */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k)));
  return '#' + ch.map((v) => v.toString(16).padStart(2, '0')).join('');
}
