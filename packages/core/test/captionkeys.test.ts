import { describe, expect, it } from 'vitest';
import { addClip, autoKeywords, clearKeywords, createClip, createProject, defaultText, isKeyword, keywordRanges, keywordScore, pickKeywords, textWords, toggleKeyword } from '../src';

describe('caption key words', () => {
  it('splits a line into words with their places', () => {
    expect(textWords("We saved 50% on Tuesday, didn't we?").map((x) => x.w)).toEqual(['We', 'saved', '50%', 'on', 'Tuesday', "didn't", 'we']);
    expect(textWords('Price 9.99 now').map((x) => [x.w, x.start, x.end])).toEqual([['Price', 0, 5], ['9.99', 6, 10], ['now', 11, 14]]);
  });
  it('scores names, numbers and long words over small words', () => {
    expect(keywordScore('the', false)).toBe(0);
    expect(keywordScore('Paris', false)).toBeGreaterThan(keywordScore('paris', false));
    expect(keywordScore('2026', false)).toBeGreaterThan(keywordScore('house', false));
    expect(keywordScore('incredible', false)).toBeGreaterThan(keywordScore('nice', false));
  });
  it('picks one word in a short line, more in a long one, none in a line of small words', () => {
    const picks = pickKeywords([
      'We flew to Paris last summer.',
      'It was so so good.',
      'The museum had more than 3000 paintings and a beautiful garden outside the gallery.',
    ]);
    expect(picks[0]).toEqual(['paris']);
    expect(picks[1]).toEqual([]);
    expect(picks[2]!.length).toBe(3);
    expect(picks[2]).toContain('3000');
  });
  it('a word in every line counts for less than one in a single line', () => {
    const picks = pickKeywords(['Coffee makes mornings better.', 'Coffee keeps afternoons going.', 'Coffee rescues deadlines too.']);
    expect(picks.flat()).not.toContain('coffee');
  });
  it('finds every whole-word match, whatever the case', () => {
    expect(keywordRanges('Paris is Paris, not parish.', ['paris'])).toEqual([[0, 5], [9, 14]]);
    expect(keywordRanges('nothing here', undefined)).toEqual([]);
  });
  it('puts picks on a caption set, toggles words and clears them', () => {
    const p = createProject();
    addClip(p, createClip('image', { duration: 6 }), { at: 0 });
    const mk = (at: number, text: string) => {
      const c = createClip('text', { duration: 1.5, text: defaultText(text) });
      c.caption = { group: 'g', source: 'auto' };
      addClip(p, c, { at });
      return c;
    };
    const a = mk(0, 'We flew to Paris last summer.');
    const b = mk(2, 'It was so so good.');
    expect(autoKeywords(p, 'g')).toBe(1);
    expect(a.caption!.keywords).toEqual(['paris']);
    expect(b.caption!.keywords).toBeUndefined();
    expect(toggleKeyword(b, 'Good')).toBe(true);
    expect(isKeyword(b, 'good')).toBe(true);
    expect(toggleKeyword(b, 'good')).toBe(true);
    expect(b.caption!.keywords).toBeUndefined();
    expect(clearKeywords(p, 'g')).toBe(true);
    expect(a.caption!.keywords).toBeUndefined();
  });
});
