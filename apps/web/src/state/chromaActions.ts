/** Chroma key actions, and the colour picker that reads a colour off the preview. */
import { clipById, newChroma, rgbToHex, setChromaColor, type Clip, type Project } from '@clipora/core';
import { clipBox } from '../engine/compositor';
import { player } from '../engine/player';
import { getMedia } from '../media/library';
import { createStore, useStore } from './createStore';
import { edit, editor, getPlayhead } from './editor';

/** The clip whose key colour the next click on the preview sets, if any. */
export const picker = createStore<{ clipId: string | null }>({ clipId: null });
export const usePicker = <T,>(sel: (s: { clipId: string | null }) => T) => useStore(picker, sel);

export function startPicking(clipId: string): void {
  picker.set({ clipId });
}
export function stopPicking(): void {
  if (picker.get().clipId) picker.set({ clipId: null });
}

/** Turns the key on (green to start) and starts the picker, or turns it off. */
export function toggleChroma(clipId: string, on: boolean): void {
  edit((d) => {
    const c = clipById(d, clipId);
    if (!c) return;
    if (on) c.chroma = c.chroma ?? newChroma();
    else delete c.chroma;
  });
  if (on) startPicking(clipId);
  else stopPicking();
}

export function setKeyColor(clipId: string, hex: string): void {
  edit((d) => {
    const c = clipById(d, clipId);
    if (c) setChromaColor(c, hex);
  });
}

let sampler: CanvasRenderingContext2D | null = null;

/**
 * The clip's own colour under a point of the preview, in project pixels: read from the clip's picture before any
 * key, grade or mask, averaged over a few pixels so noise doesn't decide it. Null outside the clip.
 */
export function sampleClipColor(p: Project, clip: Clip, x: number, y: number): string | null {
  const pic = player.source.picture(clip, getPlayhead());
  const a = getMedia(clip.mediaId)?.asset;
  if (!pic || !pic.w || !pic.h) return null;
  const t = Math.min(Math.max(getPlayhead(), clip.start), clip.start + clip.duration - 1e-4);
  const b = clipBox(p, clip, t, a && a.width && a.height ? { w: a.width, h: a.height } : pic);
  const r = (-b.rotation * Math.PI) / 180;
  const dx = x - b.cx;
  const dy = y - b.cy;
  const u = (dx * Math.cos(r) - dy * Math.sin(r)) / b.w + 0.5;
  const v = (dx * Math.sin(r) + dy * Math.cos(r)) / b.h + 0.5;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  sampler ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!sampler) return null;
  const n = 5;
  sampler.canvas.width = n;
  sampler.canvas.height = n;
  const sx = Math.min(pic.w - n, Math.max(0, u * pic.w - n / 2));
  const sy = Math.min(pic.h - n, Math.max(0, v * pic.h - n / 2));
  try {
    sampler.clearRect(0, 0, n, n);
    sampler.drawImage(pic.el, sx, sy, n, n, 0, 0, n, n);
    const d = sampler.getImageData(0, 0, n, n).data;
    let rr = 0, gg = 0, bb = 0;
    for (let i = 0; i < d.length; i += 4) {
      rr += d[i]!;
      gg += d[i + 1]!;
      bb += d[i + 2]!;
    }
    const m = d.length / 4;
    return rgbToHex(rr / m, gg / m, bb / m);
  } catch {
    return null;
  }
}

/** Escape leaves the picker; a new selection or tab ends it too. */
editor.subscribe(() => {
  const id = picker.get().clipId;
  if (!id) return;
  const s = editor.get();
  if (s.selection.length !== 1 || s.selection[0] !== id || s.inspectorTab !== 'cutout') stopPicking();
});
