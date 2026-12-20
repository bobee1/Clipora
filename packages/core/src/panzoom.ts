import type { Clip, Id, Project } from './types';

/**
 * Pan and zoom: a photo (or video) glides from a start view to an end view over its clip, like a camera moving
 * across a still picture. A view is the middle of what is shown, as fractions of the picture (after any crop), and
 * how far it is zoomed in: 1 shows the whole picture, 2 shows half its width and height. The clip's box on the
 * canvas stays the same; only the part of the picture inside it moves.
 */
export interface PanZoomView {
  x: number;
  y: number;
  zoom: number;
}

export type PanZoomEase = 'smooth' | 'steady';

export interface ClipPanZoom {
  from: PanZoomView;
  to: PanZoomView;
  /** Smooth starts and ends gently; steady moves at one speed. Absent is smooth. */
  ease?: PanZoomEase;
  /** The ready move it was made from, until either view is changed by hand. */
  move?: string;
  /**
   * Set on the halves of a split clip: the part of the move this clip shows, from 0 (the start view) to 1 (the end
   * view), so the move carries on across the cut without slowing there.
   */
  span?: [number, number];
}

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;

export interface PanZoomMove {
  id: string;
  name: string;
  from: PanZoomView;
  to: PanZoomView;
}

const C = { x: 0.5, y: 0.5 };
/** How far the ready moves zoom; the pans use this zoom so there is room to travel. */
export const MOVE_ZOOM = 1.3;

export const PANZOOM_MOVES: PanZoomMove[] = [
  { id: 'zoom-in', name: 'Zoom in', from: { ...C, zoom: 1 }, to: { ...C, zoom: MOVE_ZOOM } },
  { id: 'zoom-out', name: 'Zoom out', from: { ...C, zoom: MOVE_ZOOM }, to: { ...C, zoom: 1 } },
  { id: 'pan-left', name: 'Pan left', from: { x: 0.62, y: 0.5, zoom: MOVE_ZOOM }, to: { x: 0.38, y: 0.5, zoom: MOVE_ZOOM } },
  { id: 'pan-right', name: 'Pan right', from: { x: 0.38, y: 0.5, zoom: MOVE_ZOOM }, to: { x: 0.62, y: 0.5, zoom: MOVE_ZOOM } },
  { id: 'pan-up', name: 'Pan up', from: { x: 0.5, y: 0.62, zoom: MOVE_ZOOM }, to: { x: 0.5, y: 0.38, zoom: MOVE_ZOOM } },
  { id: 'pan-down', name: 'Pan down', from: { x: 0.5, y: 0.38, zoom: MOVE_ZOOM }, to: { x: 0.5, y: 0.62, zoom: MOVE_ZOOM } },
  { id: 'zoom-in-left', name: 'Zoom in, left', from: { ...C, zoom: 1 }, to: { x: 0.36, y: 0.45, zoom: 1.45 } },
  { id: 'zoom-in-right', name: 'Zoom in, right', from: { ...C, zoom: 1 }, to: { x: 0.64, y: 0.45, zoom: 1.45 } },
];

export const moveById = (id: string | undefined) => PANZOOM_MOVES.find((m) => m.id === id);

/** Keeps a view inside the picture: the zoom in range and the middle far enough from the edges. */
export function clampView(v: PanZoomView): PanZoomView {
  const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, isFinite(v.zoom) ? v.zoom : 1));
  const half = 0.5 / zoom;
  const c = (x: number) => Math.min(1 - half, Math.max(half, isFinite(x) ? x : 0.5));
  return { x: c(v.x), y: c(v.y), zoom };
}

/** True when the two views are the same whole picture, so the clip shows as without pan and zoom. */
export function panZoomIdle(pz: ClipPanZoom | undefined): boolean {
  if (!pz) return true;
  const a = clampView(pz.from);
  const b = clampView(pz.to);
  return a.zoom === 1 && b.zoom === 1;
}

function ease(kind: PanZoomEase | undefined, p: number): number {
  const q = Math.min(1, Math.max(0, p));
  return kind === 'steady' ? q : 0.5 - 0.5 * Math.cos(Math.PI * q);
}

/**
 * The view at progress p (0 at the clip's start, 1 at its end). The zoom changes by the same factor each moment,
 * so zooming from 1 to 2 looks as fast at the start as at the end, and the middle moves so that it stays on the
 * line between the two views' middles as seen.
 */
