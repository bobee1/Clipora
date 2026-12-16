/**
 * Text to speech: the voices, how text is split into pieces the voice model reads well, and which audio clip
 * speaks which text clip. The speech itself is made in the browser (apps/web, engine/ttsWorker).
 */
import type { Clip, Id, Project } from './types';

export interface TtsVoice {
  /** The model's own voice file name. */
  id: string;
  name: string;
  gender: 'female' | 'male';
  /** A few words on how it sounds. */
  tone: string;
}

/** The ten voices of the speech model, under Clipora's own names. */
export const TTS_VOICES: TtsVoice[] = [
  { id: 'F1', name: 'Nova', gender: 'female', tone: 'Calm and clear' },
  { id: 'F2', name: 'Iris', gender: 'female', tone: 'Bright and lively' },
  { id: 'F3', name: 'Wren', gender: 'female', tone: 'Soft and warm' },
  { id: 'F4', name: 'Juno', gender: 'female', tone: 'Confident' },
  { id: 'F5', name: 'Pearl', gender: 'female', tone: 'Gentle storyteller' },
  { id: 'M1', name: 'Atlas', gender: 'male', tone: 'Deep and steady' },
  { id: 'M2', name: 'Felix', gender: 'male', tone: 'Friendly' },
  { id: 'M3', name: 'Rowan', gender: 'male', tone: 'Relaxed' },
  { id: 'M4', name: 'Hugo', gender: 'male', tone: 'Upbeat presenter' },
  { id: 'M5', name: 'Sage', gender: 'male', tone: 'Thoughtful narrator' },
];

export const DEFAULT_TTS_VOICE = 'F1';
export const TTS_SPEED_MIN = 0.8;
export const TTS_SPEED_MAX = 1.3;
/** The longest piece the voice model is given at once, in characters. */
export const TTS_PIECE_MAX = 220;
/** The pause put between pieces, in seconds. */
export const TTS_GAP = 0.18;

export const ttsVoice = (id: string): TtsVoice => TTS_VOICES.find((v) => v.id === id) ?? TTS_VOICES[0]!;
export const clampTtsSpeed = (s: number): number =>
  Math.min(TTS_SPEED_MAX, Math.max(TTS_SPEED_MIN, Number.isFinite(s) ? s : 1));

/** The words a text clip says: its text, or a template's lines in order. Line breaks read as pauses. */
export function clipSpeechText(c: Clip): string {
  const raw = c.textTemplate ? c.textTemplate.texts.join('. ') : (c.text?.content ?? '');
  return raw
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (/[.!?…:;,]$/.test(l) ? l : l + '.'))
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/\.\.\s*/g, '. ')
    .trim();
}

/** True when there are words to say (not just marks or emoji). */
export const hasWords = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);

/**
 * Splits text into pieces of at most `max` characters, at sentence ends where it can, then at commas, then at
 * spaces, so the voice reads each piece as a whole.
 */
export function speechPieces(text: string, max = TTS_PIECE_MAX): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)/g)?.map((s) => s.trim()).filter(Boolean) ?? [clean];
  const out: string[] = [];
  const push = (s: string) => {
    if (s.length <= max) return void out.push(s);
    const parts = s.split(/(?<=[,;:])\s+/);
    let cur = '';
    for (const part of parts) {
      if (part.length > max) {
        if (cur) out.push(cur), (cur = '');
        let line = '';
        for (const w of part.split(' ')) {
          if (line && (line + ' ' + w).length > max) out.push(line), (line = '');
          line = line ? line + ' ' + w : w.slice(0, max);
        }
        if (line) cur = line;
        continue;
      }
      if (cur && (cur + ' ' + part).length > max) out.push(cur), (cur = '');
      cur = cur ? cur + ' ' + part : part;
    }
    if (cur) out.push(cur);
  };
  // Short sentences are read together, so the voice keeps its flow.
  let group = '';
  for (const s of sentences) {
    if (s.length > max) {
      if (group) out.push(group), (group = '');
      push(s);
    } else if (group && (group + ' ' + s).length > max) {
      out.push(group);
      group = s;
    } else group = group ? group + ' ' + s : s;
  }
  if (group) out.push(group);
  return out.filter((s) => hasWords(s));
}

/** The speech clip made from a text clip, if there is one. */
export const speechFor = (p: Project, textId: Id): Clip | undefined =>
  p.clips.find((c) => c.kind === 'audio' && c.tts?.from === textId);

/** True when the text clip a speech clip was made from now says something else (or the voice should be redone). */
export function speechStale(p: Project, speech: Clip): boolean {
  if (!speech.tts?.from) return false;
  const src = p.clips.find((c) => c.id === speech.tts!.from);
  return !!src && clipSpeechText(src) !== speech.tts.text;
}

/** The text clips that can be spoken: those with words, in time order. */
export const speakableTexts = (p: Project): Clip[] =>
  p.clips
    .filter((c) => c.kind === 'text' && hasWords(clipSpeechText(c)))
    .sort((a, b) => a.start - b.start);
