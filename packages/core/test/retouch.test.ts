import { describe, expect, it } from 'vitest';
import {
  applyRetouchPreset,
  blendBodies,
  BODY_POINT_NAMES,
  BODY_SIZE,
  bodyGuideOf,
  bodyPoint,
  needsBody,
  RETOUCH_ITEMS,
  blendFaces,
  clearRetouch,
  faceIndex,
  FACE_SIZE,
  needsFaces,
  retouchActive,
  retouchPresetOf,
  setRetouch,
  type Clip,
} from '../src';

const clip = (kind: Clip['kind'] = 'video'): Clip => ({ id: 'c', kind, start: 0, duration: 4, inPoint: 0 }) as unknown as Clip;

describe('retouch', () => {
  it('sets, clamps and removes amounts', () => {
    const c = clip();
    expect(setRetouch(c, 'smooth', 140)).toBe(true);
    expect(c.retouch).toEqual({ smooth: 100 });
    expect(setRetouch(c, 'smooth', 100)).toBe(false);
    expect(setRetouch(c, 'bigEyes', 33.4)).toBe(true);
    expect(c.retouch).toEqual({ smooth: 100, bigEyes: 33 });
    expect(needsFaces(c.retouch)).toBe(true);
    setRetouch(c, 'bigEyes', 0);
    expect(needsFaces(c.retouch)).toBe(false);
    setRetouch(c, 'smooth', 0);
    expect(c.retouch).toBeUndefined();
    expect(retouchActive(c.retouch)).toBe(false);
  });

  it('only works on video and photos', () => {
    const t = clip('text');
    expect(setRetouch(t, 'smooth', 50)).toBe(false);
    expect(applyRetouchPreset(t, 'natural')).toBe(false);
    expect(t.retouch).toBeUndefined();
  });

  it('applies presets and recognises them', () => {
    const c = clip('image');
    expect(applyRetouchPreset(c, 'sculpt')).toBe(true);
    expect(retouchPresetOf(c.retouch)).toBe('sculpt');
    setRetouch(c, 'smooth', 31);
    expect(retouchPresetOf(c.retouch)).toBeNull();
    expect(clearRetouch(c)).toBe(true);
    expect(c.retouch).toBeUndefined();
  });

  it('blends faces between samples and keeps far-apart faces apart', () => {
    const face = (x: number) => {
      const f = new Float32Array(FACE_SIZE);
      for (let i = 0; i < FACE_SIZE; i += 2) {
        f[i] = x;
        f[i + 1] = 0.5;
      }
      return f;
    };
    const mid = blendFaces([face(0.4)], [face(0.5)], 0.5);
    expect(mid[0]![0]).toBeCloseTo(0.45, 5);
    const q = blendFaces([face(0.4)], [face(0.5)], 0.25);
    expect(q[0]![0]).toBeCloseTo(0.425, 5);
    const far = blendFaces([face(0.1)], [face(0.9)], 0.4);
    expect(far[0]![0]).toBeCloseTo(0.1, 5);
    expect(blendFaces([], [face(0.3)], 0.6)[0]![0]).toBeCloseTo(0.3, 5);
    expect(faceIndex(1.26, true)).toBe(13);
    expect(faceIndex(9, false)).toBe(0);
  });
});

describe('body retouch', () => {
  const body = (pts: Partial<Record<(typeof BODY_POINT_NAMES)[number], [number, number, number]>>) => {
    const b = new Float32Array(BODY_SIZE);
    BODY_POINT_NAMES.forEach((n, i) => b.set(pts[n] ?? [0, 0, 0], i * 3));
    return b;
  };
  const whole = body({ shoulderLeft: [0.4, 0.3, 1], shoulderRight: [0.6, 0.3, 1], hipLeft: [0.45, 0.6, 1], hipRight: [0.55, 0.6, 1], nose: [0.5, 0.2, 0.9] });

  it('has the four new body tools, all needing the body points', () => {
    const b = RETOUCH_ITEMS.filter((i) => i.group === 'body');
    expect(b.map((i) => i.key)).toEqual(['body', 'waist', 'shoulders', 'arms', 'head', 'legs']);
    expect(b.filter((i) => i.pose).map((i) => i.key)).toEqual(['waist', 'shoulders', 'arms', 'head']);
  });

  it('asks for the body for any body tool, and not for skin or face ones', () => {
    expect(needsBody({ smooth: 50, slim: 30 })).toBe(false);
    expect(needsBody({ waist: 10 })).toBe(true);
    expect(needsBody({ legs: 10 })).toBe(true);
    expect(needsBody(undefined)).toBe(false);
  });

  it('reads a point and whether it is seen', () => {
    expect(bodyPoint(whole, 'nose')).toEqual({ x: expect.closeTo(0.5), y: expect.closeTo(0.2), seen: true });
    expect(bodyPoint(whole, 'ankleLeft').seen).toBe(false);
  });

  it('guides slim body and longer legs from the shoulders and hips', () => {
    const g = bodyGuideOf(whole)!;
    expect(g.x).toBeCloseTo(0.5);
    expect(g.hipY).toBeCloseTo(0.6);
    expect(g.halfW).toBeCloseTo(0.2 * 0.75);
    expect(bodyGuideOf(body({ shoulderLeft: [0.4, 0.3, 1], shoulderRight: [0.6, 0.3, 1] }))).toBeNull();
  });

  it('blends two frames, keeping a point seen in only one where it was seen', () => {
    const a = body({ shoulderLeft: [0.4, 0.3, 1], hipLeft: [0.4, 0.6, 1] });
    const b = body({ shoulderLeft: [0.5, 0.3, 1], hipLeft: [0.9, 0.9, 0] });
    const m = blendBodies(a, b, 0.5)!;
    expect(bodyPoint(m, 'shoulderLeft').x).toBeCloseTo(0.45);
    expect(bodyPoint(m, 'hipLeft').x).toBeCloseTo(0.4);
    expect(blendBodies(null, b, 0.5)).toBe(b);
    expect(blendBodies(a, null, 0.5)).toBe(a);
  });

  it('has a one-tap Figure look for the body', () => {
    const c = { kind: 'image' } as Clip;
    expect(applyRetouchPreset(c, 'figure')).toBe(true);
    expect(c.retouch).toEqual({ body: 20, waist: 40, shoulders: 20, arms: 25, legs: 30 });
    expect(retouchPresetOf(c.retouch)).toBe('figure');
  });
});
