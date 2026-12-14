import { describe, expect, it } from 'vitest';
import {
  addClip,
  applyBackgroundToAll,
  backgroundFor,
  backgroundUsesMedia,
  clampCrop,
  createClip,
  createProject,
  cropForRatio,
  cropRatioValue,
  croppedSize,
  isFullCrop,
  rotateClips,
  setBackground,
  setCrop,
  splitClip,
  toggleFlip,
  valueAt,
  type Project,
} from '../src';

function setup(): { p: Project; v: string; s: string } {
  const p = createProject('t', '16:9');
  const v = createClip('video', { duration: 5, mediaId: 'm1' });
  addClip(p, v, { at: 0 });
  const s = createClip('sticker', { duration: 3 });
  addClip(p, s, { at: 0 });
  return { p, v: v.id, s: s.id };
}

describe('crop', () => {
  it('fits a ratio inside the picture, centred', () => {
    const c = cropForRatio(9 / 16, 1920, 1080);
    expect(c.h).toBeCloseTo(1);
    expect(c.w * 1920 / (c.h * 1080)).toBeCloseTo(9 / 16);
    expect(c.x + c.w / 2).toBeCloseTo(0.5);
    const sq = cropForRatio(1, 1080, 1920);
    expect(sq.w).toBeCloseTo(1);
    expect(sq.h * 1920).toBeCloseTo(1080);
  });
  it('keeps the crop inside the picture', () => {
    const c = clampCrop({ x: 0.8, y: -0.2, w: 0.5, h: 0.01 });
    expect(c.x + c.w).toBeCloseTo(1);
    expect(c.y).toBe(0);
    expect(c.h).toBeGreaterThan(0.04);
    const near = cropForRatio(1, 1920, 1080, { x: 0.9, y: 0, w: 0.1, h: 1 });
    expect(near.x + near.w).toBeCloseTo(1);
  });
  it('reads ratio buttons', () => {
    expect(cropRatioValue('free', 10, 5)).toBeNull();
    expect(cropRatioValue('original', 10, 5)).toBe(2);
    expect(cropRatioValue('4:5', 10, 5)).toBeCloseTo(0.8);
  });
  it('sets, removes and survives a split', () => {
    const { p, v, s } = setup();
    expect(setCrop(p, s, { x: 0, y: 0, w: 0.5, h: 0.5 })).toBe(false);
    setCrop(p, v, { x: 0.25, y: 0, w: 0.5, h: 1, ratio: 'free' });
    const c = p.clips.find((x) => x.id === v)!;
    expect(croppedSize(c, 1920, 1080)).toEqual({ w: 960, h: 1080 });
    const b = splitClip(p, v, 2)!;
    expect(p.clips.find((x) => x.id === b.id)!.crop?.w).toBe(0.5);
    setCrop(p, v, { x: 0, y: 0, w: 1, h: 1 });
    expect(c.crop).toBeUndefined();
    expect(isFullCrop(undefined)).toBe(true);
  });
});

describe('flip and rotate', () => {
  it('toggles mirror and flip', () => {
    const { p, v, s } = setup();
    expect(toggleFlip(p, [v, s], 'h')).toBe(2);
    expect(p.clips.every((c) => c.flipH)).toBe(true);
    toggleFlip(p, [v], 'h');
    toggleFlip(p, [v], 'v');
    const c = p.clips.find((x) => x.id === v)!;
    expect(c.flipH).toBeUndefined();
    expect(c.flipV).toBe(true);
  });
  it('turns a quarter turn, wrapping and moving keyframes', () => {
    const { p, v } = setup();
    const c = p.clips.find((x) => x.id === v)!;
    for (let i = 0; i < 3; i++) rotateClips(p, [v]);
    expect(c.transform.rotation.value).toBe(-90);
    rotateClips(p, [v]);
    expect(c.transform.rotation.value).toBe(0);
    c.transform.rotation = { value: 0, keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 2, v: 45, ease: 'linear' }] };
    rotateClips(p, [v]);
    expect(valueAt(c.transform.rotation, 2)).toBe(135);
  });
});

describe('background', () => {
  it('per clip, project, and apply to all', () => {
    const { p, v, s } = setup();
    const c = p.clips.find((x) => x.id === v)!;
    expect(setBackground(p, s, { kind: 'color', color: '#ff0000', blur: 24 })).toBe(false);
    setBackground(p, v, { kind: 'pattern', color: '#000', blur: 24, pattern: 'dots' });
    expect(backgroundFor(p, c).pattern).toBe('dots');
    expect(backgroundFor(p, undefined).kind).toBe('blur');
    const bg = { kind: 'image' as const, color: '#000', blur: 24, mediaId: 'pic' };
    applyBackgroundToAll(p, bg);
    expect(c.background).toBeUndefined();
    expect(backgroundFor(p, c).mediaId).toBe('pic');
    expect(backgroundUsesMedia(p, 'pic')).toBe(true);
    expect(backgroundUsesMedia(p, 'm1')).toBe(false);
  });
});
