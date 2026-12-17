import { describe, expect, it } from 'vitest';
import {
  addClip,
  clipsOnTrack,
  createClip,
  createProject,
  cutTimeRanges,
  fillerIndexes,
  isFiller,
  mainTrack,
  normWord,
  rangesForWords,
  spreadLine,
  transcriptOf,
  type CaptionWord,
  type Clip,
  type Project,
} from '../src';

/** A caption line at `at` with words given as [word, t0, t1] in timeline seconds. */
function caption(p: Project, at: number, end: number, words: [string, number, number][], group = 'g'): Clip {
  const c = createClip('text', { duration: end - at });
  c.text!.content = words.map((w) => w[0]).join(' ');
  const ws: CaptionWord[] = words.map(([w, t0, t1]) => ({ w, t0: t0 - at, t1: t1 - at }));
  c.caption = { group, source: 'auto', words: ws };
  addClip(p, c, { at, toMain: false });
  return c;
}

describe('transcript words', () => {
  it('reads the captions as one run of timed words, in timeline time', () => {
    const p = createProject();
    caption(p, 3, 5, [['and', 3.1, 3.4], ['then', 3.5, 4]]);
    caption(p, 0, 2.5, [['So', 0.2, 0.5], ['um,', 0.8, 1.1], ['we', 1.4, 1.6]]);
    const t = transcriptOf(p);
    expect(t.map((w) => w.w)).toEqual(['So', 'um,', 'we', 'and', 'then']);
    expect(t[3]!.t0).toBeCloseTo(3.1);
    expect(t[3]!.index).toBe(0);
    expect(t.every((w) => !w.approx)).toBe(true);
  });

  it('shares a line out among its words by length when it has no word times', () => {
    const ws = spreadLine('a bb ccc', 0, 9);
    expect(ws.map((w) => w.w)).toEqual(['a', 'bb', 'ccc']);
    expect(ws[0]!.t0).toBe(0);
    expect(ws[1]!.t0).toBeCloseTo(2);
    expect(ws[2]!.t0).toBeCloseTo(5);
    const p = createProject();
    const c = createClip('text', { duration: 4 });
    c.text!.content = 'hello there';
    c.caption = { group: 'f', source: 'file' };
    addClip(p, c, { at: 1, toMain: false });
    const t = transcriptOf(p);
    expect(t).toHaveLength(2);
    expect(t[0]!.approx).toBe(true);
    expect(t[1]!.t1).toBeLessThanOrEqual(5);
  });

  it('finds filler words and words said twice', () => {
    expect(normWord('“Um,')).toBe('um');
    expect(isFiller('Uh...')).toBe(true);
    expect(isFiller('umbrella')).toBe(false);
    const p = createProject();
    caption(p, 0, 6, [['Um', 0, 0.3], ['the', 0.5, 0.7], ['the', 0.8, 1], ['plan', 1.1, 1.5], ['uh', 2, 2.2], ['is', 2.5, 2.7], ['is', 4.2, 4.4], ['good.', 4.5, 5]]);
    const t = transcriptOf(p);
    // "is is" are 1.5 s apart, so that's not a stumble.
    expect(fillerIndexes(t)).toEqual([0, 1, 4]);
    expect(fillerIndexes(t, false)).toEqual([0, 4]);
  });
});

describe('cut ranges for words', () => {
  const p = createProject();
  caption(p, 0, 6, [['one', 0, 0.5], ['uh', 0.7, 0.9], ['two', 1.5, 2], ['three', 2.1, 2.5], ['four', 2.6, 3], ['five', 4, 4.4]]);
  const t = transcriptOf(p);

  it('takes a word with the silence round it, keeping a pause as long as the longer one beside it', () => {
    // Gaps: 0.2 before "uh", 0.6 after; keep 0.5: 0.2 before, 0.3 after.
    const [r] = rangesForWords(t, [1]);
    expect(r![0]).toBeCloseTo(0.7);
    expect(r![1]).toBeCloseTo(1.2);
  });

  it('joins chosen words that follow each other into one range', () => {
    const rs = rangesForWords(t, [2, 3]);
    expect(rs).toHaveLength(1);
    // Gap 0.6 before "two" (kept 0.5), 0.1 after "three" (nothing more to keep).
    expect(rs[0]![0]).toBeCloseTo(1.4);
    expect(rs[0]![1]).toBeCloseTo(2.6);
  });

  it('cuts the first and last words to the word itself on the outer side', () => {
    expect(rangesForWords(t, [0])[0]![0]).toBeCloseTo(0);
    expect(rangesForWords(t, [5])[0]![1]).toBeCloseTo(4.4);
    expect(rangesForWords(t, [])).toEqual([]);
    expect(rangesForWords(t, [1, 4])).toHaveLength(2);
  });
});

