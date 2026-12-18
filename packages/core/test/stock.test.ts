import { describe, expect, it } from 'vitest';
import { STOCK, STOCK_KINDS, hash01, loopPhase, searchStock, stockById, stockFrames } from '../src';

describe('stock library', () => {
  it('has clips of every kind with unique ids, and overlays say how they mix in', () => {
    expect(STOCK.length).toBe(16);
    expect(new Set(STOCK.map((s) => s.id)).size).toBe(STOCK.length);
    for (const k of STOCK_KINDS) expect(STOCK.some((s) => s.kind === k.id)).toBe(true);
    for (const s of STOCK) {
      if (s.kind === 'overlay') expect(['screen', 'overlay']).toContain(s.blend);
      else expect(s.blend).toBeUndefined();
      expect(stockFrames(s)).toBe(Math.round(s.duration * 30));
    }
    expect(stockById('snow')?.name).toBe('Snow');
    expect(stockById('nope')).toBeUndefined();
  });

  it('loops seamlessly in whole cycles', () => {
    for (const c of [1, 2, 3, 7]) {
      expect(loopPhase(0, 8, c)).toBe(0);
      expect(loopPhase(8, 8, c)).toBe(0);
      expect(loopPhase(4, 8, c)).toBeCloseTo((c / 2) % 1, 9);
    }
    expect(loopPhase(2, 8, 1)).toBeCloseTo(0.25, 9);
    // a cycle count that is not whole is rounded, so the end still meets the start
    expect(loopPhase(8, 8, 2.4)).toBe(0);
  });

  it('makes fixed random numbers, spread over 0 to 1', () => {
    const xs = Array.from({ length: 4000 }, (_, i) => hash01(i, 3));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(hash01(5, 3)).toBe(xs[5]);
    expect(hash01(5, 4)).not.toBe(xs[5]);
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean).toBeGreaterThan(0.47);
    expect(mean).toBeLessThan(0.53);
    const bins = new Array(10).fill(0);
    for (const x of xs) bins[Math.floor(x * 10)]++;
    expect(Math.min(...bins)).toBeGreaterThan(330);
  });

  it('finds clips by name, kind and feel', () => {
    expect(searchStock('snow').map((s) => s.id)).toEqual(['snow']);
    expect(searchStock('retro').map((s) => s.id).sort()).toEqual(['film-grain', 'neon-grid', 'vhs']);
    expect(searchStock('', 'overlay').length).toBe(7);
    expect(searchStock('warm', 'overlay').map((s) => s.id)).toEqual(['light-leak']);
    expect(searchStock('Backgrounds').length).toBe(8);
    expect(searchStock('zzz')).toEqual([]);
  });
});
