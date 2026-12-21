import { describe, expect, it } from 'vitest';
import {
  advancePrompt,
  cleanScript,
  nudgePrompt,
  promptClock,
  promptLineAt,
  promptLines,
  promptScroll,
  promptSeconds,
  promptWords,
  promptWpm,
  VoiceGate,
} from '../src/teleprompter';

describe('teleprompter', () => {
  it('maps speed to words a minute', () => {
    expect(promptWpm(1)).toBe(68);
    expect(promptWpm(5)).toBe(140);
    expect(promptWpm(10)).toBe(230);
    expect(promptWpm(99)).toBe(230);
    expect(promptWpm(0)).toBe(68);
  });
  it('counts words and reading time', () => {
    expect(promptWords('  Hello there,\nfriend.  ')).toEqual(['Hello', 'there,', 'friend.']);
    expect(promptWords('')).toEqual([]);
    const text = Array.from({ length: 140 }, () => 'word').join(' ');
    expect(promptSeconds(text, 5)).toBeCloseTo(60);
    expect(promptClock(65.4)).toBe('1:05');
    expect(promptClock(0)).toBe('0:00');
  });
  it('cleans a script', () => {
    expect(cleanScript('a\r\nb\rc')).toBe('a\nb\nc');
    expect(cleanScript('x'.repeat(30000)).length).toBe(20000);
  });
  it('advances at the speed and stops at the end', () => {
    expect(advancePrompt(0, 60, 5, 1000)).toBeCloseTo(140);
    expect(advancePrompt(10, 1, 5, 11)).toBe(11);
    expect(advancePrompt(10, -1, 5, 100)).toBe(10);
  });
  const tops = [0, 0, 0, 40, 40, 80, 80, 80, 80];
  const lines = promptLines(tops, 40);
  it('groups words into lines', () => {
    expect(lines.map((l) => [l.top, l.first, l.count, l.height])).toEqual([
      [0, 0, 3, 40],
      [40, 3, 2, 40],
      [80, 5, 4, 40],
    ]);
    expect(promptLineAt(0, lines)).toBe(0);
    expect(promptLineAt(2.9, lines)).toBe(0);
    expect(promptLineAt(3, lines)).toBe(1);
    expect(promptLineAt(50, lines)).toBe(2);
    expect(promptLineAt(1, [])).toBe(-1);
  });
  it('scrolls smoothly through each line', () => {
    expect(promptScroll(0, lines)).toBe(0);
    expect(promptScroll(1.5, lines)).toBeCloseTo(20);
    expect(promptScroll(3, lines)).toBeCloseTo(40);
    expect(promptScroll(4, lines)).toBeCloseTo(60);
    expect(promptScroll(9, lines)).toBeCloseTo(120);
    expect(promptScroll(3, [])).toBe(0);
    // Always moving forward.
    let last = -1;
    for (let p = 0; p <= 9; p += 0.25) {
      const y = promptScroll(p, lines);
      expect(y).toBeGreaterThanOrEqual(last);
      last = y;
    }
  });
  it('steps a line back or forward', () => {
    expect(nudgePrompt(4, -1, lines, 9)).toBeCloseTo(1);
    expect(nudgePrompt(4, 1, lines, 9)).toBeCloseTo(6);
    expect(nudgePrompt(1, -1, lines, 9)).toBe(1);
    expect(nudgePrompt(8, 5, lines, 9)).toBe(8);
  });
  it('waits for speech and stops at a long pause', () => {
    const g = new VoiceGate(0.06, 0.8);
    expect(g.update(0, 0.1)).toBe(false);
    expect(g.update(0.3, 0.1)).toBe(true);
    expect(g.update(0, 0.5)).toBe(true);
    expect(g.update(0, 0.5)).toBe(false);
    expect(g.update(0.2, 0.05)).toBe(true);
    g.reset();
    expect(g.update(0, 0.01)).toBe(false);
  });
});
