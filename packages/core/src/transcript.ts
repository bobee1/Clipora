/**
 * Edit by transcript: the project's captions read as one running text of timed words. Deleting words cuts their
 * time out of the timeline, so the video, its sound and the captions lose the same moments; filler words ("um",
 * "uh") and words said twice in a row can be found and cut in one go.
 */
import { hasNoSpaceScript, noSpaceWords, textWidth } from './wordsplit';
import { captionClips, joinWords, type CaptionWord } from './captions';
import { clipEnd, mainTrack, minDuration, packMain, removeEmptyTracks, splitClip, trackById } from './timeline';
import type { Clip, Id, Project } from './types';

/** One word of the transcript, at its place on the timeline. */
export interface TranscriptWord {
  /** The caption clip the word belongs to. */
  clipId: Id;
  /** Its place among that caption's words. */
  index: number;
  w: string;
  /** Timeline seconds. */
  t0: number;
  t1: number;
  /** True when the caption had no word times and the time was shared out along its line by length. */
  approx: boolean;
}

/** Sounds people make while thinking, in the common spellings speech models write them. */
export const FILLER_WORDS = ['um', 'umm', 'ummm', 'uh', 'uhh', 'uhm', 'er', 'erm', 'ah', 'ahh', 'eh', 'hmm', 'hm', 'mm', 'mmm', 'mhm'];

/** A word in lower case without the punctuation around it, for comparing. */
export function normWord(w: string): string {
  return w
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, '');
}

export function isFiller(w: string): boolean {
  return FILLER_WORDS.includes(normWord(w));
}

/** Shares a line's time out among its words by their length, for captions that came without word times. */
export function spreadLine(text: string, start: number, end: number): CaptionWord[] {
  // Chinese, Japanese and Thai have no spaces between words: their words come from the word finder.
  const ws = hasNoSpaceScript(text) ? noSpaceWords(text.trim()).map((w) => w.trim()).filter(Boolean) : text.split(/\s+/).filter(Boolean);
  if (!ws.length || end <= start) return [];
  const weight = ws.map((w) => textWidth(w) + 1);
  const total = weight.reduce((a, b) => a + b, 0);
  const out: CaptionWord[] = [];
  let at = start;
  for (let i = 0; i < ws.length; i++) {
    const d = ((end - start) * weight[i]!) / total;
    out.push({ w: ws[i]!, t0: at, t1: at + d * 0.9 });
    at += d;
  }
  return out;
}

/** The words of the captions (one caption set, or all), in time order on the timeline. */
export function transcriptOf(p: Project, group?: string): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  for (const c of captionClips(p, group)) {
    const ws = c.caption!.words;
    if (ws?.length) {
      ws.forEach((x, i) => out.push({ clipId: c.id, index: i, w: x.w.trim(), t0: c.start + x.t0, t1: c.start + Math.max(x.t0, x.t1), approx: false }));
    } else {
      spreadLine(c.text?.content ?? '', c.start, clipEnd(c)).forEach((x, i) => out.push({ clipId: c.id, index: i, w: x.w, t0: x.t0, t1: x.t1, approx: true }));
    }
  }
  return out.filter((w) => w.w).sort((a, b) => a.t0 - b.t0 || a.t1 - b.t1);
}

/** Words said twice in a row ("the the"): the first of each pair, when the two follow within a second. */
export function repeatIndexes(words: TranscriptWord[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < words.length; i++) {
    const a = normWord(words[i]!.w);
    if (a && a === normWord(words[i + 1]!.w) && !isFiller(a) && words[i + 1]!.t0 - words[i]!.t1 < 1) out.push(i);
  }
  return out;
}

/** The filler words and repeated words of a transcript, by index, in order. */
export function fillerIndexes(words: TranscriptWord[], repeats = true): number[] {
  const set = new Set<number>();
  words.forEach((w, i) => isFiller(w.w) && set.add(i));
  if (repeats) for (const i of repeatIndexes(words)) set.add(i);
  return [...set].sort((a, b) => a - b);
}

/** The longest pause kept where words are cut out. */
export const KEEP_PAUSE = 0.5;

/**
 * The timeline ranges to cut for the chosen words. Each run of chosen words goes, with the silence around it, except
 * a pause as long as the longer one beside it (at most KEEP_PAUSE), so the speech that's left keeps its rhythm.
 */
export function rangesForWords(words: TranscriptWord[], chosen: number[]): [number, number][] {
  const pick = new Set(chosen.filter((i) => i >= 0 && i < words.length));
  const out: [number, number][] = [];
  for (let i = 0; i < words.length; i++) {
    if (!pick.has(i)) continue;
    let j = i;
    while (pick.has(j + 1)) j++;
    const first = words[i]!;
    const last = words[j]!;
    const prev = words[i - 1];
    const next = words[j + 1];
    const prevEnd = prev ? Math.min(prev.t1, first.t0) : first.t0;
    const nextStart = next ? Math.max(next.t0, last.t1) : last.t1;
    const before = first.t0 - prevEnd;
    const after = nextStart - last.t1;
    const keep = Math.min(Math.max(before, after), KEEP_PAUSE);
    const keepBefore = prev ? Math.min(before, keep) : 0;
    const keepAfter = next ? Math.min(after, keep - keepBefore) : 0;
    const s = prev ? prevEnd + keepBefore : first.t0;
    const e = next ? nextStart - keepAfter : last.t1;
    if (e > s) out.push([s, e]);
    i = j;
  }
  return mergeRanges(out);
}

