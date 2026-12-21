/**
 * Dub into English: hear a clip's speech, put each line into English, speak it in a voice, and place it where it was
 * said. Each stage can be swapped for a stand-in (tests, and the page where the models can't load).
 */
import {
  clipById,
  clipEnd,
  dubSlots,
  dubCaptionCues,
  DUB_GROUP,
  groupWords,
  hasWords,
  placeDub,
  removeDub,
  translationModel,
  translationRoute,
  ttsVoice,
  type CaptionWord,
  type Clip,
  type DubOriginal,
  type DubPiece,
  type Id,
  type Project,
} from '@clipora/core';
import { mixProjectAudio } from '../export/encode';
import { getMedia } from '../media/library';
import { wav } from '../media/samples';
import { addDerivedMedia } from './actions';
import { placeCaptions } from './captionActions';
import { createStore, useStore } from './createStore';
import { edit, editor, toast } from './editor';
import { speechFromWorker, to16k } from './speechActions';
import { translator } from './translateActions';
import { speak, toBuffer } from './ttsActions';

export interface DubOptions {
  /** The language spoken in the clip, or 'auto' to let the speech model find it. */
  lang: string;
  voice: string;
  original: DubOriginal;
  captions: boolean;
}

interface DubJob {
  phase: 'idle' | 'working';
  progress: number;
  label: string;
  /** The clip being dubbed. */
  clip: Id | null;
}
export const dubJob = createStore<DubJob>({ phase: 'idle', progress: 0, label: '', clip: null });
export const useDubJob = <T,>(sel: (s: DubJob) => T) => useStore(dubJob, sel);

/** The three stages; tests swap them for stand-ins. */
export const dubber = {
  listen: (audio: Float32Array, lang: string | null, task: 'transcribe' | 'translate', on: (stage: 'download' | 'listen', p: number) => void) =>
    speechFromWorker(audio, lang, on, task),
  translate: (model: string, texts: string[], on: (stage: 'download' | 'translate', p: number) => void) => translator.run(model, texts, on),
  speak: (text: string, voice: string, on: (stage: 'download' | 'speak', p: number) => void) => speak(text, voice, 1, on),
};

/** True when the speech model should write English itself: the language is unknown, or has no translation model. */
export function dubByListening(lang: string): boolean {
  return lang === 'auto' || (lang !== 'en' && !translationRoute(lang, 'en'));
}

let job = 0;
export function stopDub(): void {
  if (dubJob.get().phase === 'idle') return;
  job++;
  dubJob.set({ phase: 'idle', progress: 0, label: '', clip: null });
}

const hasSound = (c: Clip) => (c.kind === 'video' || c.kind === 'audio') && !c.muted;

/** The clip's own sound as 16 kHz mono, from its start to its end. */
async function clipSound(p: Project, c: Clip): Promise<Float32Array | null> {
  const only: Project = { ...structuredClone(p), clips: [structuredClone({ ...c, volume: { value: 1 } })] };
  const mix = await mixProjectAudio(only, c.start, clipEnd(c));
  return mix ? to16k(mix) : null;
}

