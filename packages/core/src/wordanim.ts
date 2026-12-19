import { spreadLine } from './transcript';
import type { Clip } from './types';

/**
 * Word-by-word captions: each word of a caption shows when it's spoken, with a short entrance (it pops, rises or
 * fades in), or the caption shows one word at a time. Words come with their times from the speech model; captions
 * from a file or typed in get times spread over the line by word length.
 */
export type WordAnimStyle = 'pop' | 'rise' | 'fade' | 'appear';

export interface WordAnim {
  style: WordAnimStyle;
  /** Show only the word being spoken, in place of the line building up. */
  one?: boolean;
}

export const WORD_ANIMS: { id: WordAnimStyle; name: string; hint: string }[] = [
  { id: 'pop', name: 'Pop', hint: 'Each word bounces in a little larger, then settles' },
  { id: 'rise', name: 'Rise', hint: 'Each word slides up into place' },
  { id: 'fade', name: 'Fade', hint: 'Each word fades in' },
  { id: 'appear', name: 'Appear', hint: 'Each word shows at once when spoken' },
];

/** How long a word's entrance takes, in seconds. */
export const WORD_IN = 0.2;

/** A word of a caption: where it is in the text, [start, end), and when it's spoken, in seconds from the clip's start. */
export interface WordSpan {
  start: number;
  end: number;
  t0: number;
  t1: number;
}

/**
 * The words of a caption with their places and times. Words the speech model timed are matched in the text in
 * order; when they no longer match (the line was edited) or there are none, the line's words get times spread over
 * the clip by length.
 */
export function wordSpans(c: Pick<Clip, 'caption' | 'text' | 'duration'>): WordSpan[] {
  const text = c.text?.content ?? '';
  if (!text.trim()) return [];
  const low = text.toLowerCase();
  const timed = c.caption?.words;
  if (timed?.length) {
    const out: WordSpan[] = [];
    let at = 0;
    let fine = true;
    for (const w of timed) {
      const word = w.w.trim().toLowerCase();
      if (!word) continue;
      const k = low.indexOf(word, at);
      if (k < 0) {
        fine = false;
        break;
      }
      out.push({ start: k, end: k + word.length, t0: w.t0, t1: w.t1 });
      at = k + word.length;
    }
    if (fine && out.length) return out;
  }
  const spread = spreadLine(text.replace(/\n/g, ' '), 0, Math.max(0.05, c.duration));
  const out: WordSpan[] = [];
  let at = 0;
  for (const w of spread) {
    const k = text.indexOf(w.w, at);
    if (k < 0) break;
    out.push({ start: k, end: k + w.w.length, t0: w.t0, t1: w.t1 });
    at = k + w.w.length;
  }
  return out;
}

/** The word being spoken at a time (seconds from the clip's start): the last one started; -1 before the first. */
export function wordIndexAt(spans: WordSpan[], local: number): number {
  for (let i = spans.length - 1; i >= 0; i--) if (local >= spans[i]!.t0 - 1e-6) return i;
  return -1;
}

const easeOutBack = (x: number) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);

/**
 * How a word looks during its entrance, at a share p (0 to 1) of it: its scale, how far below its place it is (in
 * font sizes) and how opaque. At p = 1 every style is at rest: scale 1, in place, fully shown.
 */
export function wordEntrance(style: WordAnimStyle, p: number): { scale: number; dy: number; alpha: number } {
  const x = Math.max(0, Math.min(1, p));
  if (style === 'appear' || x >= 1) return { scale: 1, dy: 0, alpha: 1 };
  if (style === 'pop') return { scale: 0.55 + 0.45 * easeOutBack(x), dy: 0, alpha: Math.min(1, x * 2.5) };
  if (style === 'rise') return { scale: 1, dy: 0.45 * (1 - easeOut(x)), alpha: easeOut(x) };
  return { scale: 1, dy: 0, alpha: easeOut(x) };
}

export function setWordAnim(c: Clip, anim: WordAnim | null): boolean {
  if (!c.text || !c.caption) return false;
  const cur = c.text.wordAnim ?? null;
  if (JSON.stringify(cur) === JSON.stringify(anim)) return false;
  c.text = { ...c.text, wordAnim: anim };
  return true;
}
