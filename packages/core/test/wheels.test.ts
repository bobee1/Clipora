import { describe, expect, it } from 'vitest';
import { createClip, curvesLut, hasWheels, resetWheels, setWheel, wheelPush, wheelsAt, type Clip } from '../src';

const video = (): Clip => createClip('video', { duration: 4 });

describe('colour wheels', () => {
  it('a point at angle 0 pushes toward red, a third of the way round toward green, and the push keeps brightness', () => {
    const r = wheelPush({ x: 1, y: 0, l: 0 });
    expect(r[0]).toBeGreaterThan(0.5);
    expect(r[1]).toBeLessThan(0);
    expect(r[2]).toBeLessThan(0);
    const g = wheelPush({ x: Math.cos((2 * Math.PI) / 3), y: Math.sin((2 * Math.PI) / 3), l: 0 });
    expect(g[1]).toBeGreaterThan(0.5);
    expect(r[0] + r[1] + r[2]).toBeCloseTo(0, 9);
    expect(wheelPush({ x: 0, y: 0, l: 0.3 })).toEqual([0.3, 0.3, 0.3]);
  });

  it('lift moves the shadows and leaves white alone; gain moves the highlights and leaves black alone', () => {
    const lift = { lift: { x: 0, y: 0, l: 0.4 } };
    expect(wheelsAt(lift, 0, 0)).toBeCloseTo(0.2, 6);
    expect(wheelsAt(lift, 0, 1)).toBeCloseTo(1, 6);
    const gain = { gain: { x: 0, y: 0, l: -0.5 } };
    expect(wheelsAt(gain, 1, 0)).toBe(0);
    expect(wheelsAt(gain, 1, 1)).toBeCloseTo(0.5, 6);
  });

  it('gamma moves the midtones and keeps both ends; offset moves everything', () => {
    const g = { gamma: { x: 0, y: 0, l: 0.5 } };
    expect(wheelsAt(g, 2, 0)).toBe(0);
    expect(wheelsAt(g, 2, 1)).toBe(1);
    expect(wheelsAt(g, 2, 0.5)).toBeGreaterThan(0.6);
    const o = { offset: { x: 0, y: 0, l: -0.25 } };
    expect(wheelsAt(o, 0, 0.5)).toBeCloseTo(0.4, 6);
  });

  it('a warm gain lifts red and lowers blue in the highlights', () => {
    const w = { gain: { x: 0.5, y: 0.25, l: 0 } };
    expect(wheelsAt(w, 0, 0.8)).toBeGreaterThan(0.8);
    expect(wheelsAt(w, 2, 0.8)).toBeLessThan(0.8);
  });

  it('wheels are stored only while they change something, inside the circle, and fold into the curve table', () => {
    const c = video();
    expect(curvesLut(c)).toBeNull();
    setWheel(c, 'gain', { x: 3, y: 4, l: 2 });
    expect(c.wheels!.gain).toEqual({ x: 0.6, y: 0.8, l: 1 });
    expect(hasWheels(c)).toBe(true);
    const t = curvesLut(c)!;
    expect(t[128 * 4]).toBe(Math.round(wheelsAt(c.wheels, 0, 128 / 255) * 255));
    setWheel(c, 'gain', { x: 0, y: 0, l: 0 });
    expect(c.wheels).toBeUndefined();
    setWheel(c, 'lift', { x: 0, y: 0, l: 0.2 });
    c.curves = { master: [[0, 0], [1, 0.5]] };
    const both = curvesLut(c)!;
    expect(both[0]).toBe(Math.round(wheelsAt(c.wheels, 0, 0) * 0.5 * 255));
    resetWheels(c);
    expect(c.wheels).toBeUndefined();
  });
});
