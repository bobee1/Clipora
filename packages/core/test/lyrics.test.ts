import { describe, expect, it } from 'vitest';
import { createClip, karaokeAt, lyricLines, syllables, timeLyrics } from '../src/index';

describe('lyrics', () => {
  it('counts syllables roughly', () => {
    expect(syllables('love')).toBe(1);
    expect(syllables('Tonight,')).toBe(2);
    expect(syllables('beautiful')).toBe(3);
    expect(syllables('little')).toBe(2);
    expect(syllables('a')).toBe(1);
    expect(syllables('...')).toBe(1);
    expect(syllables('星星')).toBe(1);
  });

  it('keeps the sung lines of pasted lyrics', () => {
    expect(lyricLines('[Verse 1]\nHello  world\n\n(x2)\nAnd   again\n')).toEqual(['Hello world', 'And again']);
  });

  it('times lines from taps and shares a line out by syllables', () => {
    const cues = timeLyrics(['Shine on little star', 'Up above'], [2, 6], 20);
    expect(cues).toHaveLength(2);
    expect(cues[0]!.start).toBe(2);
    expect(cues[0]!.end).toBeCloseTo(5.88);
    // shine 1, on 1, lit-tle 2, star 1: "little" gets twice the time of "on".
    const w = cues[0]!.words!;
    expect(w.map((x) => x.w)).toEqual(['Shine', 'on', 'little', 'star']);
    expect((w[2]!.t1 - w[2]!.t0) / (w[1]!.t1 - w[1]!.t0)).toBeCloseTo(2);
    expect(w[0]!.t0).toBe(2);
    expect(w[3]!.t1).toBeLessThanOrEqual(5.88);
    // The last line lasts about as long as its syllables (3 x 0.3, at least 1.5 s).
    expect(cues[1]!.end).toBeCloseTo(7.5);
    // More lines than taps: only the tapped ones are timed; never past the end.
    expect(timeLyrics(['a', 'b', 'c'], [1, 2], 2.5).map((c) => c.text)).toEqual(['a', 'b']);
    expect(timeLyrics(['a b c d e f g h'], [1], 2.5)[0]!.end).toBe(2.5);
  });

  it('fills a caption word by word as it is sung', () => {
    const c = createClip('text', { duration: 4 });
    c.text!.content = 'Shine on star';
    c.caption = { group: 'g', source: 'auto', words: [{ w: 'Shine', t0: 0.5, t1: 1.5 }, { w: 'on', t0: 1.6, t1: 2 }, { w: 'star', t0: 2.2, t1: 3.2 }] };
    expect(karaokeAt(c, 0.2)).toEqual({ from: 0, to: 0, frac: 0 });
    expect(karaokeAt(c, 1)).toEqual({ from: 0, to: 5, frac: 0.5 });
    expect(karaokeAt(c, 1.55)).toEqual({ from: 0, to: 5, frac: 1 });
    const k = karaokeAt(c, 2.7)!;
    expect([k.from, k.to]).toEqual([9, 13]);
    expect(k.frac).toBeCloseTo(0.5);
    c.text!.content = 'Changed text';
    expect(karaokeAt(c, 1)).toBeNull();
  });
});
