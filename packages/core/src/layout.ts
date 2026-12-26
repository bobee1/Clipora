/**
 * Layouts: split screens that place several clips side by side, and picture-in-picture spots for one overlay.
 * Both only set clips' existing properties (transform, crop, mask, border), so every clip stays editable afterwards.
 */
import { cropForRatio, isFullCrop } from './frame';
import { newMask } from './mask';
import { clipById, mainTrack } from './timeline';
import { uid } from './time';
import type { Clip, ClipBorder, Id, Project } from './types';

/** A cell in a split screen, as shares of the canvas (0 to 1), from the top left. */
export interface LayoutCell {
  x: number;
  y: number;
  w: number;
  h: number;
  /** A shape cut from the middle of the cell, as big as its shorter side allows. */
  shape?: 'circle' | 'heart' | 'star';
  /**
   * A slanted cell: its corners, in order, as shares of the canvas (x, y from the top left). x, y, w and h are then
   * the corners' bounds.
   */
  poly?: { x: number; y: number }[];
}

/** A slanted cell from its corners, with its bounds filled in. */
export function polyCell(pts: [number, number][]): LayoutCell {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, poly: pts.map(([px, py]) => ({ x: px, y: py })) };
}

/** The cell under a point of the frame (shares of the canvas), or -1. */
export function cellIndexAt(def: LayoutDef, x: number, y: number): number {
  for (let i = 0; i < def.cells.length; i++) {
    const c = def.cells[i]!;
    if (c.poly) {
      // Even-odd test against the corners
      let inside = false;
      const q = c.poly;
      for (let a = 0, b = q.length - 1; a < q.length; b = a++) {
        if (q[a]!.y > y !== q[b]!.y > y && x < ((q[b]!.x - q[a]!.x) * (y - q[a]!.y)) / (q[b]!.y - q[a]!.y) + q[a]!.x) inside = !inside;
      }
      if (inside) return i;
    } else if (x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h) return i;
  }
  return -1;
}

/** Shoves each side of a convex shape (corners in order) inward by d, so neighbours keep an even gap. */
function insetPoly(pts: { x: number; y: number }[], d: number): { x: number; y: number }[] {
  if (d <= 0) return pts;
  const n = pts.length;
  // The shape's turn, so "inward" is known whichever way the corners go round
  let area = 0;
  for (let i = 0; i < n; i++) area += pts[i]!.x * pts[(i + 1) % n]!.y - pts[(i + 1) % n]!.x * pts[i]!.y;
  const sgn = area > 0 ? 1 : -1;
  const lines = pts.map((a, i) => {
    const b = pts[(i + 1) % n]!;
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    // inward normal
    const nx = (-dy / len) * sgn, ny = (dx / len) * sgn;
    return { a: { x: a.x + nx * d, y: a.y + ny * d }, dx, dy };
  });
  return pts.map((p, i) => {
    const l1 = lines[(i - 1 + n) % n]!, l2 = lines[i]!;
    const den = l1.dx * l2.dy - l1.dy * l2.dx;
    if (Math.abs(den) < 1e-9) return l2.a;
    const t = ((l2.a.x - l1.a.x) * l2.dy - (l2.a.y - l1.a.y) * l2.dx) / den;
    return { x: l1.a.x + l1.dx * t, y: l1.a.y + l1.dy * t };
  });
}

/**
 * A slanted cell's corners in canvas pixels, with the gap taken off: half a gap round the frame's edges, then
 * every side moved in by half a gap, so the space is even between cells and at the edges.
 */
export function polyPx(p: { width: number; height: number }, cell: LayoutCell, gap: number): { x: number; y: number }[] {
  const g = gap * Math.min(p.width, p.height);
  const pts = (cell.poly ?? []).map((q) => ({ x: g / 2 + q.x * (p.width - g), y: g / 2 + q.y * (p.height - g) }));
  return insetPoly(pts, g / 2);
}

export interface LayoutDef {
  id: string;
  name: string;
  cells: LayoutCell[];
}

