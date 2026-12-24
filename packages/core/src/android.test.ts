import { describe, expect, it } from 'vitest';
import { chunkPlan } from './android';

describe('chunkPlan', () => {
  it('covers the file in order without gaps', () => {
    const p = chunkPlan(10, 4);
    expect(p).toEqual([
      [0, 4],
      [4, 8],
      [8, 10],
    ]);
  });
  it('makes one piece for a small file and one empty piece for an empty file', () => {
    expect(chunkPlan(3, 4)).toEqual([[0, 3]]);
    expect(chunkPlan(4, 4)).toEqual([[0, 4]]);
    expect(chunkPlan(0, 4)).toEqual([[0, 0]]);
  });
  it('handles a big export', () => {
    const size = 400 * 1024 * 1024 + 17;
    const p = chunkPlan(size, 3 * 1024 * 1024);
    expect(p.length).toBe(134);
    expect(p[0]![0]).toBe(0);
    expect(p.at(-1)![1]).toBe(size);
    for (let i = 1; i < p.length; i++) expect(p[i]![0]).toBe(p[i - 1]![1]);
  });
  it('refuses nonsense', () => {
    expect(() => chunkPlan(-1, 4)).toThrow();
    expect(() => chunkPlan(4, 0)).toThrow();
    expect(() => chunkPlan(NaN, 4)).toThrow();
  });
});
