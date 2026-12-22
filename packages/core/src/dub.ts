/**
 * Dubbing: a clip's speech is heard, put into another language (31 in all), and spoken again by a voice,
 * one line at a time, each line placed where it was said. The original speech is lowered, muted or kept, and the
 * new lines can also go on as captions. Everything the dub adds is marked, so it can be taken off again in one go.
 */
import { createClip } from './project';
import { addClip, clipById } from './timeline';
import { M2M_MODEL, ROMANCE_MODEL, TRANSLATION_PAIRS, m2mTag, translationModel, translationRoute } from './translate';
import { hasNoSpaceScript, noSpaceWords, textWidth } from './wordsplit';
import type { Animated, Clip, Id, Project } from './types';

export type DubOriginal = 'lower' | 'mute' | 'keep';

/** What a clip's dub was made with, kept on the clip that was dubbed. */
export interface ClipDub {
  /** The language that was heard ('auto' when it was found by the speech model). */
  lang: string;
  voice: string;
  original: DubOriginal;
  /** The clip's volume before the dub, to put back when the dub comes off. */
  volume: Animated;
  /** The captions' group, when they were added. */
  captions?: string;
  lines: number;
  /** The language it was dubbed into; English when absent (dubs made before step 117). */
  to?: string;
}

/** Languages a clip can be dubbed into: those the voices speak. */
export const DUB_LANGUAGES: readonly { id: string; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Spanish' },
  { id: 'fr', label: 'French' },
  { id: 'pt', label: 'Portuguese' },
  // Since step 121, spoken by the third voice model and reached by a translation model from English: a model for
  // the pair where one runs here, otherwise (steps 123 and 124) a model that writes many languages.
  { id: 'ar', label: 'Arabic' },
  { id: 'bg', label: 'Bulgarian' },
  { id: 'hr', label: 'Croatian' },
  { id: 'cs', label: 'Czech' },
  { id: 'da', label: 'Danish' },
  { id: 'nl', label: 'Dutch' },
  { id: 'et', label: 'Estonian' },
  { id: 'fi', label: 'Finnish' },
  { id: 'de', label: 'German' },
  { id: 'el', label: 'Greek' },
  { id: 'hi', label: 'Hindi' },
  { id: 'hu', label: 'Hungarian' },
  { id: 'id', label: 'Indonesian' },
  { id: 'it', label: 'Italian' },
  { id: 'ja', label: 'Japanese' },
  { id: 'ko', label: 'Korean' },
  { id: 'lv', label: 'Latvian' },
  { id: 'lt', label: 'Lithuanian' },
  { id: 'pl', label: 'Polish' },
  { id: 'ro', label: 'Romanian' },
  { id: 'ru', label: 'Russian' },
  { id: 'sk', label: 'Slovak' },
  { id: 'sl', label: 'Slovenian' },
  { id: 'sv', label: 'Swedish' },
  { id: 'tr', label: 'Turkish' },
  { id: 'uk', label: 'Ukrainian' },
  { id: 'vi', label: 'Vietnamese' },
];

/** Dub languages spoken by the third voice model, which downloads about 400 MB the first time. */
export const DUB_S3_LANGS = DUB_LANGUAGES.map((l) => l.id).filter((id) => !['en', 'es', 'fr', 'pt'].includes(id));

export const dubLanguageName = (id: string | undefined) => DUB_LANGUAGES.find((l) => l.id === (id ?? 'en'))?.label ?? 'English';

/** One translation step of a dub: the model, and a tag to put before each line for models that write several languages. */
export interface DubStep {
  model: string;
  prefix?: string;
}



/* Japanese, Korean and ten more are written by M2M-100 (M2M_MODEL in translate.ts), told the languages per line. */
/** Dub languages reached through M2M-100, which downloads about 630 MB the first time (ten added in step 124). */
export const DUB_M2M_LANGS = ['ja', 'ko', 'bg', 'hr', 'et', 'el', 'lv', 'lt', 'pl', 'sk', 'sl', 'tr'];


/**
 * The translation steps from the language heard to the language of the dub, or null when there is no way. Portuguese
 * comes from English through the Romance model; any other pair goes the way captions are translated.
 */
