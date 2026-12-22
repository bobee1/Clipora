import { hasNoSpaceScript, wordSegments } from './wordsplit';
import { captionClips } from './captions';
import type { Clip, Project } from './types';

/**
 * Key words in captions: the few words in each line that carry it (names, numbers, the less common words), drawn in
 * a colour of their own, as creator captions often are. Clipora picks them on the device with a simple score; each
 * line keeps its own list of words, so editing the text keeps the marks on the words that are still there, and a tap
 * on a word adds or takes it off.
 */

export const KEYWORD_COLOR = '#ffd400';

// Words that are almost never the point of a line, in the languages captions are most often in.
const STOP = new Set(
  (
    'a an the and or but if then so to of in on at by for from with as is are was were be been being am it its this that these those ' +
    'i me my we our you your he him his she her they them their there here what which who whom whose when where why how ' +
    'do does did done have has had not no yes just very really also too all any some more most much many one two ' +
    'can could will would shall should may might must about into over out up down off than like get got go going ' +
    "it's i'm you're we're they're don't can't won't isn't aren't that's let's ok okay oh um uh " +
    'el la los las un una y o de del en que es por con para se lo le su al ' +
    'le les des du et est en une pour dans ce qui pas ' +
    'der die das und ist ein eine nicht zu mit den dem'
  ).split(/\s+/),
);

/** The words of a text, with where each sits: letters, digits and joined parts such as don't or 9.99, or 50%. */
export function textWords(text: string): { w: string; start: number; end: number }[] {
  const out: { w: string; start: number; end: number }[] = [];
  const re = /[\p{L}\p{N}]+(?:['’.,][\p{L}\p{N}]+)*%?/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    // A run in a script without spaces holds several words: the word finder separates them.
    if (hasNoSpaceScript(m[0])) {
      for (const sg of wordSegments(m[0])) if (sg.word) out.push({ w: sg.text, start: m.index + sg.index, end: m.index + sg.index + sg.text.length });
    } else out.push({ w: m[0], start: m.index, end: m.index + m[0].length });
  }
  return out;
}

const norm = (w: string) => w.toLowerCase().replace(/’/g, "'");

/** How much a word looks like the point of its line, 0 for one that never is. `rare` is 0 (in every line) to 1. */
export function keywordScore(word: string, first: boolean, rare = 0.5): number {
  const n = norm(word);
  if (STOP.has(n)) return 0;
  const digits = /\p{N}/u.test(word);
  if (!digits && [...n].length < 3) return 0;
  let s = Math.min(1, [...n].length / 9) * 2 + rare * 1.5;
  if (digits) s += 2.5;
  if (/%$/.test(word)) s += 0.5;
  // A capital inside a line is usually a name.
  if (!first && /^\p{Lu}/u.test(word)) s += 1.5;
  if (word.length > 1 && word === word.toUpperCase() && /\p{L}/u.test(word)) s += 1;
  return s;
}

/**
 * Picks the key words of each line of a caption set: one for a short line, up to one in four words for a long one,
 * each the best scoring and above a floor, so a line of small words gets none.
 */
export function pickKeywords(lines: string[]): string[][] {
  const seen = new Map<string, number>();
  const words = lines.map((t) => textWords(t));
  for (const ws of words) for (const n of new Set(ws.map((x) => norm(x.w)))) seen.set(n, (seen.get(n) ?? 0) + 1);
  const many = Math.max(1, lines.length);
  return words.map((ws) => {
    const scored = ws
      .map((x, i) => ({ w: norm(x.w), s: keywordScore(x.w, i === 0, 1 - ((seen.get(norm(x.w)) ?? 1) - 1) / many) }))
      .filter((x) => x.s >= 2.6)
      .sort((a, b) => b.s - a.s);
    const most = Math.max(1, Math.floor(ws.length / 4));
    const out: string[] = [];
    for (const x of scored) {
      if (out.length >= most) break;
      if (!out.includes(x.w)) out.push(x.w);
    }
    return out;
  });
}

/** Where a line's key words are, as [start, end) in its text, every whole-word match in order. */
export function keywordRanges(text: string, keys: readonly string[] | undefined): [number, number][] {
  if (!keys?.length) return [];
  const want = new Set(keys.map(norm));
  return textWords(text)
    .filter((x) => want.has(norm(x.w)))
    .map((x) => [x.start, x.end] as [number, number]);
}

/** Puts picked key words on every line of a caption set, replacing what was there. Returns how many words. */
export function autoKeywords(p: Project, group: string): number {
  const cs = captionClips(p, group);
  const picks = pickKeywords(cs.map((c) => c.text?.content ?? ''));
  let n = 0;
  cs.forEach((c, i) => {
    const k = picks[i]!;
    if (k.length) c.caption!.keywords = k;
    else delete c.caption!.keywords;
    n += k.length;
  });
  return n;
}

export function clearKeywords(p: Project, group: string): boolean {
  let any = false;
  for (const c of captionClips(p, group)) {
    if (c.caption?.keywords) {
      delete c.caption.keywords;
      any = true;
    }
  }
  return any;
}

/** Adds or takes off one word of a caption line as a key word. */
export function toggleKeyword(c: Clip, word: string): boolean {
  if (!c.caption) return false;
  const n = norm(word);
  if (!n) return false;
  const cur = c.caption.keywords ?? [];
  const next = cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n];
  if (next.length) c.caption.keywords = next;
  else delete c.caption.keywords;
  return true;
}

/** Whether a word of a line is one of its key words. */
export function isKeyword(c: Clip, word: string): boolean {
  return !!c.caption?.keywords?.includes(norm(word));
}
