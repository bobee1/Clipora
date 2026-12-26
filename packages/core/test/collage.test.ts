import { describe, expect, it } from 'vitest';
import {
  COLLAGES,
  COLLAGE_MAX,
  DEFAULT_COLLAGE,
  addClip,
  buildCollage,
  cellIndexAt,
  collagesFor,
  createClip,
  createProject,
  layoutById,
  layoutGroup,
  removeLayout,
  mainTrack,
  swapLayout,
  updateLayout,
  valueAt,
  type CollageItem,
  type Project,
} from '../src';

const sizes: Record<string, { w: number; h: number }> = { a: { w: 1920, h: 1080 }, b: { w: 1080, h: 1920 }, c: { w: 1000, h: 1000 }, v: { w: 1280, h: 720 } };
const sizeOf = (id: string) => sizes[id] ?? null;
const pic = (id: string): CollageItem => ({ mediaId: id, kind: 'image', name: id });

/** Each cell's on-canvas box, the way the compositor works it out (scale 1 fits the canvas). */
function box(p: Project, id: string) {
  const c = p.clips.find((x) => x.id === id)!;
  const s = sizes[c.mediaId!]!;
  const pw = s.w * (c.crop?.w ?? 1);
  const ph = s.h * (c.crop?.h ?? 1);
  const s0 = Math.min(p.width / pw, p.height / ph);
  const k = valueAt(c.transform.scale, 0);
  const w = pw * s0 * k;
  const h = ph * s0 * k;
  const cx = (valueAt(c.transform.x, 0) + 0.5) * p.width;
  const cy = (valueAt(c.transform.y, 0) + 0.5) * p.height;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

describe('collage grids', () => {
  it('has grids for 2 to 9 pictures, each with unique ids', () => {
    for (let n = 2; n <= COLLAGE_MAX; n++) expect(collagesFor(n).length, `${n} pictures`).toBeGreaterThan(0);
    expect(new Set(COLLAGES.map((l) => l.id)).size).toBe(COLLAGES.length);
    expect(COLLAGES.length).toBeGreaterThanOrEqual(40);
  });
  it('every grid covers the frame exactly once', () => {
    const polyArea = (pts: { x: number; y: number }[]) => Math.abs(pts.reduce((a, q, i) => a + q.x * pts[(i + 1) % pts.length]!.y - pts[(i + 1) % pts.length]!.x * q.y, 0)) / 2;
    for (const l of COLLAGES) {
      if (l.cells.some((c) => c.poly)) {
        // Slanted cells: their corners tile the frame
        expect(l.cells.reduce((a, c) => a + polyArea(c.poly!), 0), l.id).toBeCloseTo(1, 6);
        continue;
      }
      const area = l.cells.reduce((a, c) => a + c.w * c.h, 0);
      expect(area, l.id).toBeCloseTo(1, 6);
      for (const c of l.cells) {
        expect(c.x, l.id).toBeGreaterThanOrEqual(-1e-9);
        expect(c.y, l.id).toBeGreaterThanOrEqual(-1e-9);
        expect(c.x + c.w, l.id).toBeLessThanOrEqual(1 + 1e-9);
        expect(c.y + c.h, l.id).toBeLessThanOrEqual(1 + 1e-9);
      }
      // no two cells overlap
      for (let i = 0; i < l.cells.length; i++)
        for (let j = i + 1; j < l.cells.length; j++) {
          const a = l.cells[i]!, b = l.cells[j]!;
          const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
          const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
          expect(ox > 1e-6 && oy > 1e-6, `${l.id} cells ${i} and ${j}`).toBe(false);
        }
    }
  });
  it('collage-only grids are found by the layout tools too', () => {
    expect(layoutById('hero5')?.cells.length).toBe(5);
    expect(layoutById('cols2')?.cells.length).toBe(2);
  });
});

describe('buildCollage', () => {
  const make = () => {
    const p = createProject('t', '16:9');
    const first = createClip('image', { mediaId: 'a', duration: 4 });
    addClip(p, first, { at: 0, trackId: mainTrack(p).id });
    return p;
  };
  it('adds the background at the end of the main track and the pictures above it, in their cells', () => {
    const p = make();
    const r = buildCollage(p, { ...DEFAULT_COLLAGE, layoutId: 'hero5', items: ['a', 'b', 'c', 'a', 'b'].map(pic), gap: 0, round: 0 }, sizeOf);
    if ('why' in r) throw new Error(r.why);
    const bg = p.clips.find((c) => c.id === r.background)!;
    expect(bg.kind).toBe('color');
    expect(bg.color).toBe('#ffffff');
    expect(bg.trackId).toBe(mainTrack(p).id);
    expect(bg.start).toBeCloseTo(4);
    expect(bg.duration).toBe(5);
    expect(r.pictures).toHaveLength(5);
    const def = layoutById('hero5')!;
    r.pictures.forEach((id, i) => {
      const c = p.clips.find((x) => x.id === id)!;
      expect(c.trackId).not.toBe(mainTrack(p).id);
      expect(c.start).toBeCloseTo(4);
      expect(c.duration).toBe(5);
      const b = box(p, id);
      const cell = def.cells[i]!;
      expect(b.x).toBeCloseTo(cell.x * p.width, 0);
      expect(b.y).toBeCloseTo(cell.y * p.height, 0);
      expect(b.w).toBeCloseTo(cell.w * p.width, 0);
      expect(b.h).toBeCloseTo(cell.h * p.height, 0);
    });
    // the pictures' tracks sit above the main track
    const mi = p.tracks.findIndex((t) => t.kind === 'main');
    for (const id of r.pictures) expect(p.tracks.findIndex((t) => t.id === p.clips.find((c) => c.id === id)!.trackId)).toBeLessThan(mi);
    expect(layoutGroup(p, r.group).map((c) => c.id)).toEqual(r.pictures);
  });
  it('leaves an even gap and rounds the corners when asked', () => {
    const p = make();
    const r = buildCollage(p, { ...DEFAULT_COLLAGE, layoutId: 'cols2', items: [pic('a'), pic('b')], gap: 0.05, round: 0.3 }, sizeOf);
    if ('why' in r) throw new Error(r.why);
    const g = 0.05 * 1080;
    const a = box(p, r.pictures[0]!), b = box(p, r.pictures[1]!);
    expect(a.x).toBeCloseTo(g, 0);
    expect(b.x - (a.x + a.w)).toBeCloseTo(g, 0);
    expect(1920 - (b.x + b.w)).toBeCloseTo(g, 0);
    expect(a.y).toBeCloseTo(g, 0);
    for (const id of r.pictures) expect(p.clips.find((c) => c.id === id)!.mask?.maskRound?.value).toBe(0.3);
  });
  it('pops the pictures in one after another, and they all end with the background', () => {
    const p = make();
    const r = buildCollage(p, { ...DEFAULT_COLLAGE, layoutId: 'grid4', items: ['a', 'b', 'c', 'a'].map(pic), stagger: 0.3, duration: 6 }, sizeOf);
    if ('why' in r) throw new Error(r.why);
    r.pictures.forEach((id, i) => {
      const c = p.clips.find((x) => x.id === id)!;
      expect(c.start).toBeCloseTo(4 + 0.3 * i);
      expect(c.start + c.duration).toBeCloseTo(10);
      expect(c.anim?.in?.id).toBe('zoom-in');
    });
  });
  it('keeps the sound of the first video only, and a short video ends when it ends', () => {
    const p = make();
    const items: CollageItem[] = [
      { mediaId: 'v', kind: 'video', name: 'one', duration: 3 },
      { mediaId: 'v', kind: 'video', name: 'two', duration: 10 },
    ];
    const r = buildCollage(p, { ...DEFAULT_COLLAGE, layoutId: 'rows2', items, duration: 5 }, sizeOf);
    if ('why' in r) throw new Error(r.why);
    const [one, two] = r.pictures.map((id) => p.clips.find((c) => c.id === id)!);
    expect(one!.muted).toBeFalsy();
    expect(two!.muted).toBe(true);
    expect(one!.duration).toBe(3);
    expect(two!.duration).toBe(5);
  });
  it('refuses a grid with more cells than pictures, and leaves nothing behind when a size is unknown', () => {
    const p = make();
    const before = JSON.stringify(p);
    expect(buildCollage(p, { ...DEFAULT_COLLAGE, layoutId: 'grid4', items: [pic('a')] }, sizeOf)).toEqual({ why: 'This grid needs 4 pictures.' });
    expect('why' in buildCollage(p, { ...DEFAULT_COLLAGE, layoutId: 'cols2', items: [pic('a'), pic('zz')] }, sizeOf)).toBe(true);
    expect(JSON.stringify(p)).toBe(before);
  });
  it('a collage grid still changes and swaps like a layout', () => {
    const p = make();
    const r = buildCollage(p, { ...DEFAULT_COLLAGE, layoutId: 'mosaic5', items: ['a', 'b', 'c', 'a', 'b'].map(pic), gap: 0 }, sizeOf);
    if ('why' in r) throw new Error(r.why);
    expect(updateLayout(p, r.group, { gap: 0.04 }, sizeOf)).toBe(true);
    expect(box(p, r.pictures[0]!).x).toBeCloseTo(0.04 * 1080, 0);
    expect(swapLayout(p, r.group, sizeOf)).toBe(true);
    expect(p.clips.find((c) => c.id === r.pictures[0])!.layout!.cell).toBe(1);
  });
  it('a slanted cell is cut along its corners, with an even gap to its neighbour', () => {
    const p = make();
    const r = buildCollage(p, { ...DEFAULT_COLLAGE, layoutId: 'slant2', items: [pic('a'), pic('c')], gap: 0.04, round: 0 }, sizeOf);
    if ('why' in r) throw new Error(r.why);
    const [L, R] = r.pictures.map((id) => p.clips.find((c) => c.id === id)!);
    expect(L!.mask?.shape).toBe('pen');
    expect(L!.mask?.points).toHaveLength(4);
    // The corners in canvas pixels, from the mask: centre of the clip's box plus points times the mask's size
    const corners = (c: typeof L) => {
      const b = box(p, c!.id);
      const S = Math.min(b.w, b.h);
      const mw = c!.mask!.maskWidth.value * S, mh = c!.mask!.maskHeight.value * S;
      return c!.mask!.points!.map((q) => ({ x: b.x + b.w / 2 + q.x * mw, y: b.y + b.h / 2 + q.y * mh }));
    };
    const a = corners(L), b = corners(R);
    const g = 0.04 * 1080;
    // the left cell's top-left corner sits a gap in from the frame's corner
    expect(a[0]!.x).toBeCloseTo(g, 0);
    expect(a[0]!.y).toBeCloseTo(g, 0);
    // the slanted sides run parallel, a gap apart (distance from the right cell's top-left corner to the left cell's slanted side)
    const [p1, p2] = [a[1]!, a[2]!];
    const dist = Math.abs((p2.x - p1.x) * (p1.y - b[0]!.y) - (p1.x - b[0]!.x) * (p2.y - p1.y)) / Math.hypot(p2.x - p1.x, p2.y - p1.y);
    expect(dist).toBeCloseTo(g, 0);
    // Corners rounds the slanted cells too
    expect(updateLayout(p, r.group, { round: 0.5 }, sizeOf)).toBe(true);
    expect(p.clips.find((c) => c.id === L!.id)!.mask?.maskRound?.value).toBe(0.5);
  });
  it('circle, heart and star cells cut that shape from the middle, as big as the cell allows', () => {
    for (const [id, shape] of [['circles3', 'circle'], ['hearts2', 'heart'], ['stars3', 'star']] as const) {
      const p = make();
      const n = layoutById(id)!.cells.length;
      const r = buildCollage(p, { ...DEFAULT_COLLAGE, layoutId: id, items: ['a', 'b', 'c'].slice(0, n).map(pic), gap: 0 }, sizeOf);
      if ('why' in r) throw new Error(r.why);
      for (const pid of r.pictures) {
        const c = p.clips.find((x) => x.id === pid)!;
        const b = box(p, pid);
        expect(c.mask?.shape, id).toBe(shape);
        expect(c.mask!.maskWidth.value * Math.min(b.w, b.h)).toBeCloseTo(Math.min(b.w, b.h), 0);
        expect(c.mask!.maskHeight.value).toBe(c.mask!.maskWidth.value);
      }
    }
  });
  it('taking a shaped collage out of its layout takes its shapes off too', () => {
    const p = make();
    const r = buildCollage(p, { ...DEFAULT_COLLAGE, layoutId: 'circles2', items: [pic('a'), pic('b')] }, sizeOf);
    if ('why' in r) throw new Error(r.why);
    expect(removeLayout(p, r.group)).toBe(true);
    for (const id of r.pictures) expect(p.clips.find((c) => c.id === id)!.mask).toBeUndefined();
  });
  it('a user mask on a clip in a plain layout stays when the spacing changes', () => {
    const p = make();
    const r = buildCollage(p, { ...DEFAULT_COLLAGE, layoutId: 'cols2', items: [pic('a'), pic('b')], round: 0 }, sizeOf);
    if ('why' in r) throw new Error(r.why);
    const c = p.clips.find((x) => x.id === r.pictures[0])!;
    c.mask = { shape: 'heart', invert: false, maskX: { value: 0 }, maskY: { value: 0 }, maskRotation: { value: 0 }, maskWidth: { value: 0.5 }, maskHeight: { value: 0.5 }, maskFeather: { value: 0 }, maskRound: { value: 0 } };
    updateLayout(p, r.group, { gap: 0.03 }, sizeOf);
    expect(p.clips.find((x) => x.id === r.pictures[0])!.mask?.shape).toBe('heart');
  });
  it('finds the cell under a point, slanted cells included', () => {
    expect(cellIndexAt(layoutById('slant2')!, 0.45, 0.1)).toBe(0);
    expect(cellIndexAt(layoutById('slant2')!, 0.45, 0.9)).toBe(1);
    expect(cellIndexAt(layoutById('cross4')!, 0.5, 0.1)).toBe(0);
    expect(cellIndexAt(layoutById('cross4')!, 0.9, 0.5)).toBe(1);
    expect(cellIndexAt(layoutById('hero5')!, 0.9, 0.9)).toBe(4);
    expect(cellIndexAt(layoutById('hero5')!, 1.2, 0.5)).toBe(-1);
  });
});
