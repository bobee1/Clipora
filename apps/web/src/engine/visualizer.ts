import {
  barRects,
  holdLevels,
  litDots,
  normalizeVisualizer,
  ringSpokes,
  sourceTime,
  sourcesAt,
  spectrumLevels,
  speedAt,
  VIS_RATE,
  VIS_STEP,
  VIS_WINDOW,
  waveShape,
  type Clip,
  type ClipVisualizer,
  type Project,
} from '@clipora/core';
import type { Ctx2D } from '../stickers/draw';
import { clipSound, getMedia } from '../media/library';
import { clipGain } from './audio';

const hasAudio = (id: string) => !!getMedia(id)?.audio;

/**
 * The sound a visualizer hears around timeline time t: the clips it follows, each at its own volume and speed,
 * read at VIS_RATE and summed, VIS_WINDOW samples centred on t. Null when nothing it follows is playing.
 */
export function heardWindow(p: Project, v: ClipVisualizer, t: number): Float32Array | null {
  const clips = sourcesAt(p, v, t, hasAudio);
  let out: Float32Array | null = null;
  for (const c of clips) {
    const buf = clipSound(c);
    if (!buf) continue;
    const gain = clipGain(c, t - c.start);
    if (gain <= 0) continue;
    const rate = buf.sampleRate;
    const step = (speedAt(c, t) * rate) / VIS_RATE;
    const mid = sourceTime(c, t) * rate;
    const chans = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
    const len = buf.length;
    out ??= new Float32Array(VIS_WINDOW);
    const g = gain / chans.length;
    // Read between samples by a straight line, since the file's rate rarely matches VIS_RATE: rounding to the
    // nearest sample would add a hiss that lights the bars of every pitch.
    for (let i = 0; i < VIS_WINDOW; i++) {
      const x = mid + (i - VIS_WINDOW / 2) * step;
      const a = Math.floor(x);
      if (a < 0 || a + 1 >= len) continue;
      const f = x - a;
      let s = 0;
      for (const ch of chans) s += ch[a]! + (ch[a + 1]! - ch[a]!) * f;
      out[i] = out[i]! + s * g;
    }
  }
  return out;
}

// Levels of recent moments, so the fall-back's look into the past doesn't redo the same work every frame.
const cache = new Map<string, Float32Array>();
const CACHE_MAX = 600;

function sourceKey(p: Project, v: ClipVisualizer): string {
  const clips = v.source === 'all' ? p.clips : p.clips.filter((c) => c.id === v.source);
  // Anything that changes what is heard: where the clips sit, their volume, speed and media.
  return clips
    .filter((c) => c.kind === 'audio' || c.kind === 'video')
    .map((c) => `${c.id}:${c.start}:${c.duration}:${c.inPoint}:${c.speed}:${c.muted ? 1 : 0}:${c.mediaId}:${JSON.stringify(c.volume)}:${c.fadeIn}:${c.fadeOut}`)
    .join('|');
}

/** Band levels at time t, without the fall-back. */
export function levelsNow(p: Project, v: ClipVisualizer, t: number, key = sourceKey(p, v)): Float32Array {
  const id = `${key}#${v.bands}#${v.sensitivity}#${Math.round(t * 1000)}`;
  const hit = cache.get(id);
  if (hit) return hit;
  const win = heardWindow(p, v, t);
  const lv = win ? spectrumLevels(win, v.bands, VIS_RATE, v.sensitivity) : new Float32Array(v.bands);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(id, lv);
  return lv;
}

/** Band levels at time t with the fall-back after peaks, the same for the same t in preview and export. */
export function visualizerLevels(p: Project, v: ClipVisualizer, t: number): Float32Array {
  const key = sourceKey(p, v);
  // Past moments sit on a fixed grid, so playing and scrubbing to a time give the same picture.
  const grid = Math.floor(t / VIS_STEP + 1e-6);
  const past = [levelsNow(p, v, t, key)];
  const count = Math.round(v.smooth * 6);
  for (let j = 1; j <= count; j++) past.push(levelsNow(p, v, (grid - j) * VIS_STEP, key));
  return holdLevels(past, v.smooth);
}

