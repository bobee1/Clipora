/**
 * Edit by transcript: the chosen words of the captions are cut out of the timeline, with the video, its sound and
 * the captions; filler words and words said twice can be cut in one go.
 */
import { captionGroups, cutTimeRanges, fillerIndexes, rangesForWords, transcriptOf, type Project, type TranscriptWord } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, toast } from './editor';

export interface TranscriptState {
  /** The caption set shown; null means the newest. */
  group: string | null;
  /** Chosen words, by index in the shown transcript. */
  sel: number[];
  /** Where a shift-click selection starts. */
  anchor: number;
}

export const transcriptUi = createStore<TranscriptState>({ group: null, sel: [], anchor: -1 });
export const useTranscriptUi = <T,>(f: (s: TranscriptState) => T) => useStore(transcriptUi, f);

/** The caption set the transcript shows. */
export function shownGroup(p: Project, want: string | null): string | null {
  const gs = captionGroups(p);
  if (!gs.length) return null;
  return want && gs.includes(want) ? want : gs[gs.length - 1]!;
}

export function shownWords(p: Project = editor.get().project): TranscriptWord[] {
  const g = shownGroup(p, transcriptUi.get().group);
  return g ? transcriptOf(p, g) : [];
}

export function selectWord(i: number, extend = false): void {
  const s = transcriptUi.get();
  if (extend && s.anchor >= 0) {
    const [a, b] = [Math.min(s.anchor, i), Math.max(s.anchor, i)];
    transcriptUi.set({ sel: Array.from({ length: b - a + 1 }, (_, k) => a + k) });
  } else transcriptUi.set({ sel: [i], anchor: i });
}

export function selectRange(a: number, b: number): void {
  const [x, y] = [Math.min(a, b), Math.max(a, b)];
  const cur = transcriptUi.get();
  if (cur.anchor === a && cur.sel.length === y - x + 1 && cur.sel[0] === x) return;
  transcriptUi.set({ sel: Array.from({ length: y - x + 1 }, (_, k) => x + k), anchor: a });
}

export function clearWordSelection(): void {
  transcriptUi.set({ sel: [], anchor: -1 });
}

const secs = (s: number) => (s < 10 ? s.toFixed(1) : Math.round(s).toString()) + ' s';
const wordsN = (n: number) => (n === 1 ? 'one word' : `${n} words`);

/** Cuts the given words (indexes in the shown transcript) out of the timeline. Returns the seconds cut. */
export function cutWords(indexes: number[]): number {
  const words = shownWords();
  const ranges = rangesForWords(words, indexes);
  if (!ranges.length) return 0;
  let removed = 0;
  edit((p) => {
    removed = cutTimeRanges(p, ranges).removed;
    return removed > 0;
  });
  clearWordSelection();
  if (removed > 0) toast(`Cut ${wordsN(indexes.length)} (${secs(removed)})`);
  else toast("Those words are on locked tracks, so nothing was cut.", 4000);
  return removed;
}

/** The filler words and repeats in the shown transcript. */
export function fillersShown(p?: Project): number[] {
  return fillerIndexes(shownWords(p));
}

/** Cuts every filler word and repeated word. Returns how many words went. */
export function removeFillerWords(): number {
  const idx = fillersShown();
  if (!idx.length) {
    toast('No filler words found.');
    return 0;
  }
  const words = shownWords();
  const ranges = rangesForWords(words, idx);
  let removed = 0;
  edit((p) => {
    removed = cutTimeRanges(p, ranges).removed;
    return removed > 0;
  });
  clearWordSelection();
  if (removed > 0) toast(`Removed ${idx.length === 1 ? 'one filler word' : `${idx.length} filler words`} (${secs(removed)})`);
  return removed > 0 ? idx.length : 0;
}
