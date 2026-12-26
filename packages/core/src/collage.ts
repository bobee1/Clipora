/**
 * Collage: several photos or clips in one frame, on a ready-made grid, over a coloured background. The pictures are
 * ordinary clips placed with a layout (layout.ts), so the Layout tab can still change the spacing, corners and
 * order afterwards, and the background is a colour clip on the main track that holds the collage's length.
 */
import { createClip } from './project';
import { EXTRA_LAYOUTS, LAYOUTS, applyLayout, polyCell, type LayoutCell, type LayoutDef, type LayoutFit, type SizeOf } from './layout';
import { addClip, mainTrack } from './timeline';
import { setAnimation } from './animation';
import type { Id, Project } from './types';

const span = (x: number, y: number, w: number, h: number): LayoutCell => ({ x, y, w, h });
const row = (y: number, h: number, n: number): LayoutCell[] => Array.from({ length: n }, (_, i) => span(i / n, y, 1 / n, h));
const col = (x: number, w: number, n: number): LayoutCell[] => Array.from({ length: n }, (_, i) => span(x, i / n, w, 1 / n));
const grid = (c: number, r: number, x = 0, y = 0, w = 1, h = 1): LayoutCell[] =>
  Array.from({ length: c * r }, (_, i) => span(x + ((i % c) * w) / c, y + (Math.floor(i / c) * h) / r, w / c, h / r));

/** The grids only the collage offers, beside the split-screen layouts. */
const MORE: LayoutDef[] = [
  { id: 'wide2', name: 'Wide and narrow', cells: [span(0, 0, 2 / 3, 1), span(2 / 3, 0, 1 / 3, 1)] },
  { id: 'tall2', name: 'Tall and short', cells: [span(0, 0, 1, 2 / 3), span(0, 2 / 3, 1, 1 / 3)] },
  { id: 'cols4', name: 'Four columns', cells: row(0, 1, 4) },
  { id: 'rows4', name: 'Four rows', cells: col(0, 1, 4) },
  { id: 'top3', name: 'One top, three below', cells: [span(0, 0, 1, 0.6), ...row(0.6, 0.4, 3)] },
  { id: 'mosaic5', name: 'Two over three', cells: [...row(0, 0.5, 2), ...row(0.5, 0.5, 3)] },
  { id: 'mosaic5b', name: 'Three over two', cells: [...row(0, 0.5, 3), ...row(0.5, 0.5, 2)] },
  { id: 'hero5', name: 'One big, four small', cells: [span(0, 0, 0.5, 1), ...grid(2, 2, 0.5, 0, 0.5, 1)] },
  { id: 'center5', name: 'One in the middle', cells: [span(0.25, 0, 0.5, 1), ...col(0, 0.25, 2), ...col(0.75, 0.25, 2)] },
  { id: 'grid6t', name: 'Six, two across', cells: grid(2, 3) },
  { id: 'hero6', name: 'One big, five small', cells: [span(0, 0, 2 / 3, 2 / 3), ...col(2 / 3, 1 / 3, 2).map((c) => ({ ...c, h: c.h * (2 / 3), y: c.y * (2 / 3) })), ...row(2 / 3, 1 / 3, 3)] },
  { id: 'hero7', name: 'One big, six small', cells: [span(0, 0, 0.5, 1), ...grid(2, 3, 0.5, 0, 0.5, 1)] },
  { id: 'mosaic7', name: 'Three over four', cells: [...row(0, 0.5, 3), ...row(0.5, 0.5, 4)] },
  { id: 'grid8', name: 'Eight, four across', cells: grid(4, 2) },
  { id: 'hero8', name: 'Two big, six small', cells: [span(0, 0, 0.5, 0.6), span(0.5, 0, 0.5, 0.6), ...row(0.6, 0.4, 6)] },
];

const shaped = (shape: NonNullable<LayoutCell['shape']>, cells: LayoutCell[]): LayoutCell[] => cells.map((c) => ({ ...c, shape }));
const P = polyCell;

/** Slanted cells and shaped ones (step 148). */
const SHAPES: LayoutDef[] = [
  { id: 'slant2', name: 'Slanted halves', cells: [P([[0, 0], [0.6, 0], [0.4, 1], [0, 1]]), P([[0.6, 0], [1, 0], [1, 1], [0.4, 1]])] },
  { id: 'slantrows2', name: 'Slanted top and bottom', cells: [P([[0, 0], [1, 0], [1, 0.4], [0, 0.6]]), P([[0, 0.6], [1, 0.4], [1, 1], [0, 1]])] },
  { id: 'slant3', name: 'Slanted thirds', cells: [P([[0, 0], [0.38, 0], [0.28, 1], [0, 1]]), P([[0.38, 0], [0.72, 0], [0.62, 1], [0.28, 1]]), P([[0.72, 0], [1, 0], [1, 1], [0.62, 1]])] },
  { id: 'slantrows3', name: 'Slanted rows', cells: [P([[0, 0], [1, 0], [1, 0.28], [0, 0.38]]), P([[0, 0.38], [1, 0.28], [1, 0.62], [0, 0.72]]), P([[0, 0.72], [1, 0.62], [1, 1], [0, 1]])] },
  { id: 'cross4', name: 'Corner to corner', cells: [P([[0, 0], [1, 0], [0.5, 0.5]]), P([[1, 0], [1, 1], [0.5, 0.5]]), P([[1, 1], [0, 1], [0.5, 0.5]]), P([[0, 1], [0, 0], [0.5, 0.5]])] },
  {
    id: 'slant4',
    name: 'Slanted quarters',
    cells: [P([[0, 0], [0.3, 0], [0.2, 1], [0, 1]]), P([[0.3, 0], [0.55, 0], [0.45, 1], [0.2, 1]]), P([[0.55, 0], [0.8, 0], [0.7, 1], [0.45, 1]]), P([[0.8, 0], [1, 0], [1, 1], [0.7, 1]])],
  },
  {
    id: 'diamond5',
    name: 'Diamond and corners',
    cells: [P([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]), P([[0, 0], [0.5, 0], [0, 0.5]]), P([[0.5, 0], [1, 0], [1, 0.5]]), P([[1, 0.5], [1, 1], [0.5, 1]]), P([[0, 0.5], [0.5, 1], [0, 1]])],
  },
  { id: 'circles2', name: 'Two circles', cells: shaped('circle', row(0, 1, 2)) },
  { id: 'circles3', name: 'Three circles', cells: shaped('circle', row(0, 1, 3)) },
  { id: 'circles4', name: 'Four circles', cells: shaped('circle', grid(2, 2)) },
  { id: 'circles6', name: 'Six circles', cells: shaped('circle', grid(3, 2)) },
  { id: 'hearts2', name: 'Two hearts', cells: shaped('heart', row(0, 1, 2)) },
  { id: 'hearts3', name: 'Three hearts', cells: shaped('heart', row(0, 1, 3)) },
  { id: 'stars3', name: 'Three stars', cells: shaped('star', row(0, 1, 3)) },
];
MORE.push(...SHAPES);
EXTRA_LAYOUTS.push(...MORE);