export function dubRoute(from: string, to: string): DubStep[] | null {
  if (from === to) return [];
  if (to === 'pt') {
    const toEn = from === 'en' ? [] : translationRoute(from, 'en');
    return toEn ? [...toEn.map((pair) => ({ model: translationModel(pair) })), { model: ROMANCE_MODEL, prefix: '>>pt_br<< ' }] : null;
  }
  if (DUB_M2M_LANGS.includes(to)) {
    const toEn = from === 'en' ? [] : translationRoute(from, 'en');
    return toEn ? [...toEn.map((pair) => ({ model: translationModel(pair) })), { model: M2M_MODEL, prefix: m2mTag('en', to) }] : null;
  }
  if (!DUB_LANGUAGES.some((l) => l.id === to)) return null;
  const r = translationRoute(from, to);
  return r ? r.map((pair) => ({ model: translationModel(pair) })) : null;
}

/**
 * True when the speech model should write English itself first: the language heard is unknown, or there is no
 * way from it to the language of the dub. From English, every dub language has a way.
 */
export function dubHearsEnglish(from: string, to: string): boolean {
  return from === 'auto' || (from !== 'en' && from !== to && !dubRoute(from, to));
}

/** Whether a pair of languages has a model, for tests and the panel. */
export const hasTranslationPair = (pair: string) => TRANSLATION_PAIRS.has(pair);

/** How loud the original speech is kept under the dub when lowered. */
export const DUB_LOWER = 0.15;
/** The most a line is sped up to fit before the next one starts. */
export const DUB_MAX_SPEED = 1.35;

/** One English line to place: when it was said (timeline seconds) and its speech. */
export interface DubPiece {
  text: string;
  /** When the line was said, and when the next one starts (or the clip ends). */
  at: number;
  until: number;
  mediaId: string;
  /** Length of the speech in seconds. */
  duration: number;
}

/** How much to speed a line up so it fits its time: 1 when it already fits, at most DUB_MAX_SPEED. */
export function dubSpeed(speech: number, room: number): number {
  if (!(speech > 0) || !(room > 0)) return 1;
  return Math.min(DUB_MAX_SPEED, Math.max(1, speech / room));
}

/** Lines that become dub pieces: each runs until the next starts, the last until `end`. */
export function dubSlots(cues: { start: number; text: string }[], end: number): { text: string; at: number; until: number }[] {
  const s = cues.filter((c) => c.text.trim()).sort((a, b) => a.start - b.start);
  return s.map((c, i) => ({ text: c.text.trim().replace(/\s*\n\s*/g, ' '), at: c.start, until: i + 1 < s.length ? s[i + 1]!.start : Math.max(end, c.start + 0.5) }));
}

const snap = (t: number, fps: number) => Math.round(t * fps) / fps;

/**
 * Puts the English speech on a new audio track, each line at the time it was said, sped up to fit where needed, and
 * never over the line before it. The dubbed clip's own sound is lowered, muted or kept.
 */
export function placeDub(p: Project, sourceId: Id, pieces: DubPiece[], o: { lang: string; voice: string; original: DubOriginal; captions?: string; to?: string }): Clip[] {
  const src = clipById(p, sourceId);
  if (!src || !pieces.length) return [];
  removeDub(p, sourceId);
  const made: Clip[] = [];
  let track: Id | undefined;
  let free = 0;
  for (const pc of [...pieces].sort((a, b) => a.at - b.at)) {
    const at = Math.max(pc.at, free);
    const speed = dubSpeed(pc.duration, pc.until - at);
    const c = createClip('audio', { name: `${dubLanguageName(o.to)}: ${pc.text.slice(0, 40)}`, mediaId: pc.mediaId, duration: Math.max(1 / p.fps, snap(pc.duration / speed, p.fps)) });
    c.speed = speed;
    c.dubOf = sourceId;
    addClip(p, c, { at: snap(at, p.fps), trackId: track, toMain: false });
    track ??= c.trackId;
    free = c.start + c.duration;
    made.push(c);
  }
  const before = structuredClone(src.volume);
  if (o.original !== 'keep') {
    const k = o.original === 'mute' ? 0 : DUB_LOWER;
    src.volume = { value: +(src.volume.value * k).toFixed(4) };
  }
  src.dub = {
    lang: o.lang,
    voice: o.voice,
    original: o.original,
    volume: before,
    lines: made.length,
    ...(o.captions ? { captions: o.captions } : {}),
    ...(o.to && o.to !== 'en' ? { to: o.to } : {}),
  };
  return made;
}