export function mergeRanges(rs: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [s, e] of [...rs].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && s <= last[1] + 1e-6) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

/** Where a timeline time lands once [s, e] is cut out. */
function mapTime(t: number, s: number, e: number): number {
  return t <= s ? t : t >= e ? t - (e - s) : s;
}

/**
 * Cuts timeline ranges out of the project. The main track, every video and every sound lose the range from their
 * middle; captions lose the words inside it; music that auto ducking turns down under speech, and other clips that
 * run across the range (a sticker, an effect), are shortened instead, so they keep going; clips after it move up.
 * Locked tracks are left alone. Returns the seconds cut and the number of clips cut through.
 */
export function cutTimeRanges(p: Project, ranges: [number, number][]): { removed: number; cuts: number } {
  const min = minDuration(p);
  const main = mainTrack(p).id;
  let removed = 0;
  let cuts = 0;
  // Last range first, so the earlier ranges' times stay right.
  for (const [s, e] of mergeRanges(ranges).reverse()) {
    if (e - s < 1e-4) continue;
    const d = e - s;
    const locked = (c: Clip) => !!trackById(p, c.trackId)?.locked;
    // Picture and speech are cut; music that auto ducking turns down under the speech only gets shorter.
    const cutThrough = (c: Clip) => c.trackId === main || c.kind === 'video' || (c.kind === 'audio' && !c.duck);
    let touched = false;
    for (const c of [...p.clips]) {
      if (locked(c) || !p.clips.includes(c)) continue;
      const end = clipEnd(c);
      if (end <= s + 1e-6) continue;
      if (c.start >= e - 1e-6) {
        c.start -= d;
        continue;
      }
      touched = true;
      if (c.caption) {
        cutCaption(p, c, s, e, min);
        continue;
      }
      if (!cutThrough(c)) {
        const ns = mapTime(c.start, s, e);
        const ne = mapTime(end, s, e);
        if (ne - ns < min) p.clips = p.clips.filter((x) => x !== c);
        else {
          c.duration = ne - ns;
          c.start = ns;
        }
        continue;
      }
      // Cut through: keep the parts before s and after e.
      cuts++;
      const startsIn = c.start >= s - min;
      const endsIn = end <= e + min;
      if (startsIn && endsIn) {
        p.clips = p.clips.filter((x) => x !== c);
        continue;
      }
      if (!startsIn) {
        // Keep [start, s]; the rest of the clip, if it runs past e, comes back as `right`.
        const right = endsIn ? null : splitClip(p, c.id, e);
        const mid = splitClip(p, c.id, s);
        if (mid) p.clips = p.clips.filter((x) => x !== mid);
        else c.duration = Math.max(min, s - c.start);
        if (right) right.start = s;
        continue;
      }
      // Starts inside, runs past e: keep [e, end] and move it to s.
      const right = e - c.start < min ? c : splitClip(p, c.id, e);
      if (!right) {
        p.clips = p.clips.filter((x) => x !== c);
        continue;
      }
      if (right !== c) p.clips = p.clips.filter((x) => x !== c);
      right.start = s;
    }
    if (touched) removed += d;
  }
  packMain(p);
  removeEmptyTracks(p);
  return { removed, cuts };
}

/** Takes [s, e] out of a caption line: its words inside go, later words move up, and the line closes up. */
function cutCaption(p: Project, c: Clip, s: number, e: number, min: number): void {
  const end = clipEnd(c);
  const ns = mapTime(c.start, s, e);
  const ne = mapTime(end, s, e);
  const ws = c.caption!.words;
  if (ws?.length) {
    const kept: CaptionWord[] = [];
    for (const w of ws) {
      const a = c.start + w.t0;
      const b = c.start + w.t1;
      const mid = (a + b) / 2;
      if (mid > s && mid < e) continue;
      kept.push({ w: w.w, t0: mapTime(a, s, e) - ns, t1: mapTime(b, s, e) - ns });
    }
    if (!kept.length || ne - ns < min) {
      p.clips = p.clips.filter((x) => x !== c);
      return;
    }
    c.caption = { ...c.caption!, words: kept };
    if (c.text) c.text = { ...c.text, content: joinWords(kept.map((w) => w.w)) };
  } else {
    // A line without word times: the words whose shared-out time falls inside go.
    const spread = spreadLine(c.text?.content ?? '', c.start, end);
    if (spread.length) {
      const kept = spread.filter((w) => {
        const mid = (w.t0 + w.t1) / 2;
        return !(mid > s && mid < e);
      });
      if (!kept.length || ne - ns < min) {
        p.clips = p.clips.filter((x) => x !== c);
        return;
      }
      if (c.text && kept.length < spread.length) c.text = { ...c.text, content: kept.map((w) => w.w).join(' ') };
    } else if (ne - ns < min) {
      p.clips = p.clips.filter((x) => x !== c);
      return;
    }
  }
  c.start = ns;
  c.duration = ne - ns;
}