const cols = (n: number): LayoutCell[] => Array.from({ length: n }, (_, i) => ({ x: i / n, y: 0, w: 1 / n, h: 1 }));
const rows = (n: number): LayoutCell[] => Array.from({ length: n }, (_, i) => ({ x: 0, y: i / n, w: 1, h: 1 / n }));
const grid = (c: number, r: number): LayoutCell[] =>
  Array.from({ length: c * r }, (_, i) => ({ x: (i % c) / c, y: Math.floor(i / c) / r, w: 1 / c, h: 1 / r }));

export const LAYOUTS: LayoutDef[] = [
  { id: 'cols2', name: 'Side by side', cells: cols(2) },
  { id: 'rows2', name: 'Top and bottom', cells: rows(2) },
  { id: 'cols3', name: 'Three columns', cells: cols(3) },
  { id: 'rows3', name: 'Three rows', cells: rows(3) },
  { id: 'grid4', name: 'Four squares', cells: grid(2, 2) },
  {
    id: 'left1',
    name: 'One left, two right',
    cells: [
      { x: 0, y: 0, w: 0.5, h: 1 },
      { x: 0.5, y: 0, w: 0.5, h: 0.5 },
      { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
    ],
  },
  {
    id: 'right1',
    name: 'Two left, one right',
    cells: [
      { x: 0.5, y: 0, w: 0.5, h: 1 },
      { x: 0, y: 0, w: 0.5, h: 0.5 },
      { x: 0, y: 0.5, w: 0.5, h: 0.5 },
    ],
  },
  {
    id: 'top1',
    name: 'One top, two below',
    cells: [
      { x: 0, y: 0, w: 1, h: 0.5 },
      { x: 0, y: 0.5, w: 0.5, h: 0.5 },
      { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
    ],
  },
  {
    id: 'bottom1',
    name: 'Two top, one below',
    cells: [
      { x: 0, y: 0.5, w: 1, h: 0.5 },
      { x: 0, y: 0, w: 0.5, h: 0.5 },
      { x: 0.5, y: 0, w: 0.5, h: 0.5 },
    ],
  },
  {
    id: 'big3',
    name: 'One big, three small',
    cells: [
      { x: 0, y: 0, w: 2 / 3, h: 1 },
      { x: 2 / 3, y: 0, w: 1 / 3, h: 1 / 3 },
      { x: 2 / 3, y: 1 / 3, w: 1 / 3, h: 1 / 3 },
      { x: 2 / 3, y: 2 / 3, w: 1 / 3, h: 1 / 3 },
    ],
  },
  { id: 'grid6', name: 'Six squares', cells: grid(3, 2) },
  { id: 'grid9', name: 'Nine squares', cells: grid(3, 3) },
];

/** Grids only the collage offers (see collage.ts); a layout made from one still updates and swaps like any other. */
export const EXTRA_LAYOUTS: LayoutDef[] = [];

export const layoutById = (id: string | undefined): LayoutDef | undefined =>
  LAYOUTS.find((l) => l.id === id) ?? EXTRA_LAYOUTS.find((l) => l.id === id);

/** How the picture fills its cell: fill crops it to the cell's shape, fit shows all of it. */
export type LayoutFit = 'fill' | 'fit';

export interface LayoutOptions {
  /** Space between cells and at the edges, as a share of the canvas's short side (0 to 0.1). */
  gap: number;
  /** Corner rounding of each cell, 0 to 1. */
  round: number;
  fit: LayoutFit;
}

export const DEFAULT_LAYOUT: LayoutOptions = { gap: 0, round: 0, fit: 'fill' };

/** A pixel size for a media id, or null when unknown. */
export type SizeOf = (mediaId: string) => { w: number; h: number } | null;

export const canLayout = (c: Clip): boolean => c.kind === 'video' || c.kind === 'image';

/** A cell with the gap taken off, in canvas pixels. */
export function cellPx(p: { width: number; height: number }, cell: LayoutCell, gap: number): { x: number; y: number; w: number; h: number } {
  const g = gap * Math.min(p.width, p.height);
  // Half a gap inside each cell and half at the frame's edges gives equal spacing everywhere.
  const x = cell.x * (p.width - g) + g;
  const y = cell.y * (p.height - g) + g;
  const w = Math.max(1, cell.w * (p.width - g) - g);
  const h = Math.max(1, cell.h * (p.height - g) - g);
  return { x, y, w, h };
}

/** Takes keyframes off a transform value so the layout holds for the whole clip. */
function still(c: Clip, k: 'x' | 'y' | 'scale' | 'rotation', v: number): void {
  c.transform[k] = { value: v };
}

/** A rectangle mask covering the whole clip with rounded corners, for a box of w x h pixels. */
function roundMask(c: Clip, w: number, h: number, round: number): void {
  if (round <= 0) {
    if (c.mask && c.mask.shape === 'rect' && !c.mask.invert && c.layout) delete c.mask;
    return;
  }
  const S = Math.min(w, h);
  const m = newMask('rect');
  m.maskWidth = { value: w / S };
  m.maskHeight = { value: h / S };
  m.maskRound = { value: round };
  c.mask = m;
}

/** Places one clip in one cell. Returns false when the clip's size is unknown. */
function placeInCell(p: Project, c: Clip, cell: LayoutCell, opts: LayoutOptions, sizeOf: SizeOf): boolean {
  const src = c.mediaId ? sizeOf(c.mediaId) : null;
  if (!src || !src.w || !src.h) return false;
  const poly = cell.poly ? polyPx(p, cell, opts.gap) : null;
  let box = cellPx(p, cell, opts.gap);
  if (poly) {
    const xs = poly.map((q) => q.x), ys = poly.map((q) => q.y);
    box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(1, Math.max(...xs) - Math.min(...xs)), h: Math.max(1, Math.max(...ys) - Math.min(...ys)) };
  }
  if (opts.fit === 'fill') {
    const r = box.w / box.h;
    c.crop = { ...cropForRatio(r, src.w, src.h, c.crop), ratio: 'free' };
  } else if (c.crop && c.layout?.fit === 'fill') {
    // The crop came from an earlier fill: show the whole picture again.
    delete c.crop;
  }
  const pw = src.w * (c.crop?.w ?? 1);
  const ph = src.h * (c.crop?.h ?? 1);
  // The clip's box at scale 1 fits the canvas (see the compositor's baseSize).
  const s0 = Math.min(p.width / pw, p.height / ph);
  const scale = opts.fit === 'fill' ? box.w / (pw * s0) : Math.min(box.w / (pw * s0), box.h / (ph * s0));
  still(c, 'scale', scale);
  still(c, 'rotation', 0);
  still(c, 'x', (box.x + box.w / 2) / p.width - 0.5);
  still(c, 'y', (box.y + box.h / 2) / p.height - 0.5);
  const cw = pw * s0 * scale, ch = ph * s0 * scale;
  if (poly || cell.shape) shapeMask(c, cell, poly, box, cw, ch, opts.round);
  else {
    if (c.mask && c.layout && SHAPED.has(c.mask.shape) && layoutById(c.layout.id)?.cells.some((x) => x.poly || x.shape)) delete c.mask;
    roundMask(c, cw, ch, opts.round);
  }
  if (c.crop && isFullCrop(c.crop)) delete c.crop;
  return true;
}

/** Mask shapes a layout cuts; taken off again when the clip leaves its layout. */
const SHAPED = new Set(['pen', 'circle', 'heart', 'star']);

/**
 * Cuts a shaped or slanted cell from the clip, drawn cw by ch pixels and centred on the cell's box. A slanted cell
 * becomes a drawn (pen) shape through its corners, with Corners rounding them.
 */
function shapeMask(c: Clip, cell: LayoutCell, poly: { x: number; y: number }[] | null, box: { x: number; y: number; w: number; h: number }, cw: number, ch: number, round: number): void {
  const S = Math.min(cw, ch);
  const v = (n: number) => ({ value: Math.round(n * 10000) / 10000 });
  if (poly) {
    const m = newMask('pen');
    m.maskWidth = v(box.w / S);
    m.maskHeight = v(box.h / S);
    m.maskRound = v(round);
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    m.points = poly.map((q) => ({ x: Math.round(((q.x - cx) / box.w) * 10000) / 10000, y: Math.round(((q.y - cy) / box.h) * 10000) / 10000 }));
    c.mask = m;
    return;
  }
  const m = newMask(cell.shape!);
  const side = Math.min(box.w, box.h) / S;
  m.maskWidth = v(side);
  m.maskHeight = v(side);
  c.mask = m;
}

/** The clips a layout puts in order: as given, the main track's first, then by track from main upward, then by time. */
export function layoutOrder(p: Project, ids: Id[]): Clip[] {
  const mi = p.tracks.findIndex((t) => t.id === mainTrack(p).id);
  const rank = (c: Clip) => {
    const i = p.tracks.findIndex((t) => t.id === c.trackId);
    return i <= mi ? mi - i : 1000 + i;
  };
  return ids
    .map((id) => clipById(p, id))
    .filter((c): c is Clip => !!c && canLayout(c))
    .sort((a, b) => rank(a) - rank(b) || a.start - b.start);
}

/**
 * Puts the clips into a split screen, one per cell, in the order given. Clips beyond the last cell are left alone.
 * Returns the ids of the clips placed, in cell order.
 */
export function applyLayout(p: Project, layoutId: string, clips: Id[], opts: LayoutOptions, sizeOf: SizeOf): Id[] {
  const def = layoutById(layoutId);
  if (!def) return [];
  const group = uid('lay');
  const placed: Id[] = [];
  for (const id of clips) {
    if (placed.length >= def.cells.length) break;
    const c = clipById(p, id);
    if (!c || !canLayout(c)) continue;
    const cell = placed.length;
    // A picture-in-picture shape gives way to the layout's own corners.
    if (c.pip) {
      if (c.pip.shape !== 'rect' && c.mask && !c.mask.invert) delete c.mask;
      if (c.pip.shape === 'circle') delete c.crop;
      delete c.pip;
    }
    if (!placeInCell(p, c, def.cells[cell]!, opts, sizeOf)) continue;
    c.layout = { id: def.id, group, cell, gap: opts.gap, round: opts.round, fit: opts.fit };
    placed.push(c.id);
  }
  return placed;
}

/** The clips in a layout group, in cell order. */
export function layoutGroup(p: Project, group: string): Clip[] {
  return p.clips.filter((c) => c.layout?.group === group).sort((a, b) => a.layout!.cell - b.layout!.cell);
}

/** Changes a group's spacing, corners or fit, keeping each clip in its cell. */
export function updateLayout(p: Project, group: string, change: Partial<LayoutOptions>, sizeOf: SizeOf): boolean {
  const list = layoutGroup(p, group);
  const first = list[0]?.layout;
  const def = layoutById(first?.id);
  if (!first || !def) return false;
  const opts: LayoutOptions = { gap: first.gap, round: first.round, fit: first.fit, ...change };
  for (const c of list) {
    const cell = def.cells[c.layout!.cell];
    if (!cell) continue;
    if (placeInCell(p, c, cell, opts, sizeOf)) c.layout = { ...c.layout!, ...opts };
  }
  return true;
}

/** Moves every clip in a group one cell on (the last goes to the first cell). */
export function swapLayout(p: Project, group: string, sizeOf: SizeOf): boolean {
  const list = layoutGroup(p, group);
  const first = list[0]?.layout;
  const def = layoutById(first?.id);
  if (!first || !def || list.length < 2) return false;
  // Crops were made for the old cells; start from the whole picture so each fits its new cell's shape.
  const cells = list.map((c) => c.layout!.cell);
  list.forEach((c, i) => {
    if (c.layout!.fit === 'fill') delete c.crop;
    const cell = cells[(i + 1) % cells.length]!;
    if (placeInCell(p, c, def.cells[cell]!, first, sizeOf)) c.layout = { ...c.layout!, cell };
  });
  return true;
}

/** Takes clips out of their layout: full frame again, without the layout's crop and rounded corners. */
export function removeLayout(p: Project, group: string): boolean {
  const list = layoutGroup(p, group);
  for (const c of list) {
    if (c.layout!.fit === 'fill') delete c.crop;
    if ((c.layout!.round > 0 && c.mask?.shape === 'rect') || (c.mask && SHAPED.has(c.mask.shape) && layoutById(c.layout!.id)?.cells.some((x) => x.poly || x.shape))) delete c.mask;
    still(c, 'x', 0);
    still(c, 'y', 0);
    still(c, 'scale', 1);
    delete c.layout;
  }
  return list.length > 0;
}

// ---------- picture in picture ----------

/** A spot on a 3 x 3 grid: t, m, b for top, middle, bottom and l, c, r for left, centre, right. */
export type PipSpot = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br';
export const PIP_SPOTS: PipSpot[] = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];

