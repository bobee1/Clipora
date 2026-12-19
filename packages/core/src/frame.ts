import { clone } from './time';
import { clipById, mainTrack } from './timeline';
import type { Animated, Background, Clip, ClipCrop, Id, Project } from './types';

/** Ratio buttons in the crop window, as width:height of the kept picture. */
export const CROP_RATIOS: { id: string; label: string; r: number | null }[] = [
  { id: 'free', label: 'Free', r: null },
  { id: 'original', label: 'Original', r: null },
  { id: '16:9', label: '16:9', r: 16 / 9 },
  { id: '9:16', label: '9:16', r: 9 / 16 },
  { id: '1:1', label: '1:1', r: 1 },
  { id: '4:3', label: '4:3', r: 4 / 3 },
  { id: '3:4', label: '3:4', r: 3 / 4 },
  { id: '4:5', label: '4:5', r: 4 / 5 },
  { id: '21:9', label: '21:9', r: 21 / 9 },
  { id: '2:1', label: '2:1', r: 2 },
];

/** The smallest crop side, as a share of the source. */
export const MIN_CROP = 0.05;

export const FULL_CROP: ClipCrop = { x: 0, y: 0, w: 1, h: 1 };

/** True when the crop keeps the whole picture. */
export function isFullCrop(c: ClipCrop | undefined): boolean {
  return !c || (c.x < 1e-4 && c.y < 1e-4 && c.w > 1 - 1e-4 && c.h > 1 - 1e-4);
}

/** Pixel ratio (width / height) of a ratio button for a source of srcW x srcH, or null for Free. */
export function cropRatioValue(id: string | undefined, srcW: number, srcH: number): number | null {
  if (!id || id === 'free') return null;
  if (id === 'original') return srcW / srcH;
  return CROP_RATIOS.find((r) => r.id === id)?.r ?? null;
}

/** Keeps a crop inside the picture and no smaller than the minimum. */
export function clampCrop(c: ClipCrop): ClipCrop {
  const w = Math.min(1, Math.max(MIN_CROP, c.w));
  const h = Math.min(1, Math.max(MIN_CROP, c.h));
  const x = Math.min(1 - w, Math.max(0, c.x));
  const y = Math.min(1 - h, Math.max(0, c.y));
  return { ...c, x, y, w, h };
}

/**
 * The largest crop of pixel ratio `ratio` (width / height) for a srcW x srcH picture, centred on the current crop's
 * centre and kept inside the picture.
 */
export function cropForRatio(ratio: number, srcW: number, srcH: number, around: ClipCrop = FULL_CROP): ClipCrop {
  // In shares of the source: w * srcW / (h * srcH) = ratio.
  const k = (ratio * srcH) / srcW;
  let w = 1;
  let h = w / k;
  if (h > 1) {
    h = 1;
    w = k;
  }
  const cx = around.x + around.w / 2;
  const cy = around.y + around.h / 2;
  return clampCrop({ x: cx - w / 2, y: cy - h / 2, w, h });
}

/** The source size in pixels after the crop. */
export function croppedSize(clip: Pick<Clip, 'crop'>, w: number, h: number): { w: number; h: number } {
  const c = clip.crop;
  if (!c) return { w, h };
  return { w: w * c.w, h: h * c.h };
}

/** Sets a clip's crop; null or a full crop removes it. */
export function setCrop(p: Project, id: Id, crop: ClipCrop | null): boolean {
  const c = clipById(p, id);
  if (!c || (c.kind !== 'video' && c.kind !== 'image')) return false;
  if (!crop || (isFullCrop(crop) && (!crop.ratio || crop.ratio === 'free'))) delete c.crop;
  else c.crop = clampCrop(crop);
  return true;
}

const FLIPPABLE = new Set(['video', 'image', 'sticker', 'visualizer']);

/** Mirrors the clips left to right ('h') or turns them upside down ('v'). Toggles each clip. */
export function toggleFlip(p: Project, ids: Id[], axis: 'h' | 'v'): number {
  let n = 0;
  const key = axis === 'h' ? 'flipH' : 'flipV';
  for (const id of ids) {
    const c = clipById(p, id);
    if (!c || !FLIPPABLE.has(c.kind)) continue;
    if (c[key]) delete c[key];
    else c[key] = true;
    n++;
  }
  return n;
}

function turn(a: Animated, deg: number): Animated {
  const r = (v: number) => {
    let x = v + deg;
    // Keep plain turns in -180..180 so the slider reads well; keyed values keep their spin.
    if (!a.keys) x = ((((x + 180) % 360) + 360) % 360) - 180;
    return Math.round(x * 1000) / 1000;
  };
  return { value: r(a.value), ...(a.keys ? { keys: a.keys.map((k) => ({ ...k, v: k.v + deg })) } : {}) };
}

const TURNABLE = new Set(['video', 'image', 'sticker', 'text', 'color', 'visualizer']);

/** Turns the clips a quarter turn clockwise (or by `deg`), keyframes included. */
export function rotateClips(p: Project, ids: Id[], deg = 90): number {
  let n = 0;
  for (const id of ids) {
    const c = clipById(p, id);
    if (!c || !TURNABLE.has(c.kind)) continue;
    c.transform.rotation = turn(c.transform.rotation, deg);
    n++;
  }
  return n;
}

/** The background behind a main track clip. */
export function backgroundFor(p: Project, clip: Clip | undefined): Background {
  return clip?.background ?? p.background;
}

/** Sets one main track clip's background, or the project's when `id` is null. */
export function setBackground(p: Project, id: Id | null, bg: Background): boolean {
  if (!id) {
    p.background = clone(bg);
    return true;
  }
  const c = clipById(p, id);
  if (!c || c.trackId !== mainTrack(p).id) return false;
  c.background = clone(bg);
  return true;
}

/** Uses this background for the whole project: every clip that had its own now follows the project. */
export function applyBackgroundToAll(p: Project, bg: Background): void {
  p.background = clone(bg);
  for (const c of p.clips) delete c.background;
}

/** True when a picture in the media library is used as a background. */
export function backgroundUsesMedia(p: Project, mediaId: Id): boolean {
  if (p.background.kind === 'image' && p.background.mediaId === mediaId) return true;
  return p.clips.some((c) => c.background?.kind === 'image' && c.background.mediaId === mediaId);
}
