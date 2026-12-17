import { describe, expect, it } from 'vitest';
import { clearArea, gridLines, safeZone, SAFE_ZONES, stillName, underCover, zoneFits } from '../src';

describe('preview guides', () => {
  it('draws thirds, centre or both', () => {
    expect(gridLines('off')).toEqual({ x: [], y: [] });
    expect(gridLines('thirds').x).toEqual([1 / 3, 2 / 3]);
    expect(gridLines('center')).toEqual({ x: [0.5], y: [0.5] });
    expect(gridLines('both').y).toHaveLength(3);
  });
  it('finds the clear part of each app zone', () => {
    const tt = clearArea(safeZone('tiktok')!);
    expect(tt.y).toBeCloseTo(0.075);
    expect(tt.y + tt.h).toBeCloseTo(0.8);
    expect(tt.x + tt.w).toBeCloseTo(0.87);
    expect(tt.x).toBe(0);
    for (const z of SAFE_ZONES) {
      const a = clearArea(z);
      expect(a.w).toBeGreaterThan(0.5);
      expect(a.h).toBeGreaterThan(0.5);
      expect(underCover(z, { x: a.x + 0.01, y: a.y + 0.01, w: a.w - 0.02, h: a.h - 0.02 })).toBe(false);
    }
    expect(clearArea(safeZone('broadcast')!)).toMatchObject({ x: 0.05, w: 0.9 });
  });
  it('says when a box sits under the app', () => {
    const z = safeZone('reels')!;
    expect(underCover(z, { x: 0.1, y: 0.85, w: 0.5, h: 0.05 })).toBe(true);
    expect(underCover(z, { x: 0.9, y: 0.6, w: 0.05, h: 0.05 })).toBe(true);
    expect(underCover(z, { x: 0.3, y: 0.4, w: 0.4, h: 0.2 })).toBe(false);
  });
  it('knows which frame shape a zone is for', () => {
    expect(zoneFits(safeZone('shorts')!, 1080, 1920)).toBe(true);
    expect(zoneFits(safeZone('shorts')!, 1920, 1080)).toBe(false);
    expect(zoneFits(safeZone('broadcast')!, 1920, 1080)).toBe(true);
    expect(safeZone('off')).toBeNull();
  });
  it('names a saved frame after the project and time', () => {
    expect(stillName('Trip', 72.25)).toBe('Trip 01-12.25.png');
    expect(stillName('a/b', 3725.5, 'jpg')).toBe('a b 01-02-05.50.jpg');
    expect(stillName('  ', 0)).toBe('Clipora 00-00.00.png');
    expect(stillName('P', 1.2)).toBe('P 00-01.20.png');
    expect(stillName('P', 0.29)).toBe('P 00-00.29.png');
  });
});