/** Every collage grid, fewest pictures first. */
export const COLLAGES: LayoutDef[] = [...LAYOUTS, ...MORE].sort((a, b) => a.cells.length - b.cells.length);

export const COLLAGE_MAX = 9;

/** The grids for exactly this many pictures. */
export function collagesFor(n: number): LayoutDef[] {
  return COLLAGES.filter((l) => l.cells.length === n);
}

export interface CollageItem {
  mediaId: Id;
  kind: 'video' | 'image';
  name: string;
  /** For a video, its length in seconds. */
  duration?: number;
}

export interface CollageOptions {
  layoutId: string;
  items: CollageItem[];
  /** Seconds the collage lasts. */
  duration: number;
  /** Space between and around the pictures, as a share of the short side (0 to 0.1). */
  gap: number;
  /** Corner rounding, 0 to 1. */
  round: number;
  fit: LayoutFit;
  /** The background's colour, as #rrggbb. */
  background: string;
  /** Seconds between one picture popping in and the next; 0 shows them all at once. */
  stagger: number;
}

export const DEFAULT_COLLAGE: Omit<CollageOptions, 'layoutId' | 'items'> = { duration: 5, gap: 0.02, round: 0.15, fit: 'fill', background: '#ffffff', stagger: 0 };

/** The end of the main track. */
function mainEndOf(p: Project): number {
  const main = mainTrack(p).id;
  return p.clips.filter((c) => c.trackId === main).reduce((e, c) => Math.max(e, c.start + c.duration), 0);
}

export type CollageResult = { group: string; background: Id; pictures: Id[]; at: number } | { why: string };

/**
 * Adds a collage at the end of the main track: the background there, and each picture on a track above it, placed
 * in its cell. Only the first video keeps its sound, so several don't play over each other.
 */
export function buildCollage(p: Project, o: CollageOptions, sizeOf: SizeOf): CollageResult {
  const def = COLLAGES.find((l) => l.id === o.layoutId);
  if (!def) return { why: 'Pick a grid.' };
  const items = o.items.slice(0, def.cells.length);
  if (items.length < def.cells.length) return { why: `This grid needs ${def.cells.length} pictures.` };
  const duration = Math.max(1, Math.min(60, o.duration));
  const at = mainEndOf(p);
  const bg = createClip('color', { name: 'Collage background', color: o.background, duration });
  addClip(p, bg, { at, trackId: mainTrack(p).id });
  const stagger = Math.max(0, Math.min(1, o.stagger));
  const ids: Id[] = [];
  let sound = false;
  items.forEach((it, i) => {
    const late = Math.min(stagger * i, duration - 0.5);
    const len = it.kind === 'video' && it.duration ? Math.min(duration - late, it.duration) : duration - late;
    const c = createClip(it.kind, { name: it.name, mediaId: it.mediaId, duration: Math.max(0.1, len) });
    if (it.kind === 'video') {
      if (sound) c.muted = true;
      sound = true;
    }
    if (stagger > 0) setAnimation(c, 'in', { id: 'zoom-in', duration: Math.min(0.5, Math.max(0.2, stagger)) });
    addClip(p, c, { at: bg.start + late, toMain: false });
    ids.push(c.id);
  });
  const placed = applyLayout(p, def.id, ids, { gap: Math.max(0, Math.min(0.1, o.gap)), round: Math.max(0, Math.min(1, o.round)), fit: o.fit }, sizeOf);
  if (placed.length !== ids.length) {
    // A picture whose size isn't known yet: take the collage back out
    const gone = new Set([...ids, bg.id]);
    p.clips = p.clips.filter((c) => !gone.has(c.id));
    p.tracks = p.tracks.filter((t) => t.kind === 'main' || p.clips.some((c) => c.trackId === t.id));
    return { why: 'Some of the pictures are still loading. Try again in a moment.' };
  }
  const group = p.clips.find((c) => c.id === placed[0])!.layout!.group;
  return { group, background: bg.id, pictures: placed, at: bg.start };
}
