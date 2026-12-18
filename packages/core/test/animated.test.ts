import { describe, expect, it } from 'vitest';
import {
  createClip,
  createProject,
  addClip,
  fitToLoops,
  frameAt,
  frameDelay,
  frameTimes,
  loopLength,
  mediaClipLength,
  picTime,
  splitClip,
  trimClip,
  clipById,
} from '../src';

describe('animated pictures', () => {
  it('reads frame lengths the way browsers do', () => {
    expect(frameDelay(0)).toBe(0.1);
    expect(frameDelay(0.01)).toBe(0.1);
    expect(frameDelay(0.04)).toBe(0.04);
    const { times, duration } = frameTimes([0.1, 0, 0.3]);
    expect(times).toEqual([0, 0.1, 0.2]);
    expect(duration).toBeCloseTo(0.5);
  });

  it('finds the frame showing at a time', () => {
    const times = [0, 0.1, 0.2, 0.5];
    expect(frameAt(times, 0)).toBe(0);
    expect(frameAt(times, 0.0999)).toBe(0);
    expect(frameAt(times, 0.1)).toBe(1);
    expect(frameAt(times, 0.49)).toBe(2);
    expect(frameAt(times, 9)).toBe(3);
    expect(frameAt([], 1)).toBe(0);
  });

  it('places whole loops near a still picture length', () => {
    expect(loopLength(1.2)).toBeCloseTo(3.6);
    expect(loopLength(1.5)).toBeCloseTo(4.5);
    expect(loopLength(3)).toBe(3);
    expect(loopLength(7.5)).toBe(7.5);
    expect(loopLength(0)).toBe(4);
    expect(mediaClipLength({ kind: 'image', duration: 0 })).toBe(4);
    expect(mediaClipLength({ kind: 'image', duration: 0, anim: { frames: 10, duration: 1 } })).toBe(4);
    expect(mediaClipLength({ kind: 'video', duration: 9 })).toBe(9);
  });

  it('loops, plays once, and changes speed', () => {
    const c = createClip('image', { duration: 5 });
    c.start = 2;
    expect(picTime(c, 2, 1)).toBe(0);
    expect(picTime(c, 3.25, 1)).toBeCloseTo(0.25);
    c.picPlay = { once: true };
    expect(picTime(c, 3.25, 1)).toBeCloseTo(1, 4);
    c.picPlay = { rate: 2 };
    expect(picTime(c, 2.75, 1)).toBeCloseTo(0.5);
    expect(fitToLoops(c, 1, 3)).toBeCloseTo(1.5);
  });

  it('carries on through a split and a trim', () => {
    const p = createProject();
    const c = createClip("image", { duration: 4 });
    addClip(p, c, { at: 0 });
    const right = splitClip(p, c.id, 1.5)!;
    expect(right.inPoint).toBeCloseTo(1.5);
    expect(picTime(right, 1.5, 1)).toBeCloseTo(picTime(c, 1.4999999, 1), 3);
    const left = clipById(p, c.id)!;
    trimClip(p, left.id, 'start', 0.5, () => undefined);
    expect(clipById(p, left.id)!.inPoint).toBeCloseTo(0.5);
  });
});