/** Dubs a clip into English. Returns the number of lines placed (0 when it stopped or found no speech). */
export async function dubClip(id: Id, o: DubOptions): Promise<number> {
  if (dubJob.get().phase !== 'idle') return 0;
  const p0 = editor.get().project;
  const c0 = clipById(p0, id);
  if (!c0 || !hasSound(c0)) {
    toast('Pick a video or audio clip with sound to dub.', 5000);
    return 0;
  }
  const my = ++job;
  const alive = () => job === my;
  const set = (progress: number, label: string) => alive() && dubJob.set({ progress, label });
  dubJob.set({ phase: 'working', progress: 0, label: 'Getting the sound ready', clip: id });
  try {
    // The sound as it was before an earlier dub lowered it.
    const audio = await clipSound(p0, c0);
    if (!alive()) return 0;
    if (!audio) throw new Error('This clip has no sound to dub');
    // 1. Listen: 0 to 35%.
    const byEar = dubByListening(o.lang);
    const words: CaptionWord[] = await dubber.listen(audio, o.lang === 'auto' ? null : o.lang, byEar ? 'translate' : 'transcribe', (stage, x) =>
      set(stage === 'download' ? x * 0.15 : 0.15 + x * 0.2, stage === 'download' ? 'Loading the speech model' : 'Listening'),
    );
    if (!alive()) return 0;
    const cues = groupWords(words, DUB_GROUP);
    if (!cues.length) {
      toast('No speech was heard in this clip.', 5000);
      return 0;
    }
    // 2. Into English: 35 to 50%.
    let texts = cues.map((q) => q.text.replace(/\s*\n\s*/g, ' '));
    if (!byEar && o.lang !== 'en') {
      const route = translationRoute(o.lang, 'en')!;
      for (const pair of route) {
        texts = await dubber.translate(translationModel(pair), texts, (stage, x) =>
          set(0.35 + (stage === 'download' ? x * 0.07 : 0.07 + x * 0.08), stage === 'download' ? 'Loading the translation model' : 'Putting it into English'),
        );
        if (!alive()) return 0;
      }
    }
    // 3. Speak each line: 50 to 98%.
    const slots = dubSlots(
      cues.map((q, i) => ({ start: q.start + c0.start, text: texts[i] ?? '' })),
      clipEnd(c0),
    );
    const name = ttsVoice(o.voice).name;
    const pieces: DubPiece[] = [];
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i]!;
      if (!hasWords(s.text)) continue;
      const out = await dubber.speak(s.text, o.voice, (stage, x) =>
        set(0.5 + ((i + (stage === 'download' ? x * 0.3 : 0.3 + x * 0.7)) / slots.length) * 0.48, stage === 'download' ? 'Loading the voice' : `Speaking line ${i + 1} of ${slots.length}`),
      );
      if (!alive()) return 0;
      const file = new File([wav(toBuffer(out.audio, out.rate))], `English dub ${i + 1} – ${s.text.slice(0, 32)}.wav`, { type: 'audio/wav' });
      const asset = await addDerivedMedia(file, { tts: true });
      if (!alive()) return 0;
      pieces.push({ text: s.text, at: s.at, until: s.until, mediaId: asset.id, duration: getMedia(asset.id)?.asset.duration ?? out.audio.length / out.rate });
    }
    if (!pieces.length) {
      toast('No speech was heard in this clip.', 5000);
      return 0;
    }
    let placed = 0;
    edit((d) => {
      const src = clipById(d, id);
      if (!src) return false;
      // An earlier dub, its captions and the lowered sound come off first.
      removeDub(d, id);
      const made = placeDub(d, id, pieces, { lang: o.lang, voice: o.voice, original: o.original });
      placed = made.length;
      if (o.captions && made.length) {
        // Captions follow the English as it is spoken, in short pieces.
        const caps = placeCaptions(
          d,
          dubCaptionCues(made.map((m) => ({ text: pieces.find((x) => x.mediaId === m.mediaId)?.text ?? '', start: m.start, end: m.start + m.duration }))),
          'auto',
          false,
          0,
        );
        for (const m of caps) m.caption!.lang = 'en';
        const src = clipById(d, id);
        if (src?.dub && caps[0]) src.dub.captions = caps[0].caption!.group;
      }
    }, [id]);
    if (placed) toast(`Dubbed into English in ${name}'s voice: ${placed} ${placed === 1 ? 'line' : 'lines'}`);
    return placed;
  } catch (e) {
    if (!alive()) return 0;
    const msg = (e as Error)?.message || String(e);
    console.warn('Dub stopped:', msg);
    toast(
      /fetch|network|load|Failed to|404|CORS|Content Security/i.test(msg)
        ? 'The speech, translation or voice model could not be downloaded here. Dubbing needs Clipora running from its own address.'
        : 'The dub stopped: ' + msg,
      7000,
    );
    return 0;
  } finally {
    if (alive()) dubJob.set({ phase: 'idle', progress: 0, label: '', clip: null });
  }
}

/** Takes a clip's dub off (its speech, its captions) and puts its sound back. */
export function undub(id: Id): boolean {
  return edit((d) => removeDub(d, id));
}