export function viewAt(pz: ClipPanZoom, p: number): PanZoomView {
  const a = clampView(pz.from);
  const b = clampView(pz.to);
  const e = ease(pz.ease, p);
  const zoom = a.zoom * Math.pow(b.zoom / a.zoom, e);
  return clampView({ x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, zoom });
}

/** The part of the picture shown for a view, as fractions: left, top, width and height. */
export function viewRect(v: PanZoomView): { x: number; y: number; w: number; h: number } {
  const c = clampView(v);
  const s = 1 / c.zoom;
  return { x: c.x - s / 2, y: c.y - s / 2, w: s, h: s };
}

/** The part of the clip's picture shown at clip-local time lt, or null when pan and zoom is off. */
export function panZoomRect(c: Pick<Clip, 'panZoom' | 'duration'>, lt: number): { x: number; y: number; w: number; h: number } | null {
  if (!c.panZoom || panZoomIdle(c.panZoom)) return null;
  const [a, b] = c.panZoom.span ?? [0, 1];
  const f = c.duration > 0 ? Math.min(1, Math.max(0, lt / c.duration)) : 0;
  return viewRect(viewAt(c.panZoom, a + (b - a) * f));
}

const canPan = (c: Clip) => c.kind === 'image' || c.kind === 'video';

/** Sets or clears a clip's pan and zoom; views are kept inside the picture. Returns false for a clip it can't go on. */
export function setPanZoom(c: Clip, pz: ClipPanZoom | null): boolean {
  if (!canPan(c)) return false;
  if (!pz) {
    delete c.panZoom;
    return true;
  }
  const out: ClipPanZoom = { from: clampView(pz.from), to: clampView(pz.to) };
  if (pz.ease === 'steady') out.ease = 'steady';
  if (pz.move && moveById(pz.move)) out.move = pz.move;
  c.panZoom = out;
  delete c.zoom3d;
  return true;
}

/** Puts one of the ready moves on a clip, keeping its ease. */
export function applyPanZoomMove(c: Clip, id: string): boolean {
  const m = moveById(id);
  if (!m) return false;
  return setPanZoom(c, { from: m.from, to: m.to, ease: c.panZoom?.ease, move: m.id });
}

/** Changes one of the two views by hand; the clip no longer counts as a ready move. */
export function setPanZoomView(c: Clip, which: 'from' | 'to', v: Partial<PanZoomView>): boolean {
  const cur = c.panZoom ?? { from: { x: 0.5, y: 0.5, zoom: 1 }, to: { x: 0.5, y: 0.5, zoom: 1 } };
  return setPanZoom(c, { ...cur, [which]: { ...cur[which], ...v }, move: undefined });
}

/** Swaps the start and end views, so the move runs the other way. */
export function swapPanZoom(c: Clip): boolean {
  if (!c.panZoom) return false;
  const back = PANZOOM_MOVES.find((m) => sameView(m.from, c.panZoom!.to) && sameView(m.to, c.panZoom!.from));
  return setPanZoom(c, { from: c.panZoom.to, to: c.panZoom.from, ease: c.panZoom.ease, move: back?.id });
}

function sameView(a: PanZoomView, b: PanZoomView): boolean {
  const x = clampView(a);
  const y = clampView(b);
  return Math.abs(x.x - y.x) < 1e-6 && Math.abs(x.y - y.y) < 1e-6 && Math.abs(x.zoom - y.zoom) < 1e-6;
}

/** The moves used one after another when every photo gets one, so neighbouring photos move differently. */
export const ROTATION = ['zoom-in', 'pan-right', 'zoom-out', 'pan-left', 'zoom-in-right', 'pan-up', 'zoom-in-left', 'pan-down'];

/**
 * Gives every photo in the project (or the listed clips) a ready move, in timeline order, each different from the
 * one before. Returns how many clips got one.
 */
export function panZoomAllPhotos(p: Project, ids?: Id[]): number {
  const photos = p.clips.filter((c) => c.kind === 'image' && (!ids || ids.includes(c.id))).sort((a, b) => a.start - b.start || a.trackId.localeCompare(b.trackId));
  photos.forEach((c, i) => applyPanZoomMove(c, ROTATION[i % ROTATION.length]!));
  return photos.length;
}
