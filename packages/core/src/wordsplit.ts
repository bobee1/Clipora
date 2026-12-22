/**
 * Words in languages written without spaces between them (step 127): Chinese, Japanese, Thai, Lao, Khmer and Burmese.
 * Captions are cut into pieces, timed word by word and measured by width; for these languages the words come from
 * the browser's own word finder (Intl.Segmenter), and each character where there is none.
 */

/** Scripts that don't put spaces between words. */
const NOSPACE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/** Their punctuation, which also takes no space before or after it. */
const NOSPACE_MARK = /[\u3000-\u303f\uff00-\uffef\u0e2f\u0e46\u0e5a\u0e5b]/u;
/** Characters as wide as two Latin letters: Chinese, Japanese and Korean ones, and their full-width marks. */
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/u;
/** Marks drawn on the letter before them (Thai vowels and tone marks above and below, accents): no width of their own. */
const MARK = /\p{M}/u;

/** True when the text holds a script written without spaces between words. */
export const hasNoSpaceScript = (text: string): boolean => NOSPACE.test(text);

/** Whether two words meet with no space between them (both from scripts without spaces, or their marks). */
export function joinsWithoutSpace(before: string, after: string): boolean {
  const a = [...before].pop() ?? '';
  const b = [...after][0] ?? '';
  return (NOSPACE.test(a) || NOSPACE_MARK.test(a)) && (NOSPACE.test(b) || NOSPACE_MARK.test(b));
}

/** How wide a text reads, in the width of a Latin letter: wide characters count as two, marks on a letter as none. */
export function textWidth(text: string): number {
  let n = 0;
  for (const ch of text) n += WIDE.test(ch) ? 2 : MARK.test(ch) ? 0 : 1;
  return n;
}

/** The language to find words with, from the script of the text. */
export function segmenterLocale(text: string): string {
  if (/\p{Script=Thai}/u.test(text)) return 'th';
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'ja';
  if (/\p{Script=Lao}/u.test(text)) return 'lo';
  if (/\p{Script=Khmer}/u.test(text)) return 'km';
  if (/\p{Script=Myanmar}/u.test(text)) return 'my';
  return 'zh';
}

export interface Segment {
  text: string;
  /** Where it starts in the text, in UTF-16 units. */
  index: number;
  /** A word, not a space or a mark. */
  word: boolean;
}

type SegmenterLike = { segment(t: string): Iterable<{ segment: string; index: number; isWordLike?: boolean }> };
const segmenters = new Map<string, SegmenterLike | null>();
function segmenter(locale: string): SegmenterLike | null {
  if (!segmenters.has(locale)) {
    const S = (Intl as unknown as { Segmenter?: new (l: string, o: object) => SegmenterLike }).Segmenter;
    segmenters.set(locale, S ? new S(locale, { granularity: 'word' }) : null);
  }
  return segmenters.get(locale)!;
}

/**
 * The text cut into words, spaces and marks, in order, so that joining every segment gives the text back. Text in a
 * script without spaces goes through the browser's word finder; if it has none, each character is a word.
 */
export function wordSegments(text: string): Segment[] {
  const seg = segmenter(segmenterLocale(text));
  if (seg) return [...seg.segment(text)].map((s) => ({ text: s.segment, index: s.index, word: !!s.isWordLike }));
  const out: Segment[] = [];
  let i = 0;
  for (const ch of text) {
    out.push({ text: ch, index: i, word: /[\p{L}\p{N}]/u.test(ch) });
    i += ch.length;
  }
  return out;
}

/**
 * The words of a line in a script without spaces, each with the marks and spaces that follow it, so that joining
 * them with nothing between gives the line back. Used to time captions word by word.
 */
export function noSpaceWords(text: string): string[] {
  const out: string[] = [];
  for (const s of wordSegments(text)) {
    if (s.word || !out.length) out.push(s.text);
    else out[out.length - 1] += s.text;
  }
  return out;
}
