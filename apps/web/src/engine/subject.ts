/**
 * Finds where the subject of a frame is, for auto reframe. People come first, from the remove-background matte when
 * a clip has one or from the person model; anything else is found from what moves and where the detail is.
 */
import type { ClipCrop } from '@clipora/core';
import { matteAt } from './mattes';
import { segment, type MatteFrame } from './segment';

export interface SubjectAt {
  x: number;
  y: number;
  by: 'person' | 'motion';
}

/** Long side of the small copy that motion and detail are read from. */
const SIDE = 128;
const FULL: ClipCrop = { x: 0, y: 0, w: 1, h: 1 };

/** Centre of the people in a matte, within the crop: across their middle, and halfway up toward the head. */
export function personIn(f: MatteFrame, crop: ClipCrop = FULL): { x: number; y: number; share: number } | null {
  const x0 = Math.floor(crop.x * f.w);
  const y0 = Math.floor(crop.y * f.h);
  const x1 = Math.max(x0 + 1, Math.ceil((crop.x + crop.w) * f.w));
  const y1 = Math.max(y0 + 1, Math.ceil((crop.y + crop.h) * f.h));
  let mass = 0;
  let sx = 0;
  let sy = 0;
  const rows = new Float64Array(y1 - y0);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const v = f.data[y * f.w + x]!;
      if (v < 128) continue;
      mass += v;
      sx += v * x;
      sy += v * y;
      rows[y - y0] += v;
    }
  }
  const area = (x1 - x0) * (y1 - y0) * 255;
  if (mass / area < 0.02) return null;
  let acc = 0;
  let top = y0;
  for (let i = 0; i < rows.length; i++) {
    acc += rows[i]!;
    if (acc >= mass * 0.03) {
      top = y0 + i;
      break;
    }
  }
  const cx = sx / mass;
  const cy = (sy / mass + top) / 2;
  return { x: (cx + 0.5 - x0) / (x1 - x0), y: (cy + 0.5 - y0) / (y1 - y0), share: mass / area };
}

/** Reads one clip's frames in order and says where its subject is in each. */
export class SubjectFinder {
  private prev: Float32Array | null = null;
  private canvas = document.createElement('canvas');
  private model = true;

  constructor(
    private mediaId: string | undefined,
    private crop: ClipCrop = FULL,
  ) {}

  async find(src: CanvasImageSource, w: number, h: number, matteIndex: number): Promise<SubjectAt> {
    let f = matteAt(this.mediaId, matteIndex);
    if (!f && this.model) {
      try {
        f = await segment(src, w, h);
      } catch {
        // The person model isn't available here: motion and detail still work.
        this.model = false;
      }
    }
    const luma = this.read(src, w, h);
    const person = f ? personIn(f, this.crop) : null;
    if (person) return { x: person.x, y: person.y, by: 'person' };
    return { ...this.motion(luma), by: 'motion' };
  }

  private read(src: CanvasImageSource, w: number, h: number): { data: Float32Array; w: number; h: number } {
    const c = this.crop;
    const cw = Math.max(1, w * c.w);
    const ch = Math.max(1, h * c.h);
    const s = SIDE / Math.max(cw, ch);
    const W = Math.max(2, Math.round(cw * s));
    const H = Math.max(2, Math.round(ch * s));
    this.canvas.width = W;
    this.canvas.height = H;
    const ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(src, c.x * w, c.y * h, cw, ch, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H).data;
    const data = new Float32Array(W * H);
    for (let i = 0; i < data.length; i++) data[i] = 0.299 * px[i * 4]! + 0.587 * px[i * 4 + 1]! + 0.114 * px[i * 4 + 2]!;
    return { data, w: W, h: H };
  }

  /** Where things move and where the detail is, leaning a little to the middle; the busiest tenth decides. */
  private motion(l: { data: Float32Array; w: number; h: number }): { x: number; y: number } {
    const { data, w, h } = l;
    const prev = this.prev && this.prev.length === data.length ? this.prev : null;
    this.prev = data;
    const weight = new Float32Array(data.length);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const g = Math.abs(data[i + 1]! - data[i - 1]!) + Math.abs(data[i + w]! - data[i - w]!);
        const m = prev ? Math.abs(data[i]! - prev[i]!) : 0;
        const u = x / w - 0.5;
        const v = y / h - 0.5;
        // Motion counts where there's something now, not where something was.
        weight[i] = (m * 4 * Math.min(1, g / 20) + g * 0.5) * Math.exp(-(u * u + v * v) / (2 * 0.32 * 0.32));
      }
    }
    const sorted = Float32Array.from(weight).sort();
    const cut = sorted[Math.floor(sorted.length * 0.9)]!;
    let mass = 0;
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < weight.length; i++) {
      const wt = weight[i]!;
      if (wt <= cut || wt <= 0) continue;
      mass += wt;
      sx += wt * (i % w);
      sy += wt * Math.floor(i / w);
    }
    if (mass <= 0) return { x: 0.5, y: 0.5 };
    return { x: (sx / mass + 0.5) / w, y: (sy / mass + 0.5) / h };
  }
}
