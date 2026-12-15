import { describe, expect, it } from 'vitest';
import {
  addClip,
  captionClips,
  captionGroups,
  createClip,
  createProject,
  defaultText,
  groupWords,
  joinWords,
  parseSubtitles,
  spokenRange,
  wordAt,
  type CaptionWord,
} from '../src';

const W = (w: string, t0: number, t1: number): CaptionWord => ({ w, t0, t1 });

describe('joinWords', () => {
  it('puts no space before punctuation or contractions', () => {
    expect(joinWords(['Hello', ',', 'world', '!'])).toBe('Hello, world!');
    expect(joinWords(['I', 'do', "n't", 'know', '.'])).toBe("I don't know.");
    expect(joinWords([' so ', ' it ', ' goes'])).toBe('so it goes');
  });
});

describe('groupWords', () => {
  it('breaks lines at sentence ends and pauses', () => {
    const cues = groupWords([
      W('And', 0, 0.2),
      W('so', 0.2, 0.4),
      W('my', 0.4, 0.6),
      W('friends.', 0.6, 1.0),
      W('Ask', 1.1, 1.3),
      W('not', 1.3, 1.5),
      W('what', 2.5, 2.7),
    ]);
    expect(cues.map((c) => c.text)).toEqual(['And so my friends.', 'Ask not', 'what']);
    expect(cues[0]!.words!.length).toBe(4);
  });

  it('keeps lines short in characters and time', () => {
    const words: CaptionWord[] = [];
    for (let i = 0; i < 30; i++) words.push(W('word' + i, i * 0.3, i * 0.3 + 0.25));
    const cues = groupWords(words);
    for (const c of cues) {
      expect(c.text.length).toBeLessThanOrEqual(32);
      expect(c.end - c.start).toBeLessThanOrEqual(3.2 + 1e-9);
    }
    expect(cues.flatMap((c) => c.words!.map((w) => w.w))).toHaveLength(30);
  });

  it('never overlaps, bridges small gaps and keeps a minimum length', () => {
    const cues = groupWords([W('One.', 0, 0.1), W('Two.', 0.2, 0.5), W('Three.', 0.5, 0.6), W('Four.', 2, 2.05)]);
    for (let i = 1; i < cues.length; i++) expect(cues[i - 1]!.end).toBeLessThanOrEqual(cues[i]!.start + 1e-9);
    expect(cues[0]!.end).toBeCloseTo(0.2);
    expect(cues[3]!.end - cues[3]!.start).toBeCloseTo(0.3);
  });

  it('prefers a comma once a line is half full', () => {
    const cues = groupWords([W('And', 0, 0.2), W('so,', 0.2, 0.4), W('my', 0.4, 0.6), W('fellow', 0.6, 0.9), W('Americans,', 0.9, 1.4), W('ask', 1.5, 1.7), W('not', 1.7, 1.9)]);
    expect(cues.map((c) => c.text)).toEqual(['And so, my fellow Americans,', 'ask not']);
  });

  it('skips empty words', () => {
    expect(groupWords([W(' ', 0, 1), W('hi', 1, 2)]).map((c) => c.text)).toEqual(['hi']);
  });
});

describe('parseSubtitles', () => {
  it('reads SubRip with a BOM, CRLF, tags and positions', () => {
    const srt = '﻿1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i> {\\an8}there\r\nfriend\r\n\r\n2\r\n00:00:03,250 --> 00:00:04,000\r\nTom &amp; Jerry\r\n';
    expect(parseSubtitles(srt)).toEqual([
      { start: 1.5, end: 3, text: 'Hello there\nfriend' },
      { start: 3.25, end: 4, text: 'Tom & Jerry' },
    ]);
  });

  it('reads WebVTT with settings, notes and short stamps', () => {
    const vtt = 'WEBVTT\n\nNOTE made by hand\n\nintro\n00:01.000 --> 00:02.000 align:start line:0\n<v Sam>Hi</v>\n\n01:00:00.000 --> 01:00:01.000\nLate\n';
    const cues = parseSubtitles(vtt);
    expect(cues.map((c) => c.text)).toEqual(['Hi', 'Late']);
    expect(cues[0]!.start).toBe(1);
    expect(cues[1]!.start).toBe(3600);
  });

  it('finds nothing in text that is not subtitles', () => {
    expect(parseSubtitles('just some notes\nwith no times')).toEqual([]);
  });
});

describe('caption clips', () => {
  const make = () => {
    const p = createProject();
    const c = createClip('text', { duration: 2, text: defaultText('And so, my friends') });
    c.caption = { group: 'g1', source: 'auto', words: [W('And', 0, 0.3), W('so,', 0.3, 0.6), W('my', 0.8, 1), W('friends', 1, 1.5)] };
    addClip(p, c, { at: 0 });
    addClip(p, createClip('text', { duration: 1, text: defaultText('Title') }), { at: 3 });
    return { p, c: captionClips(p)[0]! };
  };

  it('lists caption clips and groups', () => {
    const { p } = make();
    expect(captionClips(p)).toHaveLength(1);
    expect(captionGroups(p)).toEqual(['g1']);
  });

  it('finds the spoken word in the text', () => {
    const { c } = make();
    expect(wordAt(c, 0.7)).toBe(1);
    expect(spokenRange(c, 0.1)).toEqual([0, 3]);
    expect(spokenRange(c, 0.4)).toEqual([4, 7]);
    expect(spokenRange(c, 1.2)).toEqual([11, 18]);
    expect(spokenRange(c, 1.95)).toBeNull();
  });

  it('stops highlighting once the text no longer matches the words', () => {
    const { c } = make();
    c.text = { ...c.text!, content: 'Something else' };
    expect(spokenRange(c, 0.1)).toBeNull();
  });
});
