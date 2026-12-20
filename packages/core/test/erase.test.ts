import { describe, expect, it } from 'vitest';
import {
  addEraseStroke,
  clearErase,
  createClip,
  eraseKey,
  eraseMask,
  eraseOf,
  erasedUpToDate,
  growMask,
  maskBounds,
  processedUpToDate,
  sameErase,
  undoEraseStroke,
} from '../src/index';

describe('AI remove marks', () => {
  it('keeps strokes on photos and videos only, cleaned up', () => {
    const a = createClip('audio', { duration: 2 });
    expect(addEraseStroke(a, { pts: [0.5, 0.5], size: 0.1 })).toBe(false);
    const c = createClip('image', { duration: 3 });
    expect(addEraseStroke(c, { pts: [0.5, 0.5, NaN, 1], size: 2 })).toBe(true);
    expect(c.erase?.strokes[0]).toEqual({ pts: [0.5, 0.5], size: 0.3 });
    expect(addEraseStroke(c, { pts: [], size: 0.1 })).toBe(false);
    const long = { pts: Array.from({ length: 2000 }, (_, i) => (i % 2 ? 0.5 : i / 2000)), size: 0.05 };
    addEraseStroke(c, long);
    expect(c.erase!.strokes[1]!.pts.length).toBe(800);
    expect(undoEraseStroke(c)).toBe(true);
    expect(c.erase!.strokes.length).toBe(1);
    expect(clearErase(c)).toBe(true);
    expect(c.erase).toBeUndefined();
    // An eraser stroke with nothing marked does nothing.
    expect(addEraseStroke(c, { pts: [0.5, 0.5], size: 0.1, keep: true })).toBe(false);
  });

  it('draws the marks as a mask, with the eraser taking marks back', () => {
    const e = { strokes: [{ pts: [0.1, 0.5, 0.9, 0.5], size: 0.2 }] };
    const m = eraseMask(e, 100, 50);
    expect(m[25 * 100 + 50]).toBe(255);
    expect(m[25 * 100 + 5]).toBe(255); // the round end reaches back 5 pixels
    expect(m[25 * 100 + 1]).toBe(0);
    expect(m[5 * 100 + 50]).toBe(0); // 5 pixels wide each side of the line
    expect(m[21 * 100 + 50]).toBe(255);
    const b = maskBounds(m, 100, 50)!;
    expect(b.x).toBeLessThanOrEqual(6);
    expect(b.w).toBeGreaterThan(85);
    expect(b.y).toBeGreaterThanOrEqual(19);
    expect(b.h).toBeLessThanOrEqual(12);
    const e2 = { strokes: [...e.strokes, { pts: [0.5, 0.5], size: 0.2, keep: true as const }] };
    const m2 = eraseMask(e2, 100, 50);
    expect(m2[25 * 100 + 50]).toBe(0);
    expect(m2[25 * 100 + 20]).toBe(255);
    expect(eraseOf({ erase: e2 })).toBeTruthy();
    expect(eraseOf({ erase: { strokes: [{ pts: [0.5, 0.5], size: 0.1, keep: true }] } })).toBeNull();
  });

  it('grows a mask outward', () => {
    const m = new Uint8Array(100);
    m[55] = 255;
    const g = growMask(m, 10, 10, 2);
    expect(g[55]).toBe(255);
    expect(g[33]).toBe(255);
    expect(g[77]).toBe(255);
    expect(g[22]).toBe(0);
    expect(g[58]).toBe(0);
    expect(maskBounds(new Uint8Array(4), 2, 2)).toBeNull();
  });

  it('tells when a copy is up to date with its marks', () => {
    const p = createClip('image', { duration: 3 });
    expect(erasedUpToDate(p)).toBe(true);
    addEraseStroke(p, { pts: [0.5, 0.5], size: 0.1 });
    expect(erasedUpToDate(p)).toBe(false);
    p.erased = { mediaId: 'm1', erase: JSON.parse(JSON.stringify(p.erase)) };
    expect(erasedUpToDate(p)).toBe(true);
    addEraseStroke(p, { pts: [0.2, 0.2], size: 0.1 });
    expect(erasedUpToDate(p)).toBe(false);
    expect(sameErase(p.erase, p.erase)).toBe(true);
    expect(eraseKey(p.erase)).not.toBe(eraseKey(p.erased.erase));
    expect(eraseKey(undefined)).toBe('-');
    const v = createClip('video', { duration: 3 });
    expect(processedUpToDate(v)).toBe(true);
    addEraseStroke(v, { pts: [0.5, 0.5], size: 0.1 });
    expect(processedUpToDate(v)).toBe(false);
    v.processed = { mediaId: 'm', inPoint: 0, from: 0, to: 3, fps: 30, erase: JSON.parse(JSON.stringify(v.erase)) };
    expect(processedUpToDate(v)).toBe(true);
  });
});

