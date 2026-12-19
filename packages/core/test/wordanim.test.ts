import { describe, expect, it } from 'vitest';
import { wordEntrance, wordIndexAt, wordSpans, type Clip } from '../src';

const cap = (content: string, duration: number, words?: { w: string; t0: number; t1: number }[]) =>
  ({ duration, text: { content } as Clip['text'], caption: { group: 'g', source: words ? 'auto' : 'file', words } }) as unknown as Clip;

describe('word spans', () => {
  it('match the timed words to their places in the text', () => {
    const s = wordSpans(cap('Hello my friend.', 2, [{ w: 'Hello', t0: 0, t1: 0.3 }, { w: 'my', t0: 0.4, t1: 0.5 }, { w: 'friend.', t0: 0.6, t1: 1 }]));
    expect(s).toEqual([
      { start: 0, end: 5, t0: 0, t1: 0.3 },
      { start: 6, end: 8, t0: 0.4, t1: 0.5 },
      { start: 9, end: 16, t0: 0.6, t1: 1 },
    ]);
  });
  it('spread untimed or edited words over the clip by length, across line breaks', () => {
    const s = wordSpans(cap('One two\nthree', 3));
    expect(s.map((x) => [x.start, x.end])).toEqual([[0, 3], [4, 7], [8, 13]]);
    expect(s[0]!.t0).toBe(0);
    expect(s[2]!.t0).toBeGreaterThan(s[1]!.t0);
    expect(s[2]!.t0).toBeLessThan(3);
    const edited = wordSpans(cap('Totally new words', 3, [{ w: 'Hello', t0: 0, t1: 0.3 }]));
    expect(edited.length).toBe(3);
  });
  it('the spoken word is the last one started', () => {
    const s = wordSpans(cap('a b c', 3, [{ w: 'a', t0: 0.5, t1: 0.6 }, { w: 'b', t0: 1, t1: 1.2 }, { w: 'c', t0: 2, t1: 2.2 }]));
    expect(wordIndexAt(s, 0.2)).toBe(-1);
    expect(wordIndexAt(s, 1.5)).toBe(1);
    expect(wordIndexAt(s, 9)).toBe(2);
  });
});

describe('entrances', () => {
  it('start small, low or faint and end at rest', () => {
    for (const st of ['pop', 'rise', 'fade', 'appear'] as const) expect(wordEntrance(st, 1)).toEqual({ scale: 1, dy: 0, alpha: 1 });
    expect(wordEntrance('pop', 0).scale).toBeLessThan(0.7);
    expect(Math.max(...[0.5, 0.6, 0.7, 0.8].map((p) => wordEntrance('pop', p).scale))).toBeGreaterThan(1);
    expect(wordEntrance('rise', 0).dy).toBeGreaterThan(0.3);
    expect(wordEntrance('fade', 0).alpha).toBe(0);
    expect(wordEntrance('appear', 0).alpha).toBe(1);
  });
});
