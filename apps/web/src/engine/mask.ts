/**
 * Masks: each shape is one SVG path, in the mask's own frame (centre at 0, not yet turned), so the compositor and the
 * on-canvas outline draw exactly the same thing.
 */
import type { MaskState } from '@clipora/core';

const f = (n: number) => (Math.round(n * 100) / 100).toString();

/** A heart traced from the classic parametric curve, scaled to a w by h box. */
function heart(w: number, h: number): string {
  const pts: string[] = [];
  const N = 72;
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    // x spans -16..16, y spans about -17..12; centre it and fit the box.
    pts.push(`${i ? 'L' : 'M'}${f((x / 32) * w)} ${f((-(y + 2.5) / 29.5) * h)}`);
  }
  return pts.join('') + 'Z';
}

function star(w: number, h: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 0.2 : 0.5;
    pts.push(`${i ? 'L' : 'M'}${f(Math.cos(a) * r * w)} ${f((Math.sin(a) * r + 0.04) * h)}`);
  }
  return pts.join('') + 'Z';
}

function roundRect(w: number, h: number, r: number): string {
  const x = -w / 2;
  const y = -h / 2;
  r = Math.min(r, w / 2, h / 2);
  if (r <= 0.01) return `M${f(x)} ${f(y)}H${f(x + w)}V${f(y + h)}H${f(x)}Z`;
  return (
    `M${f(x + r)} ${f(y)}H${f(x + w - r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + w)} ${f(y + r)}V${f(y + h - r)}` +
    `A${f(r)} ${f(r)} 0 0 1 ${f(x + w - r)} ${f(y + h)}H${f(x + r)}A${f(r)} ${f(r)} 0 0 1 ${f(x)} ${f(y + h - r)}` +
    `V${f(y + r)}A${f(r)} ${f(r)} 0 0 1 ${f(x + r)} ${f(y)}Z`
  );
}

/**
 * A drawn shape through its corners, w by h. With `smooth` above 0 the corners turn into curves through every point
 * (a closed Catmull-Rom curve, as Bezier pieces), 1 being fully rounded.
 */
export function penPath(points: { x: number; y: number }[], w: number, h: number, smooth: number): string {
  const P = points.map((p) => ({ x: p.x * w, y: p.y * h }));
  const n = P.length;
  if (n < 3) return '';
  if (smooth <= 0.001) return P.map((p, i) => `${i ? 'L' : 'M'}${f(p.x)} ${f(p.y)}`).join('') + 'Z';
  const k = smooth / 6;
  let d = `M${f(P[0]!.x)} ${f(P[0]!.y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n]!;
    const p1 = P[i]!;
    const p2 = P[(i + 1) % n]!;
    const p3 = P[(i + 2) % n]!;
    const c1 = { x: p1.x + (p2.x - p0.x) * k, y: p1.y + (p2.y - p0.y) * k };
    const c2 = { x: p2.x - (p3.x - p1.x) * k, y: p2.y - (p3.y - p1.y) * k };
    d += `C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(p2.x)} ${f(p2.y)}`;
  }
  return d + 'Z';
}

/**
 * The shape's path for a clip whose shorter side is S pixels. `far` is how far the open shapes (linear, mirror)
 * reach, so they cover the whole clip at any angle.
 */
export function maskPath(m: MaskState, S: number, far: number): string {
  const w = m.width * S;
  const h = m.height * S;
  switch (m.shape) {
    case 'linear':
      // Keeps what is above the line.
      return `M${f(-far)} ${f(-far)}H${f(far)}V0H${f(-far)}Z`;
    case 'mirror':
      return `M${f(-far)} ${f(-h / 2)}H${f(far)}V${f(h / 2)}H${f(-far)}Z`;
    case 'circle':
      return `M${f(-w / 2)} 0A${f(w / 2)} ${f(h / 2)} 0 1 0 ${f(w / 2)} 0A${f(w / 2)} ${f(h / 2)} 0 1 0 ${f(-w / 2)} 0Z`;
    case 'rect':
      return roundRect(w, h, (m.round * Math.min(w, h)) / 2);
    case 'heart':
      return heart(w, h);
    case 'star':
      return star(w, h);
    case 'pen':
      return penPath(m.points ?? [], w, h, m.round);
  }
}

/** How soft the edge is, as a blur radius in pixels, for a clip whose shorter side is S pixels. */
export const featherPx = (m: MaskState, S: number) => m.feather * S * 0.12;

type Canvas = OffscreenCanvas | HTMLCanvasElement;
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * Paints the mask's coverage (opaque where the clip shows) into ctx, for a clip drawn W by H pixels, with a margin
 * of `pad` pixels around it so a soft edge fades the same way at the clip's borders.
 */
export function paintMask(ctx: Ctx, m: MaskState, W: number, H: number, pad: number): void {
  const S = Math.min(W, H);
  const cx = pad + W / 2 + m.x * W;
  const cy = pad + H / 2 + m.y * H;
  const far = (W + H) * 2 + pad * 4;
  const blur = featherPx(m, S);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W + pad * 2, H + pad * 2);
  if (m.invert) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W + pad * 2, H + pad * 2);
    ctx.globalCompositeOperation = 'destination-out';
  }
  if (blur > 0.3) ctx.filter = `blur(${blur.toFixed(2)}px)`;
  ctx.translate(cx, cy);
  ctx.rotate((m.rotation * Math.PI) / 180);
  ctx.fillStyle = '#fff';
  ctx.fill(new Path2D(maskPath(m, S, far)));
  ctx.restore();
}

export type { Canvas };
