import { describe, expect, it } from 'vitest';
import { needsProxy, proxyFps, proxyFrames, proxyFrameTime, proxySize, proxyStatus, PROXY_SIDE } from '../src';

const vid = (w: number, h: number, mb = 10, dur = 10, extra: object = {}) => ({ kind: 'video' as const, width: w, height: h, size: mb * 1e6, duration: dur, ...extra });

describe('proxy media', () => {
  it('picks heavy videos only', () => {
    expect(needsProxy(vid(1920, 1080))).toBe(true);
    expect(needsProxy(vid(1080, 1920))).toBe(true);
    expect(needsProxy(vid(3840, 2160))).toBe(true);
    expect(needsProxy(vid(1280, 720))).toBe(false);
    expect(needsProxy(vid(640, 360))).toBe(false);
    // a small picture at a very high data rate (30 MB in 10 s = 24 Mbit/s)
    expect(needsProxy(vid(1280, 720, 30, 10))).toBe(true);
    expect(needsProxy({ ...vid(1920, 1080), kind: 'image' })).toBe(false);
    expect(needsProxy(vid(1920, 1080, 10, 10, { derived: true }))).toBe(false);
  });
  it('keeps the shape at a small even size', () => {
    expect(proxySize(1920, 1080)).toEqual([960, 540]);
    expect(proxySize(3840, 2160)).toEqual([960, 540]);
    expect(proxySize(1080, 1920)).toEqual([540, 960]);
    const [w, h] = proxySize(2000, 1001);
    expect(w).toBe(PROXY_SIDE);
    expect(w % 2 + (h % 2)).toBe(0);
    expect(Math.abs(w / h - 2000 / 1001)).toBeLessThan(0.01);
    expect(proxySize(640, 360)).toEqual([640, 360]);
  });
  it('runs at most 30 frames a second', () => {
    expect(proxyFps(60)).toBe(30);
    expect(proxyFps(29.97)).toBe(30);
    expect(proxyFps(24)).toBe(24);
    expect(proxyFps(undefined)).toBe(30);
    expect(proxyFps(NaN)).toBe(30);
  });
  it('times each frame inside the source', () => {
    expect(proxyFrames(2, 30)).toBe(60);
    expect(proxyFrames(0, 30)).toBe(1);
    expect(proxyFrameTime(0, 30, 2)).toBeCloseTo(1 / 60);
    expect(proxyFrameTime(59, 30, 2)).toBeCloseTo(1.9833, 3);
    expect(proxyFrameTime(80, 30, 2)).toBeCloseTo(1.999);
  });
  it('counts what is ready and what is left', () => {
    const list = [
      { id: 'a', ...vid(1920, 1080) },
      { id: 'b', ...vid(640, 360) },
      { id: 'c', ...vid(3840, 2160) },
    ];
    expect(proxyStatus(list, (id) => id === 'a')).toEqual({ heavy: 2, ready: 1, todo: ['c'] });
  });
});
