import { describe, expect, it } from 'vitest';
import { bubbleRect, containRect, coverRect, promptOffset, recordSize, recordingName } from '../src/record';

describe('recording', () => {
  it('keeps the source size, shrinks big screens and keeps both sides even', () => {
    expect(recordSize(1280, 720)).toEqual({ width: 1280, height: 720 });
    expect(recordSize(2560, 1440)).toEqual({ width: 1920, height: 1080 });
    expect(recordSize(3024, 1964)).toEqual({ width: 1920, height: 1246 });
    const s = recordSize(1001, 777);
    expect(s.width % 2).toBe(0);
    expect(s.height % 2).toBe(0);
    expect(recordSize(0, 0)).toEqual({ width: 1280, height: 720 });
    expect(recordSize(1080, 1920)).toEqual({ width: 1080, height: 1920 });
  });
  it('puts the camera bubble in the chosen corner, inside the frame', () => {
    const br = bubbleRect(1920, 1080, 'br');
    expect(br.w).toBe(281);
    expect(br.x + br.w).toBeLessThan(1920);
    expect(br.y + br.h).toBeLessThan(1080);
    expect(br.x).toBeGreaterThan(1500);
    const tl = bubbleRect(1920, 1080, 'tl');
    expect(tl.x).toBe(43);
    expect(tl.y).toBe(43);
    const tr = bubbleRect(1920, 1080, 'tr');
    expect(tr.y).toBe(43);
    expect(tr.x).toBe(br.x);
  });
  it('covers and fits a box', () => {
    const c = coverRect(1280, 720, { x: 0, y: 0, w: 100, h: 100 });
    expect(c.h).toBeCloseTo(100);
    expect(c.w).toBeCloseTo(177.78, 1);
    expect(c.x).toBeCloseTo(-38.89, 1);
    const f = containRect(1280, 720, { x: 0, y: 0, w: 100, h: 100 });
    expect(f.w).toBeCloseTo(100);
    expect(f.h).toBeCloseTo(56.25);
    expect(f.y).toBeCloseTo(21.875);
  });
  it('scrolls the teleprompter at a steady pace and stops at the end', () => {
    expect(promptOffset(0, 5, 32, 1000)).toBe(0);
    expect(promptOffset(2, 5, 32, 1000)).toBe(150);
    expect(promptOffset(2, 5, 64, 1000)).toBe(300);
    expect(promptOffset(100, 5, 32, 1000)).toBe(1000);
    expect(promptOffset(2, 50, 32, 1000)).toBe(300);
  });
  it('names recordings', () => {
    expect(recordingName('screen', 1)).toBe('Screen recording 1');
    expect(recordingName('both', 2)).toBe('Screen recording 2');
    expect(recordingName('camera', 3)).toBe('Camera recording 3');
  });
});
