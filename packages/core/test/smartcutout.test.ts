import { describe, expect, it } from 'vitest';
import {
  addCutoutPoint,
  clearCutoutPoints,
  createClip,
  CUTOUT_POINTS_MAX,
  followPrompt,
  hasObjectTarget,
  MATTE_FPS,
  matteKey,
  matteSpot,
  objectFrameOrder,
  OBJECT_STEP,
  setCutout,
  setCutoutKeep,
  undoCutoutPoint,
} from '../src';

const video = () => {
  const c = createClip('video', { duration: 4, mediaId: 'm1' });
  setCutout(c, true);
  return c;
};

describe('smart cutout clicks', () => {
  it('switches between people and an object', () => {
    const c = video();
    expect(setCutoutKeep(c, 'object')).toBe(true);
    expect(c.cutout!.target).toEqual({ points: [], at: 0 });
    expect(hasObjectTarget(c)).toBe(false);
    expect(matteKey('m1', c.cutout)).toBe('m1');
    expect(setCutoutKeep(c, 'object')).toBe(false);
    expect(setCutoutKeep(c, 'people')).toBe(true);
    expect(c.cutout!.target).toBeUndefined();
  });

  it('keeps clicks on one frame, and a click on another frame starts again', () => {
    const c = video();
    setCutoutKeep(c, 'object');
    expect(addCutoutPoint(c, 0.4, 0.5, false, 1)).toBe(false); // the first click must say what to keep
    expect(addCutoutPoint(c, 0.4, 0.5, true, 1.01)).toBe(true);
    expect(c.cutout!.target!.at).toBeCloseTo(30 / MATTE_FPS, 6);
    expect(addCutoutPoint(c, 0.6, 0.2, false, 1.0)).toBe(true);
    expect(c.cutout!.target!.points).toEqual([
      { x: 0.4, y: 0.5, keep: true },
      { x: 0.6, y: 0.2, keep: false },
    ]);
    expect(addCutoutPoint(c, 0.1, 0.1, true, 2)).toBe(true);
    expect(c.cutout!.target!.points).toHaveLength(1);
    expect(c.cutout!.target!.at).toBe(2);
    expect(addCutoutPoint(c, 1.2, 0.1, true, 2)).toBe(false);
    for (let i = 0; i < 20; i++) addCutoutPoint(c, i / 40, 0.5, false, 2);
    expect(c.cutout!.target!.points).toHaveLength(CUTOUT_POINTS_MAX);
    expect(c.cutout!.target!.points[0]).toEqual({ x: 0.1, y: 0.1, keep: true });
    expect(undoCutoutPoint(c)).toBe(true);
    expect(c.cutout!.target!.points).toHaveLength(CUTOUT_POINTS_MAX - 1);
    expect(clearCutoutPoints(c)).toBe(true);
    expect(undoCutoutPoint(c)).toBe(false);
  });

  it('gives each object its own matte name, the same for the same clicks', () => {
    const a = video();
    const b = video();
    for (const c of [a, b]) {
      setCutoutKeep(c, 'object');
      addCutoutPoint(c, 0.3, 0.3, true, 0.5);
    }
    const k = matteKey('m1', a.cutout);
    expect(k).toMatch(/^m1~o[0-9a-z]+$/);
    expect(matteKey('m1', b.cutout)).toBe(k);
    addCutoutPoint(b, 0.5, 0.5, false, 0.5);
    expect(matteKey('m1', b.cutout)).not.toBe(k);
    undoCutoutPoint(b);
    expect(matteKey('m1', b.cutout)).toBe(k);
  });
});

describe('following an object through a video', () => {
  it('works out the clicked frame first, then forward, then back', () => {
    const { forward, back } = objectFrameOrder(10, 0, 20);
    expect(forward).toEqual([10, 13, 16, 19, 20]);
    expect(back).toEqual([7, 4, 1, 0]);
    expect(OBJECT_STEP).toBe(3);
    expect(objectFrameOrder(0, 0, 6)).toEqual({ forward: [0, 3, 6], back: [] });
    expect(objectFrameOrder(30, 0, 6).forward).toEqual([6]);
  });

  it('finds where a matte keeps something and grows a box round it', () => {
    const w = 20, h = 10;
    const d = new Uint8Array(w * h);
    for (let y = 2; y < 6; y++) for (let x = 4; x < 10; x++) d[y * w + x] = 255;
    const s = matteSpot(d, w, h)!;
    expect(s).toMatchObject({ x0: 0.2, y0: 0.2, x1: 0.5, y1: 0.6 });
    expect(s.cx).toBeCloseTo(0.35, 6);
    expect(s.cy).toBeCloseTo(0.4, 6);
    expect(s.area).toBeCloseTo(24 / 200, 6);
    const p = followPrompt(s, d, w, h);
    expect(p.point).toEqual([s.cx, s.cy]);
    expect(p.box[0]).toBeLessThan(0.2);
    expect(p.box[3]).toBeGreaterThan(0.6);
    expect(matteSpot(new Uint8Array(4), 2, 2)).toBeNull();
  });

  it('moves the click onto a ring-shaped object', () => {
    const w = 21, h = 21;
    const d = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const r = Math.hypot(x - 10, y - 10);
      if (r >= 6 && r <= 9) d[y * w + x] = 255;
    }
    const s = matteSpot(d, w, h)!;
    const p = followPrompt(s, d, w, h);
    const [u, v] = p.point;
    expect(d[Math.floor(v * h) * w + Math.floor(u * w)]).toBe(255);
  });
});
