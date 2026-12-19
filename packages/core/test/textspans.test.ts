import { describe, expect, it } from 'vitest';
import { lineRuns, normalizeSpans, rangeLook, remapSpans, styleRange, textAppearance, normalizeText } from '../src';

describe('styling part of a text', () => {
  const t = { content: 'Big sale today' };
  it('styles a stretch, joins neighbours that look the same, and takes styling off', () => {
    let spans = styleRange(t, 4, 8, { color: '#ff0000', scale: 1.6 });
    expect(spans).toEqual([{ start: 4, end: 8, color: '#ff0000', scale: 1.6 }]);
    spans = styleRange({ ...t, spans }, 9, 14, { color: '#ff0000', scale: 1.6 });
    expect(spans).toHaveLength(2);
    spans = styleRange({ ...t, spans }, 8, 9, { color: '#ff0000', scale: 1.6 });
    expect(spans).toEqual([{ start: 4, end: 14, color: '#ff0000', scale: 1.6 }]);
    spans = styleRange({ ...t, spans }, 0, 14, { scale: null });
    expect(spans).toEqual([{ start: 4, end: 14, color: '#ff0000' }]);
    expect(rangeLook({ ...t, spans }, 4, 8)).toEqual({ color: '#ff0000' });
    expect(rangeLook({ ...t, spans }, 2, 8)).toEqual({});
    spans = styleRange({ ...t, spans }, 0, 14, { color: null });
    expect(spans).toEqual([]);
    expect(styleRange(t, 0, 3, { scale: 9 })[0]!.scale).toBe(3);
    expect(styleRange(t, 0, 3, { scale: 1 })).toEqual([]);
  });

  it('keeps styling on the same words when the text is edited', () => {
    const spans = [{ start: 4, end: 8, bold: true }];
    expect(remapSpans(spans, 'Big sale today', 'A big sale today')).toEqual([{ start: 6, end: 10, bold: true }]);
    expect(remapSpans(spans, 'Big sale today', 'Big sales today')).toEqual([{ start: 4, end: 9, bold: true }]);
    expect(remapSpans(spans, 'Big sale today', 'Big today')).toEqual([]);
    expect(normalizeSpans([{ start: 10, end: 99, bold: true }, { start: 2, end: 12, italic: true }], 14)).toEqual([
      { start: 2, end: 12, italic: true },
      { start: 12, end: 14, bold: true },
    ]);
  });

  it('splits lines into runs, counting the line breaks', () => {
    const runs = lineRuns(['Big sale', 'today only'], [{ start: 4, end: 8, color: '#f00' }, { start: 9, end: 14, bold: true }]);
    expect(runs[0]!.map((r) => r.text)).toEqual(['Big ', 'sale']);
    expect(runs[1]!.map((r) => [r.text, r.start, r.look.bold])).toEqual([['today', 9, true], [' only', 14, undefined]]);
  });

  it('a look copied to other text leaves their styled parts alone', () => {
    const s = normalizeText({ content: 'Hi there', spans: [{ start: 0, end: 2, bold: true }] });
    expect('spans' in textAppearance(s)).toBe(false);
  });
});
