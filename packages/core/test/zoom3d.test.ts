import { describe, expect, it } from 'vitest';
import {
  addClip,
  createClip,
  createProject,
  prepareDepth,
  depthSize,
  splitClip,
  zoom3dCamera,
  zoom3dForward,
  zoom3dOf,
  zoom3dSource,
  type ClipZoom3d,
} from '../src/index';

const push: ClipZoom3d = { move: 'push', strength: 1 };

describe('3D zoom', () => {
  it('only photos with a move and some strength have it', () => {
    expect(zoom3dOf({ kind: 'image', zoom3d: push })).toBeTruthy();
    expect(zoom3dOf({ kind: 'video', zoom3d: push })).toBeNull();
    expect(zoom3dOf({ kind: 'image', zoom3d: { move: 'push', strength: 0 } })).toBeNull();
    expect(zoom3dOf({ kind: 'image', zoom3d: { move: 'nope' as never, strength: 1 } })).toBeNull();
  });

  it('push in starts flat and ends with near parts larger than far ones', () => {
    const a = zoom3dCamera(push, 0);
    const b = zoom3dCamera(push, 1);
    expect(a.zoom).toBe(0);
    expect(b.zoom).toBeCloseTo(0.3, 9);
    const far = zoom3dForward(b, 0.8, 0.5, 0)[0] - 0.5;
    const near = zoom3dForward(b, 0.8, 0.5, 1)[0] - 0.5;
    expect(near).toBeGreaterThan(far * 1.25);
  });

  it('pull out is push in backwards, and smooth eases at both ends', () => {
    const pull: ClipZoom3d = { move: 'pull', strength: 1 };
    expect(zoom3dCamera(pull, 0).zoom).toBeCloseTo(zoom3dCamera(push, 1).zoom, 9);
    expect(zoom3dCamera(push, 0.1).zoom).toBeLessThan(0.3 * 0.1);
    expect(zoom3dCamera({ ...push, ease: 'steady' }, 0.1).zoom).toBeCloseTo(0.03, 9);
  });

  it('slides shift near parts more than far ones, the opposite way round at the end, and cover the frame', () => {
    const left: ClipZoom3d = { move: 'left', strength: 1 };
    const s = zoom3dCamera(left, 0);
    const e = zoom3dCamera(left, 1);
    expect(s.shiftX).toBeGreaterThan(0);
    expect(e.shiftX).toBeCloseTo(-s.shiftX, 9);
    // The frame's edge maps inside the picture at both depth extremes.
    for (const cam of [s, e]) for (const d of [0, 1]) {
      const [x0] = zoom3dSource(cam, 0, 0.5, d);
      const [x1] = zoom3dSource(cam, 1, 0.5, d);
      expect(x0).toBeGreaterThanOrEqual(0);
      expect(x1).toBeLessThanOrEqual(1);
    }
  });

  it('the source step undoes the forward step', () => {
    const cam = zoom3dCamera({ move: 'orbit', strength: 0.8 }, 0.3);
    for (const d of [0, 0.4, 1]) {
      const [px, py] = zoom3dForward(cam, 0.3, 0.7, d);
      const [x, y] = zoom3dSource(cam, px, py, d);
      expect(x).toBeCloseTo(0.3, 9);
      expect(y).toBeCloseTo(0.7, 9);
    }
  });

  it('a split clip carries the move on across the cut', () => {
    const p = createProject();
    const c = addClip(p, createClip('image', { mediaId: 'm', duration: 4 }), { at: 0 });
    c.zoom3d = { ...push };
    const right = splitClip(p, c.id, 1)!;
    expect(c.zoom3d.span).toEqual([0, 0.25]);
    expect(right.zoom3d!.span).toEqual([0.25, 1]);
    expect(zoom3dCamera(c.zoom3d, 1).zoom).toBeCloseTo(zoom3dCamera(push, 0.25).zoom, 9);
    expect(zoom3dCamera(right.zoom3d!, 0).zoom).toBeCloseTo(zoom3dCamera(push, 0.25).zoom, 9);
  });

  it('depth is spread over near edges and softened, at a kept size', () => {
    const w = 20, h = 10;
    const d = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 10; x < w; x++) d[y * w + x] = 255;
    const out = prepareDepth(d, w, h, 3, 1);
    expect(out[5 * w + 8]).toBeGreaterThan(200);
    expect(out[5 * w + 2]).toBe(0);
    expect(depthSize(4000, 3000)).toEqual({ w: 512, h: 384 });
    expect(depthSize(100, 50)).toEqual({ w: 100, h: 50 });
  });
});

import { applyPanZoomMove, setZoom3d, zoom3dAllPhotos } from '../src/index';

describe('3D zoom settings', () => {
  it('turns on for photos only, and takes the place of pan and zoom', () => {
    const v = createClip('video', { duration: 3 });
    expect(setZoom3d(v, { move: 'push' })).toBe(false);
    const c = createClip('image', { duration: 3 });
    applyPanZoomMove(c, 'zoom-in');
    expect(c.panZoom).toBeTruthy();
    expect(setZoom3d(c, { move: 'left', strength: 2 })).toBe(true);
    expect(c.zoom3d).toEqual({ move: 'left', strength: 1 });
    expect(c.panZoom).toBeUndefined();
    applyPanZoomMove(c, 'zoom-out');
    expect(c.zoom3d).toBeUndefined();
    setZoom3d(c, { move: 'orbit' });
    expect(c.zoom3d?.strength).toBe(0.6);
    setZoom3d(c, { ease: 'steady' });
    expect(c.zoom3d).toEqual({ move: 'orbit', strength: 0.6, ease: 'steady' });
    expect(setZoom3d(c, null)).toBe(true);
    expect(c.zoom3d).toBeUndefined();
  });

  it('gives every photo a different move from its neighbour', () => {
    const p = createProject();
    for (let i = 0; i < 4; i++) addClip(p, createClip('image', { duration: 2 }), { at: i * 2 });
    addClip(p, createClip('video', { duration: 2 }), { at: 8 });
    expect(zoom3dAllPhotos(p)).toBe(4);
    const moves = p.clips.filter((c) => c.kind === 'image').sort((a, b) => a.start - b.start).map((c) => c.zoom3d?.move);
    expect(moves).toEqual(['push', 'left', 'pull', 'right']);
    expect(p.clips.find((c) => c.kind === 'video')?.zoom3d).toBeUndefined();
  });
});
