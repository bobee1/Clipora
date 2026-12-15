import { describe, expect, it } from 'vitest';
import {
  applyRetouchPreset,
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
