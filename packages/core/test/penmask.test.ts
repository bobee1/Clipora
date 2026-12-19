import { describe, expect, it } from 'vitest';
import { createClip, insertPenPoint, maskAt, penFromPoints, removePenPoint, setMaskShape, setPenPoint } from '../src';

describe('pen mask', () => {
  it('a pen mask with no shape yet leaves the clip whole', () => {
    const c = createClip('image', { mediaId: 'p' });
    setMaskShape(c, 'pen');
    expect(c.mask?.shape).toBe('pen');
    expect(maskAt(c, 0)).toBeNull();
  });

  it('drawn corners become a mask whose box is the shape\'s bounds', () => {
    const c = createClip('image', { mediaId: 'p' });
    // A clip drawn 1000 by 500: a triangle to the right of its middle.
    expect(penFromPoints(c, [{ x: 100, y: -100 }, { x: 300, y: 0 }, { x: 100, y: 100 }], 1000, 500)).toBe(true);
    const m = maskAt(c, 0)!;
    expect(m.shape).toBe('pen');
    expect(m.x).toBeCloseTo(0.2, 6);
    expect(m.y).toBeCloseTo(0, 6);
    expect(m.width).toBeCloseTo(0.4, 6);
    expect(m.height).toBeCloseTo(0.4, 6);
    expect(m.points).toEqual([{ x: -0.5, y: -0.5 }, { x: 0.5, y: 0 }, { x: -0.5, y: 0.5 }]);
    expect(penFromPoints(c, [{ x: 0, y: 0 }, { x: 1, y: 1 }], 1000, 500)).toBe(false);
  });

  it('corners can be moved, added and taken out, keeping at least three', () => {
    const c = createClip('video', { mediaId: 'v' });
    penFromPoints(c, [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], 400, 400);
    expect(insertPenPoint(c, 2)).toBe(true);
    expect(c.mask!.points).toHaveLength(4);
    expect(c.mask!.points![3]).toEqual({ x: 0, y: 0 });
    expect(setPenPoint(c, 0, { x: -0.6, y: -0.6 })).toBe(true);
    expect(c.mask!.points![0]).toEqual({ x: -0.6, y: -0.6 });
    expect(removePenPoint(c, 3)).toBe(true);
    expect(removePenPoint(c, 0)).toBe(false);
    expect(c.mask!.points).toHaveLength(3);
  });
});
