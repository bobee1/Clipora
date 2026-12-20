import { describe, expect, it } from 'vitest';
import { hasMarks, markIn, markOut, markedPart, markedRange } from '../src';

describe('in and out marks on a file', () => {
  it('marks a part and gives the clip its start and length', () => {
    let m = markIn(undefined, 2, 12);
    m = markOut(m, 6.5, 12);
    expect(m).toEqual({ in: 2, out: 6.5 });
    expect(markedRange(m, 12)).toEqual({ start: 2, end: 6.5 });
    expect(markedPart('video', 12, m, 12)).toEqual({ inPoint: 2, duration: 4.5 });
    expect(markedPart('audio', 12, { out: 3 }, 12)).toEqual({ inPoint: 0, duration: 3 });
    expect(markedPart('image', 0, m, 5)).toEqual({ inPoint: 0, duration: 5 });
    expect(markedPart('video', 12, undefined, 12)).toEqual({ inPoint: 0, duration: 12 });
  });

  it('drops the other mark when they cross, and clears a mark at the very ends', () => {
    expect(markIn({ in: 1, out: 4 }, 5, 12)).toEqual({ in: 5 });
    expect(markOut({ in: 6, out: 9 }, 3, 12)).toEqual({ out: 3 });
    expect(markIn({ out: 8 }, 0, 12)).toEqual({ out: 8 });
    expect(markOut({ in: 2 }, 12, 12)).toEqual({ in: 2 });
    expect(hasMarks({})).toBe(false);
    expect(markIn(undefined, 20, 12).in).toBeCloseTo(11.9, 9);
    expect(markedRange({ in: 11.95 }, 12).end).toBe(12);
  });
});
