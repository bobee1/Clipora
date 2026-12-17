/**
 * Lyrics: the words of a song as captions with a karaoke highlight that fills each word as it's sung. Lines come
 * from the speech model, or from pasted lyrics timed by tapping along with the song; inside a line the time is shared
 * out by syllables.
 */
import type { CaptionWord, Cue } from './captions';
import type { Clip } from './types';

/** Roughly how many syllables a word has: groups of vowels, with a silent final e taken off. At least one. */
export function syllables(word: string): number {
  const w = word.toLowerCase().replace(/[^\p{L}]/gu, '');
  if (!w) return 1;
  // Not a Latin-script word: count one beat per two letters.
  if (!/[a-z]/.test(w)) return Math.max(1, Math.round([...w].length / 2));
  let n = (w.match(/[aeiouy]+/g) ?? []).length;
  if (w.length > 2 && /[^aeiouy]e$/.test(w) && !/[^aeiouy]le$/.test(w)) n--;
  return Math.max(1, n);
}

/** The sung lines of pasted lyrics: empty lines and section labels like [Chorus] or (x2) are left out. */
export function lyricLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l && !/^\[.*\]$/.test(l) && !/^\(.*\)$/.test(l));
}

/** Seconds per syllable used to guess how long the last line lasts. */
const SYLLABLE = 0.3;
/** A line is sung for at most this long. */
const MAX_LINE = 8;

/**
 * Times lyric lines from taps: tap i is when line i starts. A line runs to just before the next tap (at most
 * MAX_LINE), the last for about as long as its syllables take (never past `end`). Each line's words share its time by
 * syllables, with a short gap between words.
 */
export function timeLyrics(lines: string[], taps: number[], end = Infinity): Cue[] {
  const n = Math.min(lines.length, taps.length);
  const cues: Cue[] = [];
  for (let i = 0; i < n; i++) {
    const start = taps[i]!;
    const words = lines[i]!.split(' ').filter(Boolean);
    const syl = words.map(syllables);
    const total = syl.reduce((a, b) => a + b, 0);
    const next = i + 1 < n ? taps[i + 1]! - 0.12 : Math.min(end, start + Math.min(MAX_LINE, Math.max(1.5, total * SYLLABLE)));
    const stop = Math.min(next, start + MAX_LINE);
    if (stop - start < 0.2) continue;
    const ws: CaptionWord[] = [];
    let at = start;
    for (let j = 0; j < words.length; j++) {
      const d = ((stop - start) * syl[j]!) / total;
      ws.push({ w: words[j]!, t0: at, t1: at + d * 0.92 });
      at += d;
    }
    cues.push({ start, end: stop, text: lines[i]!, words: ws });
  }
  return cues;
}

/**
 * The karaoke fill of a caption at a time inside it (seconds from its start): every letter before `from` is sung,
 * and the letters from `from` to `to` (the word being sung) are filled to `frac`. Null before the first word, or when
 * the text no longer matches its words.
 */
export function karaokeAt(c: Clip, local: number): { from: number; to: number; frac: number } | null {
  const ws = c.caption?.words;
  const text = c.text?.content;
  if (!ws?.length || !text) return null;
  const low = text.toLowerCase();
  let at = 0;
  let last: { from: number; to: number; frac: number } | null = null;
  for (const w of ws) {
    const word = w.w.trim().toLowerCase();
    const k = low.indexOf(word, at);
    if (k < 0) return null;
    if (local < w.t0) return last ?? { from: 0, to: 0, frac: 0 };
    const frac = w.t1 > w.t0 ? Math.min(1, (local - w.t0) / (w.t1 - w.t0)) : 1;
    last = { from: k, to: k + word.length, frac };
    at = k + word.length;
  }
  return last;
}