function fillFor(ctx: Ctx2D, v: ClipVisualizer, w: number, h: number, vertical = false): string | CanvasGradient {
  if (!v.color2 || v.color2.toLowerCase() === v.color.toLowerCase()) return v.color;
  const g = vertical ? ctx.createLinearGradient(0, h / 2, 0, -h / 2) : ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  g.addColorStop(0, v.color);
  g.addColorStop(1, v.color2);
  return g;
}

function rounded(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  const c = ctx as CanvasRenderingContext2D;
  if (typeof c.roundRect === 'function') c.roundRect(x, y, w, h, rr);
  else c.rect(x, y, w, h);
}

/** Draws a visualizer clip centred on the origin, in a box w by h, at timeline time t. */
export function drawVisualizer(ctx: Ctx2D, p: Project, clip: Clip, t: number, w: number, h: number): void {
  const v = normalizeVisualizer(clip.visualizer);
  if (v.style === 'wave') {
    const win = heardWindow(p, v, t);
    const n = Math.max(32, v.bands * 4);
    drawShapes(ctx, v, null, win ? waveShape(win, n, v.sensitivity) : new Float32Array(n), w, h);
  } else drawShapes(ctx, v, visualizerLevels(p, v, t), null, w, h);
}

/**
 * Draws a visualizer's shapes centred on the origin from band levels (bars, mirror, dots, ring) or a wave (wave),
 * in a box w by h. Also used for the little moving tiles in the Audio panel.
 */
export function drawShapes(ctx: Ctx2D, v: ClipVisualizer, lv: Float32Array | null, wave: Float32Array | null, w: number, h: number): void {
  ctx.save();
  if (v.glow) {
    ctx.shadowColor = v.color;
    ctx.shadowBlur = Math.max(4, Math.min(w, h) * 0.06);
  }
  if (v.style === 'wave' && wave) {
    const n = wave.length;
    ctx.lineWidth = Math.max(2, h * 0.035);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = fillFor(ctx, v, w, h);
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (w * i) / (n - 1);
      const y = -wave[i]! * (h / 2 - ctx.lineWidth);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (!lv) {
    ctx.restore();
    return;
  }
  if (v.style === 'ring') {
    const { r, len } = ringSpokes(lv, w, h);
    const n = lv.length;
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.5, ((2 * Math.PI * r) / n) * 0.55);
    ctx.strokeStyle = fillFor(ctx, v, w, h, true);
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
      const c = Math.cos(a);
      const s = Math.sin(a);
      ctx.moveTo(c * r, s * r);
      ctx.lineTo(c * (r + len[i]!), s * (r + len[i]!));
    }
    ctx.stroke();
    ctx.lineWidth = Math.max(1, r * 0.05);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }
  ctx.fillStyle = fillFor(ctx, v, w, h);
  ctx.translate(-w / 2, -h / 2);
  if (v.style === 'dots') {
    const slot = w / lv.length;
    const d = Math.max(1.5, slot * 0.58);
    const rows = Math.max(3, Math.floor(h / (d * 1.55)));
    const pitch = h / rows;
    ctx.beginPath();
    for (let i = 0; i < lv.length; i++) {
      const lit = litDots(lv[i]!, rows);
      const cx = i * slot + slot / 2;
      for (let r = 0; r < lit; r++) {
        const cy = h - pitch * (r + 0.5);
        ctx.moveTo(cx + d / 2, cy);
        ctx.arc(cx, cy, d / 2, 0, Math.PI * 2);
      }
    }
    ctx.fill();
    ctx.restore();
    return;
  }
  ctx.beginPath();
  for (const r of barRects(lv, v.style, w, h)) rounded(ctx, r.x, r.y, r.w, r.h, r.w / 2);
  ctx.fill();
  ctx.restore();
}

/** The natural size of a visualizer, in project pixels: a wide strip, or a square for the ring. */
export function visualizerSize(p: Project, clip: Clip): { w: number; h: number } {
  const short = Math.min(p.width, p.height);
  if (clip.visualizer?.style === 'ring') return { w: short * 0.55, h: short * 0.55 };
  return { w: p.width * 0.8, h: short * 0.24 };
}
