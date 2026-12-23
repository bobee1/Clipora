import { describe, expect, it } from 'vitest';
import { balancedBreak, captionMaxChars, captionY, fitInFrame, isTall, safeArea } from '../src/textfit';
import { textWidth } from '../src/wordsplit';

describe('text that fits the frame', () => {
  it('knows tall frames and their safe area', () => {
    expect(isTall(1080, 1920)).toBe(true);
    expect(isTall(1080, 1350)).toBe(true);
    expect(isTall(1920, 1080)).toBe(false);
    expect(isTall(1080, 1080)).toBe(false);
    expect(safeArea(1080, 1920).bottom).toBe(0.2);
  });
  it('leaves a box that fits alone', () => {
    const f = fitInFrame({ w: 400, h: 100 }, { x: 0, y: 0 }, { w: 1080, h: 1920 });
    expect(f.changed).toBe(false);
    expect(f.f).toBe(1);
  });
  it('shrinks a box wider than the frame and keeps it inside', () => {
    const f = fitInFrame({ w: 1600, h: 100 }, { x: 0.2, y: 0 }, { w: 1080, h: 1920 });
    expect(f.changed).toBe(true);
    expect(1600 * f.f).toBeCloseTo(1080 * 0.86, 3);
    expect(f.x).toBeCloseTo(0, 6);
  });
  it('moves a caption up above the bottom bar of a tall frame', () => {
    const f = fitInFrame({ w: 600, h: 90 }, { x: 0, y: 0.34 }, { w: 1080, h: 1920 });
    expect(f.f).toBe(1);
    expect(f.y * 1920 + 45).toBeLessThanOrEqual(1920 / 2 - 0.2 * 1920 + 1e-6);
  });
  it('moves a box back in from an edge', () => {
    const f = fitInFrame({ w: 300, h: 100 }, { x: 0.45, y: -0.48 }, { w: 1920, h: 1080 });
    expect(f.x * 1920 + 150).toBeLessThanOrEqual(1920 / 2 - 0.05 * 1920 + 1e-6);
    expect(f.y * 1080 - 50).toBeGreaterThanOrEqual(-1080 / 2 + 0.05 * 1080 - 1e-6);
  });
  it('splits a line into two of even width at a word break', () => {
    expect(balancedBreak('This is a very good day for a walk')).toBe('This is a very good\nday for a walk');
    expect(balancedBreak('Hello')).toBe(null);
    expect(balancedBreak('one\ntwo')).toBe(null);
  });
  it('splits Chinese between words, with no space added', () => {
    const b = balancedBreak('我们今天去公园玩然后一起吃饭')!;
    expect(b.replace('\n', '')).toBe('我们今天去公园玩然后一起吃饭');
    const [a, c] = b.split('\n');
    expect(Math.abs(textWidth(a!) - textWidth(c!))).toBeLessThanOrEqual(6);
  });
  it('makes caption lines shorter in a tall frame and sits them above the app bars', () => {
    expect(captionMaxChars(1920, 1080)).toBe(32);
    expect(captionMaxChars(1080, 1920)).toBeLessThan(26);
    expect(captionMaxChars(1080, 1920)).toBeGreaterThanOrEqual(20);
    expect(captionY(1080, 1920)).toBeLessThan(0.3);
    expect(captionY(1920, 1080)).toBe(0.34);
  });
});