/** Takes a dub off: its speech, its captions and the lowered sound. */
export function removeDub(p: Project, sourceId: Id): boolean {
  const src = clipById(p, sourceId);
  const had = p.clips.some((c) => c.dubOf === sourceId);
  if (!src?.dub && !had) return false;
  const tracks = new Set(p.clips.filter((c) => c.dubOf === sourceId || (src?.dub?.captions && c.caption?.group === src.dub.captions)).map((c) => c.trackId));
  p.clips = p.clips.filter((c) => c.dubOf !== sourceId && !(src?.dub?.captions && c.caption?.group === src.dub.captions));
  p.tracks = p.tracks.filter((t) => !tracks.has(t.id) || p.clips.some((c) => c.trackId === t.id));
  if (src?.dub) {
    src.volume = structuredClone(src.dub.volume);
    delete src.dub;
  }
  return true;
}

/** How heard words are grouped into dub lines: whole sentences, up to about 90 characters or 8 seconds. */
export const DUB_GROUP = { maxChars: 90, maxDuration: 8, pause: 0.7 };

/**
 * Caption lines for a dub: each spoken English line cut into pieces of at most `max` characters at word breaks,
 * timed across the time it is spoken, in step with the share of the letters in each piece.
 */
export function dubCaptionCues(lines: { text: string; start: number; end: number }[], max = 42): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  for (const l of lines) {
    // Chinese, Japanese and Thai have no spaces between words: there a piece can end after any word the word
    // finder gives (spaces and marks stay with the word before them), and the pieces are chosen together.
    const joined = hasNoSpaceScript(l.text);
    let parts: string[];
    if (joined) parts = evenPieces(noSpaceWords(l.text.trim()), max);
    else {
      parts = [];
      let cur = '';
      for (const w of l.text.split(/\s+/).filter(Boolean)) {
        if (cur && textWidth(cur + ' ' + w) > max) {
          parts.push(cur);
          cur = w;
        } else cur = cur ? cur + ' ' + w : w;
      }
      if (cur) parts.push(cur);
    }
    const total = parts.reduce((a, b) => a + textWidth(b), 0) || 1;
    let t = l.start;
    for (const pt of parts) {
      const d = ((l.end - l.start) * textWidth(pt)) / total;
      out.push({ start: t, end: t + d, text: pt });
      t += d;
    }
  }
  return out;
}

/**
 * Cuts a line of words (for a script without spaces) into pieces no wider than `max`, all about the same width,
 * preferring to end a piece after a space, a mark or a Japanese particle, and never starting one with a mark.
 * Each way of cutting is scored and the best kept, so no piece is left with a word or two.
 */
function evenPieces(units: string[], max: number): string[] {
  const n = units.length;
  if (!n) return [];
  const w = units.map((u) => textWidth(u));
  const total = w.reduce((a, b) => a + b, 0);
  if (total <= max) return [units.join('').trim()];
  const target = total / Math.ceil(total / max);
  const good = (i: number) => /\s$/.test(units[i]!) || BREAK_AFTER.test([...units[i]!.trim()].pop() ?? '');
  // best[j]: the lowest score for cutting the first j units; from[j]: where its last piece starts.
  const best = new Array<number>(n + 1).fill(Infinity);
  const from = new Array<number>(n + 1).fill(-1);
  best[0] = 0;
  for (let j = 1; j <= n; j++) {
    let width = 0;
    for (let i = j - 1; i >= 0; i--) {
      width += w[i]!;
      if (width > max && i < j - 1) break;
      if (i > 0 && NO_START.test(units[i]!.trim())) continue;
      if (best[i] === Infinity) continue;
      const end = j === n || good(j - 1) ? 0 : (target * 0.3) ** 2;
      const score = best[i]! + (target - width) ** 2 + end + (target * 0.5) ** 2;
      if (score < best[j]!) {
        best[j] = score;
        from[j] = i;
      }
    }
  }
  const parts: string[] = [];
  for (let j = n; j > 0; j = from[j]!) parts.unshift(units.slice(from[j]!, j).join('').trim());
  return parts.filter(Boolean);
}

/** Marks that don't begin a line in Japanese or Chinese: they stay with the word before them. */
const NO_START = /^[、。，．！？）」』ー…・ぁぃぅぇぉっゃゅょァィゥェォッャュョ]/u;
/** Marks and particles after which a Japanese caption piece can end. */
const BREAK_AFTER = /[、。！？，はがをにもへ]/u;

/** The dub lines of a clip, in order. */
export const dubClips = (p: Project, sourceId: Id): Clip[] => p.clips.filter((c) => c.dubOf === sourceId).sort((a, b) => a.start - b.start);