export type PipShape = 'rect' | 'round' | 'circle';

/** Width of the picture as a share of the canvas's width, by size name. */
export const PIP_SIZES = { s: 0.28, m: 0.38, l: 0.5 } as const;
export type PipSize = keyof typeof PIP_SIZES;

export interface PipOptions {
  spot: PipSpot;
  size: PipSize;
  shape: PipShape;
  /** Space from the frame's edges, as a share of the short side. */
  margin?: number;
}

/**
 * Puts one clip in a corner, an edge or the middle at a set size and shape. Circles are cropped square first so they
 * stay round. Returns false when the clip can't be placed.
 */
export function applyPip(p: Project, id: Id, o: PipOptions, sizeOf: SizeOf): boolean {
  const c = clipById(p, id);
  if (!c || !canLayout(c) || !c.mediaId) return false;
  const src = sizeOf(c.mediaId);
  if (!src || !src.w || !src.h) return false;
  if (c.layout) delete c.layout;
  if (o.shape === 'circle') c.crop = { ...cropForRatio(1, src.w, src.h, c.crop), ratio: '1:1' };
  else if (c.crop?.ratio === '1:1' && c.pip?.shape === 'circle') delete c.crop;
  const pw = src.w * (c.crop?.w ?? 1);
  const ph = src.h * (c.crop?.h ?? 1);
  const s0 = Math.min(p.width / pw, p.height / ph);
  // Size by width, but never taller than 60% of the frame (tall clips in a wide frame).
  let w = PIP_SIZES[o.size] * p.width;
  let h = (w * ph) / pw;
  if (h > p.height * 0.6) {
    h = p.height * 0.6;
    w = (h * pw) / ph;
  }
  const scale = w / (pw * s0);
  const m = (o.margin ?? 0.04) * Math.min(p.width, p.height);
  const col = o.spot[1] === 'l' ? 0 : o.spot[1] === 'c' ? 1 : 2;
  const row = o.spot[0] === 't' ? 0 : o.spot[0] === 'm' ? 1 : 2;
  const cx = col === 0 ? m + w / 2 : col === 1 ? p.width / 2 : p.width - m - w / 2;
  const cy = row === 0 ? m + h / 2 : row === 1 ? p.height / 2 : p.height - m - h / 2;
  still(c, 'scale', scale);
  still(c, 'rotation', 0);
  still(c, 'x', cx / p.width - 0.5);
  still(c, 'y', cy / p.height - 0.5);
  if (o.shape === 'rect') {
    if (c.pip && c.pip.shape !== 'rect' && c.mask && !c.mask.invert) delete c.mask;
  } else {
    const S = Math.min(w, h);
    const mk = newMask(o.shape === 'circle' ? 'circle' : 'rect');
    mk.maskWidth = { value: o.shape === 'circle' ? 1 : w / S };
    mk.maskHeight = { value: o.shape === 'circle' ? 1 : h / S };
    if (o.shape === 'round') mk.maskRound = { value: 0.35 };
    c.mask = mk;
  }
  c.pip = { spot: o.spot, size: o.size, shape: o.shape };
  return true;
}

// ---------- border ----------

export const BORDER_COLORS = ['#ffffff', '#000000', '#ff4f73', '#ffd84a', '#3ccf91', '#2fb8ff', '#6c5ce7', '#ff9f43'];

/** Sets or removes a clip's border. Width is in project pixels (short side 1080); 0 removes it. */
export function setBorder(p: Project, id: Id, border: ClipBorder | null): boolean {
  const c = clipById(p, id);
  if (!c || !canLayout(c)) return false;
  if (!border || border.width <= 0) delete c.border;
  else c.border = { color: border.color, width: Math.min(60, Math.max(0, border.width)) };
  return true;
}