describe('cutting time out of the project', () => {
  function project() {
    const p = createProject();
    const v = createClip('video', { mediaId: 'v', duration: 10 });
    addClip(p, v, { at: 0 });
    const tail = createClip('image', { duration: 2 });
    addClip(p, tail, { at: 10 });
    const music = createClip('audio', { mediaId: 'm', duration: 12 });
    music.duck = { db: 12 };
    addClip(p, music, { at: 0, toMain: false });
    const voice = createClip('audio', { mediaId: 'w', duration: 10 });
    addClip(p, voice, { at: 0, toMain: false });
    const sticker = createClip('sticker', { duration: 1 });
    addClip(p, sticker, { at: 3.5, toMain: false });
    const late = createClip('text', { duration: 1 });
    addClip(p, late, { at: 8, toMain: false });
    const cap = caption(p, 2, 6, [['a', 2.2, 2.6], ['b', 3.1, 3.6], ['c', 4.1, 4.5], ['d', 5, 5.5]]);
    return { p, v, tail, music, voice, sticker, late, cap };
  }

  it('cuts the video through, shortens what runs across, moves later clips up and fixes the captions', () => {
    const { p, v, tail, music, voice, sticker, late, cap } = project();
    const r = cutTimeRanges(p, [[3, 4]]);
    expect(r.removed).toBeCloseTo(1);
    const main = clipsOnTrack(p, mainTrack(p).id);
    expect(main).toHaveLength(3);
    expect(main[0]!.id).toBe(v.id);
    expect(main[0]!.duration).toBeCloseTo(3);
    expect(main[1]!.start).toBeCloseTo(3);
    expect(main[1]!.inPoint).toBeCloseTo(4);
    expect(main[1]!.duration).toBeCloseTo(6);
    expect(main[2]!.id).toBe(tail.id);
    expect(main[2]!.start).toBeCloseTo(9);
    // Sound is cut the same way; music turned down under the speech is only shortened.
    const voices = p.clips.filter((c) => c.kind === 'audio' && c.mediaId === 'w').sort((a, b) => a.start - b.start);
    expect(voices.map((c) => [c.start, c.inPoint, c.duration].map((x) => +x.toFixed(3)))).toEqual([[0, 0, 3], [3, 4, 6]]);
    expect(voices[0]!.id).toBe(voice.id);
    const m = p.clips.find((c) => c.id === music.id)!;
    expect([m.start, m.inPoint, m.duration]).toEqual([0, 0, 11]);
    // A sticker starting inside the cut starts at its edge, a later text moves up.
    const st = p.clips.find((c) => c.id === sticker.id)!;
    expect(st.start).toBeCloseTo(3);
    expect(st.duration).toBeCloseTo(0.5);
    expect(p.clips.find((c) => c.id === late.id)!.start).toBeCloseTo(7);
    // Word "b" is gone, the rest keep their timeline times shifted.
    const c = p.clips.find((x) => x.id === cap.id)!;
    expect(c.text!.content).toBe('a c d');
    expect(c.start).toBeCloseTo(2);
    expect(c.duration).toBeCloseTo(3);
    expect(c.caption!.words!.map((w) => +(c.start + w.t0).toFixed(3))).toEqual([2.2, 3.1, 4]);
  });

  it('cuts several ranges, last first, and drops what falls wholly inside', () => {
    const { p, cap, sticker } = project();
    const r = cutTimeRanges(p, [[2, 2.8], [3.4, 4.6], [9.5, 10.5]]);
    expect(r.removed).toBeCloseTo(0.8 + 1.2 + 1);
    const c = p.clips.find((x) => x.id === cap.id)!;
    expect(c.text!.content).toBe('b d');
    expect(p.clips.find((x) => x.id === sticker.id)).toBeUndefined();
    const main = clipsOnTrack(p, mainTrack(p).id);
    const total = main.reduce((n, x) => n + x.duration, 0);
    expect(total).toBeCloseTo(12 - 3, 3);
    expect(main.map((x) => +x.start.toFixed(3))).toEqual([0, 2, 2.6, 7.5]);
    expect(main.map((x) => +x.duration.toFixed(3))).toEqual([2, 0.6, 4.9, 1.5]);
  });

  it('leaves a locked track alone and does nothing for empty ranges', () => {
    const { p, music } = project();
    p.tracks.find((t) => t.id === music.trackId)!.locked = true;
    cutTimeRanges(p, [[1, 2]]);
    expect(p.clips.find((c) => c.id === music.id)!.duration).toBe(12);
    const before = JSON.stringify(p.clips);
    expect(cutTimeRanges(p, [])).toEqual({ removed: 0, cuts: 0 });
    expect(JSON.stringify(p.clips)).toBe(before);
  });
});
