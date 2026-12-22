/**
 * Translating captions. Each caption line is translated on the device by a small translation model for one pair of
 * languages; where there is no model for the pair, the line goes through English, and where neither works (since
 * step 126) through M2M-100, one larger model that reads and writes all of Clipora's languages. The translated lines keep the
 * times of the lines they came from, so a translated set can stand in for the original or sit under it as a
 * second language (bilingual captions).
 */
import { captionClips, type CaptionWord, type Cue } from './captions';
import { spreadLine } from './transcript';
import { clipEnd } from './timeline';
import type { Project } from './types';

/** Languages captions can be translated from or to. */
export const TRANSLATE_LANGUAGES: { id: string; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Spanish' },
  { id: 'fr', label: 'French' },
  { id: 'pt', label: 'Portuguese' },
  { id: 'de', label: 'German' },
  { id: 'it', label: 'Italian' },
  { id: 'nl', label: 'Dutch' },
  { id: 'ro', label: 'Romanian' },
  { id: 'sv', label: 'Swedish' },
  { id: 'da', label: 'Danish' },
  { id: 'fi', label: 'Finnish' },
  { id: 'pl', label: 'Polish' },
  { id: 'cs', label: 'Czech' },
  { id: 'hu', label: 'Hungarian' },
  { id: 'ru', label: 'Russian' },
  { id: 'uk', label: 'Ukrainian' },
  { id: 'tr', label: 'Turkish' },
  { id: 'ar', label: 'Arabic' },
  { id: 'hi', label: 'Hindi' },
  { id: 'id', label: 'Indonesian' },
  { id: 'vi', label: 'Vietnamese' },
  { id: 'th', label: 'Thai' },
  { id: 'zh', label: 'Chinese' },
  { id: 'ja', label: 'Japanese' },
  { id: 'ko', label: 'Korean' },
  { id: 'af', label: 'Afrikaans' },
  // Added in step 126, through M2M-100.
  { id: 'bg', label: 'Bulgarian' },
  { id: 'hr', label: 'Croatian' },
  { id: 'el', label: 'Greek' },
  { id: 'et', label: 'Estonian' },
  { id: 'lv', label: 'Latvian' },
  { id: 'lt', label: 'Lithuanian' },
  { id: 'sk', label: 'Slovak' },
  { id: 'sl', label: 'Slovenian' },
];

export const languageName = (id: string) => TRANSLATE_LANGUAGES.find((l) => l.id === id)?.label ?? id;

/** The language pairs that have a translation model (from-to). */
export const TRANSLATION_PAIRS = new Set([
  // Into English.
  ...['af', 'ar', 'cs', 'da', 'de', 'es', 'fi', 'fr', 'hi', 'hu', 'id', 'it', 'ja', 'ko', 'nl', 'pl', 'ru', 'sv', 'th', 'tr', 'uk', 'vi', 'zh'].map((l) => `${l}-en`),
  // Out of English.
  ...['af', 'ar', 'cs', 'da', 'de', 'es', 'fi', 'fr', 'hi', 'hu', 'id', 'it', 'nl', 'ro', 'ru', 'sv', 'uk', 'vi', 'zh'].map((l) => `en-${l}`),
  // Between two other languages.
  'da-de', 'de-es', 'de-fr', 'es-de', 'es-fr', 'es-it', 'es-ru', 'fi-de', 'fr-de', 'fr-es', 'fr-ro', 'fr-ru', 'it-es', 'it-fr', 'nl-fr', 'ro-fr', 'ru-es', 'ru-fr', 'ru-uk', 'uk-ru',
]);

/** The model for one pair of languages. */
export const translationModel = (pair: string) => `Xenova/opus-mt-${pair}`;

/** The pairs a line goes through to get from one language to another, or null when Clipora can't translate it. */
export function translationRoute(from: string, to: string): string[] | null {
  if (from === to) return [];
  if (TRANSLATION_PAIRS.has(`${from}-${to}`)) return [`${from}-${to}`];
  if (from !== 'en' && to !== 'en' && TRANSLATION_PAIRS.has(`${from}-en`) && TRANSLATION_PAIRS.has(`en-${to}`)) return [`${from}-en`, `en-${to}`];
  return null;
}

/** The model that writes Portuguese (and other Romance languages) from English; it needs to be told which. */
export const ROMANCE_MODEL = 'Xenova/opus-mt-en-ROMANCE';

/** M2M-100 (418M, MIT licence): one model that translates between any two of Clipora's languages, told both per line. */
export const M2M_MODEL = 'Xenova/m2m100_418M';
/** The tag a line carries for M2M-100: which language it is in and which to write. */
export const m2mTag = (from: string, to: string) => `<<m2m:${from}:${to}>> `;
/** Clipora's languages that M2M-100 reads and writes (all of them). */
const M2M_CODES = new Set(TRANSLATE_LANGUAGES.map((l) => l.id));

