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