import { eraseBox, eraseMotionAt, erasePath, moveMask, needsFollowing, setEraseFollow } from '../src/index';

describe('AI remove following a moving object', () => {
  it('turns follow on for video, and new marks need following again', () => {
    const p = createClip('image', { duration: 2 });
    expect(setEraseFollow(p, true)).toBe(false);
    const v = createClip('video', { duration: 4 });
    addEraseStroke(v, { pts: [0.5, 0.5], size: 0.1 }, 1.25);
    expect(v.erase?.at).toBe(1.25);
    expect(setEraseFollow(v, true)).toBe(true);
    expect(needsFollowing(v.erase)).toBe(true);
    v.erase!.path = erasePath([{ t: 2, dx: 0.2, dy: 0, s: 1 }, { t: 1, dx: 0, dy: 0, s: 1 }]);
    expect(v.erase!.path).toEqual([1, 0, 0, 1, 2, 0.2, 0, 1]);
    expect(needsFollowing(v.erase)).toBe(false);
    const before = eraseKey(v.erase);
    addEraseStroke(v, { pts: [0.6, 0.5], size: 0.1 }, 1.5);
    expect(v.erase!.follow).toBe(true);
    expect(v.erase!.path).toBeUndefined();
    expect(v.erase!.at).toBe(1.5);
    expect(eraseKey(v.erase)).not.toBe(before);
  });

  it('finds where the marks are between followed times', () => {
    const e = { strokes: [{ pts: [0.5, 0.5], size: 0.1 }], follow: true as const, path: erasePath([{ t: 1, dx: 0, dy: 0, s: 1 }, { t: 3, dx: 0.4, dy: -0.2, s: 2 }]) };
    expect(eraseMotionAt(e, 0)).toEqual({ dx: 0, dy: 0, s: 1 });
    const m = eraseMotionAt(e, 2);
    expect(m.dx).toBeCloseTo(0.2);
    expect(m.dy).toBeCloseTo(-0.1);
    expect(m.s).toBeCloseTo(1.5);
    expect(eraseMotionAt(e, 9).dx).toBeCloseTo(0.4);
    expect(eraseMotionAt({ ...e, follow: undefined }, 2)).toEqual({ dx: 0, dy: 0, s: 1 });
  });

  it('moves and scales the mask with the object', () => {
    const e = { strokes: [{ pts: [0.25, 0.5], size: 0.2 }] };
    const base = eraseMask(e, 100, 100);
    const box = eraseBox(e, 100, 100)!;
    expect(box.cx).toBeCloseTo(0.25, 1);
    const moved = moveMask(base, 100, 100, { x: box.cx * 100, y: box.cy * 100 }, { dx: 0.5, dy: 0, s: 1 });
    expect(moved[50 * 100 + 25]).toBe(0);
    expect(moved[50 * 100 + 75]).toBe(255);
    expect(moved[50 * 100 + 87]).toBe(0);
    const big = moveMask(base, 100, 100, { x: box.cx * 100, y: box.cy * 100 }, { dx: 0.5, dy: 0, s: 2 });
    expect(big[50 * 100 + 92]).toBe(255);
    expect(big[50 * 100 + 97]).toBe(0);
    expect(moveMask(base, 100, 100, { x: 25, y: 50 }, { dx: 0, dy: 0, s: 1 })).toBe(base);
  });

  it('moves the marks so far onto the object when a stroke is added on another frame', () => {
    const v = createClip('video', { duration: 4 });
    addEraseStroke(v, { pts: [0.2, 0.5], size: 0.1 }, 1);
    setEraseFollow(v, true);
    v.erase!.path = erasePath([{ t: 1, dx: 0, dy: 0, s: 1 }, { t: 2, dx: 0.3, dy: 0.1, s: 1 }]);
    addEraseStroke(v, { pts: [0.6, 0.6], size: 0.1 }, 2);
    expect(v.erase!.strokes[0]!.pts[0]).toBeCloseTo(0.5, 3);
    expect(v.erase!.strokes[0]!.pts[1]).toBeCloseTo(0.6, 3);
    expect(v.erase!.at).toBe(2);
    expect(v.erase!.path).toBeUndefined();
  });
});