/** One translation step: the model, and a tag to put before each line for models that write several languages. */
export interface TranslationStep {
  model: string;
  prefix?: string;
}

/**
 * The steps a line goes through from one language to another, or null when there is no way: a model for the pair,
 * or two through English, as before; English into Portuguese through the Romance model; any other pair through
 * M2M-100, which downloads about 630 MB the first time.
 */
export function translationSteps(from: string, to: string): TranslationStep[] | null {
  if (from === to) return [];
  if (from === 'en' && to === 'pt') return [{ model: ROMANCE_MODEL, prefix: '>>pt_br<< ' }];
  const r = translationRoute(from, to);
  if (r) return r.map((pair) => ({ model: translationModel(pair) }));
  if (M2M_CODES.has(from) && M2M_CODES.has(to)) return [{ model: M2M_MODEL, prefix: m2mTag(from, to) }];
  return null;
}

/** Whether a way between two languages uses M2M-100 (so its first use downloads about 630 MB). */
export const usesM2M = (steps: TranslationStep[] | null) => !!steps?.some((s) => s.model === M2M_MODEL);

/** A guess at the language of some text from its letters: the script for most, English for Latin letters. */
export function guessLanguage(text: string): string {
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const letters = count(/\p{L}/gu) || 1;
  const share = (re: RegExp) => count(re) / letters;
  if (share(/[\u3040-\u30ff]/g) > 0.1) return 'ja';
  if (share(/[\uac00-\ud7af]/g) > 0.3) return 'ko';
  if (share(/\p{Script=Han}/gu) > 0.3) return 'zh';
  if (share(/\p{Script=Cyrillic}/gu) > 0.5) return /[іїєґ]/i.test(text) ? 'uk' : 'ru';
  if (share(/\p{Script=Arabic}/gu) > 0.5) return 'ar';
  if (share(/\p{Script=Devanagari}/gu) > 0.5) return 'hi';
  if (share(/\p{Script=Thai}/gu) > 0.5) return 'th';
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const hits = (list: string[]) => words.filter((w) => list.includes(w)).length;
  const scores: [string, number][] = [
    ['en', hits(['the', 'and', 'is', 'you', 'to', 'of', 'it', 'this', 'that', 'we', 'i', 'a', 'in'])],
    ['es', hits(['el', 'la', 'que', 'de', 'y', 'es', 'los', 'por', 'una', 'con', 'para', 'muy', 'pero'])],
    ['fr', hits(['le', 'la', 'les', 'et', 'est', 'des', 'une', 'que', 'pas', 'pour', 'je', 'nous', 'vous'])],
    ['de', hits(['der', 'die', 'das', 'und', 'ist', 'nicht', 'ich', 'wir', 'sie', 'ein', 'eine', 'zu', 'mit'])],
    ['it', hits(['il', 'che', 'di', 'e', 'non', 'per', 'una', 'sono', 'gli', 'della', 'questo', 'ciao'])],
    ['nl', hits(['de', 'het', 'een', 'en', 'is', 'niet', 'ik', 'wij', 'dat', 'van', 'met', 'voor'])],
  ];
  scores.sort((a, b) => b[1] - a[1]);
  return scores[0]![1] > 0 ? scores[0]![0] : 'en';
}

/** The language a caption set is in: what it was marked with, or a guess from its words. */
export function captionLanguage(p: Project, group: string): string {
  const lines = captionClips(p, group);
  const marked = lines.find((c) => c.caption?.lang)?.caption?.lang;
  return marked ?? guessLanguage(lines.map((c) => c.text?.content ?? '').join(' '));
}

/**
 * A caption set's lines, with the translated text in place of each line's own, as cues on the timeline. Lines that
 * had word times get word times again, spread over the line by length, so the spoken-word highlight still moves.
 */
export function translatedCues(p: Project, group: string, texts: string[]): Cue[] {
  const lines = captionClips(p, group);
  return lines.map((c, i) => {
    const text = (texts[i] ?? c.text?.content ?? '').trim();
    const cue: Cue = { start: c.start, end: clipEnd(c), text };
    if (c.caption?.words?.length) cue.words = spreadLine(text.replace(/\n/g, ' '), c.start, clipEnd(c)) as CaptionWord[];
    return cue;
  });
}

/** Turns a translation model's answer back into a caption line: one line of text, tidied. */
export function tidyTranslation(s: string): string {
  const cjk = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\u3000-\\u303f\\uff00-\\uffef]';
  return s
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?;:])/g, '$1')
    // Chinese and Japanese take no spaces between words or after their marks, and a comma between them is full width.
    .replace(new RegExp(`(${cjk})\\s+(?=${cjk})`, 'gu'), '$1')
    .replace(/(\p{Script=Han}),\s*(?=\p{Script=Han})/gu, '$1，')
    .trim();
}
