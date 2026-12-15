import { describe, expect, it } from 'vitest';
import {
  addClip,
  applyLayout,
  applyPip,
  createClip,
  createProject,
  layoutGroup,
  layoutOrder,
  removeLayout,
  setBorder,
  swapLayout,
  updateLayout,
  valueAt,
  type Clip,
  type Project,
} from '../src';

const sizes: Record<string, { w: number; h: number }> = { a: { w: 1920, h: 1080 }, b: { w: 1080, h: 1920 }, c: { w: 1000, h: 1000 } };
const sizeOf = (id: string) => sizes[id] ?? null;

/** The clip's on-canvas box in pixels, computed the way the compositor does. */
function box(p: Project, c: Clip) {
  const s = sizes[c.mediaId!]!;
  const pw = s.w * (c.crop?.w ?? 1);
  const ph = s.h * (c.crop?.h ?? 1);
  const s0 = Math.min(p.width / pw, p.height / ph);
  const k = valueAt(c.transform.scale, 0);
  const w = pw * s0 * k;
  const h = ph * s0 * k;
  const cx = p.width / 2 + valueAt(c.transform.x, 0) * p.width;
  const cy = p.height / 2 + valueAt(c.transform.y, 0) * p.height;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

function setup(): { p: Project; ids: string[] } {
  const p = createProject('t', '16:9');
  const a = createClip('video', { duration: 5, mediaId: 'a' });
  addClip(p, a, { at: 0 });
  const b = createClip('video', { duration: 5, mediaId: 'b' });
  addClip(p, b, { at: 0, toMain: false });
  const c = createClip('image', { duration: 5, mediaId: 'c' });
  addClip(p, c, { at: 0, toMain: false });
  return { p, ids: [a.id, b.id, c.id] };
}

describe('split screen layouts', () => {
  it('orders clips main first, then overlays upward', () => {
    const { p, ids } = setup();
    expect(layoutOrder(p, [ids[2]!, ids[1]!, ids[0]!]).map((c) => c.id)).toEqual(ids);
  });

  it('fills each cell exactly, with equal gaps', () => {
    const { p, ids } = setup();
    const placed = applyLayout(p, 'cols3', ids, { gap: 0.02, round: 0, fit: 'fill' }, sizeOf);
    expect(placed).toEqual(ids);
    const g = 0.02 * 1080;
    const cw = (1920 - 4 * g) / 3;
    ids.forEach((id, i) => {
      const c = p.clips.find((x) => x.id === id)!;
      const b = box(p, c);
      expect(b.x).toBeCloseTo(g + i * (cw + g), 3);
      expect(b.y).toBeCloseTo(g, 3);
      expect(b.w).toBeCloseTo(cw, 3);
      expect(b.h).toBeCloseTo(1080 - 2 * g, 3);
      expect(c.layout).toMatchObject({ id: 'cols3', cell: i, gap: 0.02 });
    });
    expect(layoutGroup(p, p.clips[0]!.layout!.group)).toHaveLength(3);
  });

  it('fit keeps the whole picture inside its cell', () => {
    const { p, ids } = setup();
    applyLayout(p, 'cols2', ids, { gap: 0, round: 0, fit: 'fit' }, sizeOf);
    const b = box(p, p.clips.find((c) => c.id === ids[1])!);
    expect(b.h).toBeCloseTo(1080, 3);
    expect(b.w).toBeCloseTo((1080 * 1080) / 1920, 3);
    expect(b.x + b.w / 2).toBeCloseTo(1440, 3);
    // Only two cells: the third clip is left alone.
    expect(p.clips.find((c) => c.id === ids[2])!.layout).toBeUndefined();
  });

  it('rounds corners, updates spacing, swaps cells and comes back out', () => {
    const { p, ids } = setup();
    applyLayout(p, 'rows3', ids, { gap: 0, round: 0.5, fit: 'fill' }, sizeOf);
    const a = p.clips.find((c) => c.id === ids[0])!;
    expect(a.mask?.shape).toBe('rect');
    expect(valueAt(a.mask!.maskRound, 0)).toBe(0.5);
    const group = a.layout!.group;
    updateLayout(p, group, { gap: 0.05 }, sizeOf);
    expect(box(p, a).y).toBeCloseTo(0.05 * 1080, 3);
    swapLayout(p, group, sizeOf);
    expect(layoutGroup(p, group).map((c) => c.id)).toEqual([ids[2], ids[0], ids[1]]);
    removeLayout(p, group);
    expect(a.layout).toBeUndefined();
    expect(a.crop).toBeUndefined();
    expect(a.mask).toBeUndefined();
    expect(valueAt(a.transform.scale, 0)).toBe(1);
  });
});

describe('picture in picture', () => {
  it('puts a clip in a corner at a set width', () => {
    const { p, ids } = setup();
    applyPip(p, ids[1]!, { spot: 'tr', size: 's', shape: 'rect' }, sizeOf);
    // A tall clip in a wide frame is held to 60% of the height.
    const b = box(p, p.clips.find((c) => c.id === ids[1])!);
    expect(b.h).toBeCloseTo(0.6 * 1080, 3);
    expect(b.x + b.w).toBeCloseTo(1920 - 0.04 * 1080, 3);
    expect(b.y).toBeCloseTo(0.04 * 1080, 3);
    applyPip(p, ids[0]!, { spot: 'bl', size: 'm', shape: 'round' }, sizeOf);
    const a = p.clips.find((c) => c.id === ids[0])!;
    const ba = box(p, a);
    expect(ba.w).toBeCloseTo(0.38 * 1920, 3);
    expect(ba.x).toBeCloseTo(0.04 * 1080, 3);
    expect(ba.y + ba.h).toBeCloseTo(1080 - 0.04 * 1080, 3);
    expect(a.mask?.shape).toBe('rect');
  });

  it('crops a circle square and undoes it for a rectangle', () => {
    const { p, ids } = setup();
    applyPip(p, ids[0]!, { spot: 'mc', size: 'l', shape: 'circle' }, sizeOf);
    const a = p.clips.find((c) => c.id === ids[0])!;
    const b = box(p, a);
    expect(b.w).toBeCloseTo(b.h, 3);
    expect(a.mask?.shape).toBe('circle');
    applyPip(p, ids[0]!, { spot: 'mc', size: 'l', shape: 'rect' }, sizeOf);
    expect(a.crop).toBeUndefined();
    expect(a.mask).toBeUndefined();
  });

  it('sets and clears a border', () => {
    const { p, ids } = setup();
    setBorder(p, ids[0]!, { color: '#ffffff', width: 12 });
    expect(p.clips.find((c) => c.id === ids[0])!.border).toEqual({ color: '#ffffff', width: 12 });
    setBorder(p, ids[0]!, { color: '#ffffff', width: 0 });
    expect(p.clips.find((c) => c.id === ids[0])!.border).toBeUndefined();
  });
});
