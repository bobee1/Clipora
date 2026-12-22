import { describe, expect, it } from 'vitest';
import {
  applyPersonPreset,
  blendBodyLists,
  BODY_POINT_NAMES,
  BODY_SIZE,
  bodyBoxForFace,
  bodyForFace,
  clearPersonRetouch,
  clearRetouch,
  clipNeedsBody,
  clipNeedsFaces,
  clipRetouchActive,
  createClip,
  FACE_POINT_NAMES,
  FACE_SIZE,
  hasOwnRetouch,
  retouchFor,
  setPersonRetouch,
  setRetouch,
  trackPeople,
} from '../src';

/** A face centred at (x, y), w wide. */
function face(x: number, y: number, w = 0.1): Float32Array {
  const f = new Float32Array(FACE_SIZE);
  const put = (n: string, px: number, py: number) => f.set([px, py], FACE_POINT_NAMES.indexOf(n as never) * 2);
  for (const n of FACE_POINT_NAMES) put(n, x, y);
  put('cheekLeft', x - w / 2, y);
  put('cheekRight', x + w / 2, y);
  put('forehead', x, y - w * 0.7);
  put('chin', x, y + w * 0.6);
  return f;
}
/** A body standing with its nose at (x, y). */
function body(x: number, y: number): Float32Array {
  const b = new Float32Array(BODY_SIZE);
  const at: Record<string, [number, number]> = {
    nose: [x, y], earLeft: [x - 0.03, y], earRight: [x + 0.03, y], shoulderLeft: [x - 0.08, y + 0.12], shoulderRight: [x + 0.08, y + 0.12],
    elbowLeft: [x - 0.1, y + 0.25], elbowRight: [x + 0.1, y + 0.25], wristLeft: [x - 0.1, y + 0.36], wristRight: [x + 0.1, y + 0.36],
    hipLeft: [x - 0.06, y + 0.4], hipRight: [x + 0.06, y + 0.4], kneeLeft: [x - 0.06, y + 0.6], kneeRight: [x + 0.06, y + 0.6], ankleLeft: [x - 0.06, y + 0.8], ankleRight: [x + 0.06, y + 0.8],
  };
  BODY_POINT_NAMES.forEach((n, i) => b.set([...at[n]!, 1], i * 3));
  return b;
}

describe('several people', () => {
  it('numbers people from the left and keeps their numbers as they move and swap order in the list', () => {
    const frames: [number, Float32Array[]][] = [
      [0, [face(0.7, 0.3), face(0.2, 0.3)]],
      [1, [face(0.22, 0.31), face(0.68, 0.3)]],
      [2, [face(0.66, 0.3)]],
      [3, [face(0.25, 0.32), face(0.64, 0.3), face(0.45, 0.5)]],
    ];
    const ids = trackPeople(frames);
    expect(ids.get(0)).toEqual([2, 1]);
    expect(ids.get(1)).toEqual([1, 2]);
    expect(ids.get(2)).toEqual([2]);
    // Person 1 was missing for a frame and comes back with their number; the newcomer is person 3.
    expect(ids.get(3)).toEqual([1, 2, 3]);
  });
  it("gives a person their own amounts, copied from everyone's at first", () => {
    const c = createClip('image', { mediaId: 'p' });
    setRetouch(c, 'smooth', 40);
    setRetouch(c, 'slim', 20);
    expect(retouchFor(c, 2)).toEqual({ smooth: 40, slim: 20 });
    expect(setPersonRetouch(c, 2, 'slim', 60)).toBe(true);
    expect(retouchFor(c, 2)).toEqual({ smooth: 40, slim: 60 });
    expect(retouchFor(c, 1)).toEqual({ smooth: 40, slim: 20 });
    expect(retouchFor(c, null)).toEqual({ smooth: 40, slim: 20 });
    expect(hasOwnRetouch(c, 2)).toBe(true);
    // Everyone's changes don't reach a person with their own.
    setRetouch(c, 'smooth', 10);
    expect(retouchFor(c, 2).smooth).toBe(40);
    expect(clearPersonRetouch(c, 2)).toBe(true);
    expect(c.retouchPeople).toBeUndefined();
    expect(retouchFor(c, 2).smooth).toBe(10);
  });
  it('can leave one person as they are, or give them a look', () => {
    const c = createClip('image', { mediaId: 'p' });
    setRetouch(c, 'smooth', 40);
    applyPersonPreset(c, 1, null);
    expect(retouchFor(c, 1)).toEqual({});
    applyPersonPreset(c, 3, 'sculpt');
    expect(retouchFor(c, 3).jaw).toBe(35);
    expect(clipNeedsFaces(c)).toBe(true);
    clearRetouch(c);
    expect(c.retouchPeople).toBeUndefined();
    expect(clipRetouchActive(c)).toBe(false);
  });
  it("counts a person's own body amounts", () => {
    const c = createClip('video', { mediaId: 'v' });
    expect(clipNeedsBody(c)).toBe(false);
    setPersonRetouch(c, 1, 'waist', 50);
    expect(clipNeedsBody(c)).toBe(true);
    expect(clipRetouchActive(c)).toBe(true);
  });
  it('matches each face to the body whose head it is', () => {
    const bodies = [body(0.7, 0.3), body(0.2, 0.3)];
    expect(bodyForFace(face(0.2, 0.3), bodies)).toBe(1);
    expect(bodyForFace(face(0.7, 0.31), bodies)).toBe(0);
    expect(bodyForFace(face(0.45, 0.3), bodies)).toBe(-1);
  });
  it('looks for a body in a box round the face', () => {
    const b = bodyBoxForFace(face(0.5, 0.2, 0.05));
    expect(b.x).toBeCloseTo(0.34);
    expect(b.w).toBeCloseTo(0.32);
    expect(b.y).toBeCloseTo(0.2 - 0.035 - 0.065 * 0.9);
    expect(b.y + b.h).toBeCloseTo(0.2 + 0.03 + 0.065 * 7.5);
    // At the picture's edges it stops there.
    const edge = bodyBoxForFace(face(0.05, 0.5, 0.1));
    expect(edge.x).toBe(0);
    expect(edge.y + edge.h).toBe(1);
  });
  it('blends several bodies between frames, each with its own', () => {
    const out = blendBodyLists([body(0.2, 0.3), body(0.7, 0.3)], [body(0.72, 0.3), body(0.24, 0.3)], 0.5);
    const nose = (b: Float32Array) => b[0];
    expect(out.map(nose).map((x) => Number(x!.toFixed(3))).sort()).toEqual([0.22, 0.71]);
  });
});
