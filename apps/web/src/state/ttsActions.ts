import { workerBase } from './modelSource';
/**
 * Text to speech: text clips are read aloud by the voice model in its own thread, and the speech goes on an audio
 * track under the text, linked to it so it can be redone when the words change.
 */
import {
  TTS_GAP,
  addClip,
  clampTtsSpeed,
  clipById,
  clipSpeechText,
  createClip,
  hasWords,
  speakableTexts,
  speechFor,
  speechPieces,
  ttsVoice,
  DEFAULT_TTS_VOICE,
  type Clip,
  type Project, wholeFrames } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, toast } from './editor';
import { addDerivedMedia } from './actions';
import { getMedia } from '../media/library';
import { wav } from '../media/samples';
import type { TtsIn, TtsOut } from '../engine/ttsWorker';
import { downloadNote } from '../platform/offline';
import { ASLEEP_NOTE, previewAudio, previewAwake } from '../platform/previewAudio';

/** Denoising steps per piece: more is cleaner but slower. */
export const TTS_STEPS = 8;

interface TtsPrefs {
  voice: string;
  speed: number;
  /** Read every text clip, not only the selected one. */
  all: boolean;
  /** Make each text clip last as long as its speech. */
  fit: boolean;
}
interface TtsJob {
  phase: 'idle' | 'working';
  progress: number;
  label: string;
  /** The voice being previewed, if any. */
  playing: string | null;
  /** The voice whose sample is being made. */
  sampling: string | null;
}

const PREFS_KEY = 'clipora.tts';
function loadPrefs(): TtsPrefs {
  const d: TtsPrefs = { voice: DEFAULT_TTS_VOICE, speed: 1, all: false, fit: false };
  try {
    const s = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<TtsPrefs>;
    return { voice: ttsVoice(s.voice ?? d.voice).id, speed: clampTtsSpeed(s.speed ?? 1), all: !!s.all, fit: !!s.fit };
  } catch {
    return d;
  }
}

export const ttsPrefs = createStore<TtsPrefs>(loadPrefs());
export const useTtsPrefs = <T,>(sel: (s: TtsPrefs) => T) => useStore(ttsPrefs, sel);
export function setTtsPrefs(p: Partial<TtsPrefs>): void {
  ttsPrefs.set(p);
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(ttsPrefs.get()));
  } catch {
    /* private mode */
  }
}

export const ttsJob = createStore<TtsJob>({ phase: 'idle', progress: 0, label: '', playing: null, sampling: null });
export const useTtsJob = <T,>(sel: (s: TtsJob) => T) => useStore(ttsJob, sel);

let worker: Worker | null = null;
let runId = 0;
/** Counts speech jobs, so a stopped one leaves no trace. */
let job = 0;
function getWorker(): Worker {
  if (!worker) worker = new Worker(new URL('../engine/ttsWorker.ts', import.meta.url), { type: 'module' });
  return worker;
}

/** Reads text aloud in the voice thread. Resolves with the speech as mono samples. */
export function speak(
  text: string,
  voice: string,
  speed: number,
  onProgress: (stage: 'download' | 'speak', p: number) => void = () => {},
  lang = 'en',
): Promise<{ audio: Float32Array; rate: number }> {
  const pieces = speechPieces(text);
  if (!pieces.length) return Promise.reject(new Error('There are no words to read'));
  const id = ++runId;
  const w = getWorker();
  return new Promise((resolve, reject) => {
    const on = (ev: MessageEvent<TtsOut>) => {
      const m = ev.data;
      if (m.id !== id) return;
      if (m.type === 'progress') onProgress(m.stage, m.progress);
      else {
        w.removeEventListener('message', on);
        if (m.type === 'done') resolve({ audio: levelSpeech(m.audio), rate: m.rate });
        else reject(new Error(m.message));
      }
    };
    w.addEventListener('message', on);
    w.addEventListener('error', (e) => reject(new Error('Failed to start the voice engine' + (e.message ? ': ' + e.message : ''))), { once: true });
    const base = workerBase();
    w.postMessage({ type: 'run', id, pieces, voice, speed: clampTtsSpeed(speed), steps: TTS_STEPS, gap: TTS_GAP, base, ...(lang !== 'en' ? { lang } : {}) } satisfies TtsIn);
  });
}

/** Brings speech up to a steady level: peaks at about -1 dB, never boosted more than four times. */
export function levelSpeech(audio: Float32Array): Float32Array {
  let peak = 0;
  for (let i = 0; i < audio.length; i++) peak = Math.max(peak, Math.abs(audio[i]!));
  if (peak < 1e-4) return audio;
  const g = Math.min(4, 0.89 / peak);
  for (let i = 0; i < audio.length; i++) audio[i] = audio[i]! * g;
  return audio;
}

export function toBuffer(audio: Float32Array, rate: number): AudioBuffer {
  // Two equal channels: the rest of Clipora (and its WAV writer) works in stereo.
  const b = new AudioBuffer({ length: Math.max(1, audio.length), sampleRate: rate, numberOfChannels: 2 });
  b.copyToChannel(audio as Float32Array<ArrayBuffer>, 0);
  b.copyToChannel(audio as Float32Array<ArrayBuffer>, 1);
  return b;
}

function failNote(e: unknown): string {
  const msg = (e as Error)?.message || String(e);
  console.warn('Text to speech stopped:', msg);
  return /fetch|network|Failed to load|Failed to start|404|CORS|Content Security|could not be downloaded|protobuf|onnx/i.test(msg)
    ? downloadNote('The voice model could not be downloaded here. Text to speech needs Clipora running from its own address.', msg)
    : 'Text to speech stopped: ' + msg;
}

// ---- voice samples ---------------------------------------------------------------------------------------------

const samples = new Map<string, AudioBuffer>();
let ctx: AudioContext | null = null;
let src: AudioBufferSourceNode | null = null;

export function stopVoicePreview(): void {
  if (src) {
    src.onended = null;
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
    src = null;
  }
  ttsJob.set({ playing: null });
}

/** Plays a short sample of a voice at the chosen speed, or stops it if it is the one playing. */
export async function previewVoice(voice: string): Promise<void> {
  // Before anything is awaited, while the browser still counts the click
  const audio = previewAudio();
  const was = ttsJob.get().playing;
  stopVoicePreview();
  if (was === voice || ttsJob.get().phase === 'working') return;
  const speed = ttsPrefs.get().speed;
  const key = `${voice}@${speed}`;
  let buf = samples.get(key);
  if (!buf) {
    ttsJob.set({ sampling: voice });
    try {
      const v = ttsVoice(voice);
      const out = await speak(`Hi, I'm ${v.name}. This is how I sound in Clipora.`, voice, speed);
      buf = toBuffer(out.audio, out.rate);
      samples.set(key, buf);
    } catch (e) {
      if ((e as Error)?.message !== 'cancelled') toast(failNote(e), 7000);
      return;
    } finally {
      ttsJob.set({ sampling: null });
    }
  }
  if (ttsJob.get().playing || ttsJob.get().phase === 'working') return;
  try {
    ctx = audio;
    if (!(await previewAwake(audio))) {
      ttsJob.set({ playing: null });
      toast(ASLEEP_NOTE, 5000);
      return;
    }
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.connect(ctx.destination);
    s.onended = () => {
      if (src === s) {
        src = null;
        ttsJob.set({ playing: null });
      }
    };
    src = s;
    ttsJob.set({ playing: voice });
    s.start();
  } catch {
    toast("Couldn't play the sample here.");
  }
}

// ---- making speech for text clips --------------------------------------------------------------------------------

export function stopSpeech(): void {
  if (ttsJob.get().phase === 'idle') return;
  worker?.postMessage({ type: 'cancel', id: runId } satisfies TtsIn);
  job++;
  ttsJob.set({ phase: 'idle', progress: 0, label: '' });
}

/** The text clips the panel would read: every one with words, or just the one given. */
export function speechTargets(p: Project, clipId: string | undefined, all: boolean): Clip[] {
  if (all) return speakableTexts(p);
  const c = clipId ? clipById(p, clipId) : undefined;
  return c && c.kind === 'text' && hasWords(clipSpeechText(c)) ? [c] : [];
}

/** Reads the text clips aloud and puts each speech under its text (replacing speech made from it before). */
export async function makeSpeech(textIds: string[]): Promise<number> {
  if (ttsJob.get().phase !== 'idle' || !textIds.length) return 0;
  stopVoicePreview();
  const { voice, speed, fit } = ttsPrefs.get();
  const name = ttsVoice(voice).name;
  ttsJob.set({ phase: 'working', progress: 0, label: 'Loading the voice' });
  const myJob = ++job;
  const made: { textId: string; text: string; mediaId: string; duration: number }[] = [];
  try {
    for (let i = 0; i < textIds.length; i++) {
      const c = clipById(editor.get().project, textIds[i]!);
      if (!c) continue;
      const text = clipSpeechText(c);
      if (!hasWords(text)) continue;
      const share = 1 / textIds.length;
      const out = await speak(text, voice, speed, (stage, x) => {
        if (stage === 'download') ttsJob.set({ progress: x * 0.3 * share + i * share, label: 'Loading the voice' });
        else
          ttsJob.set({
            progress: (0.3 + 0.7 * x) * share + i * share,
            label: textIds.length > 1 ? `Reading text ${i + 1} of ${textIds.length}` : 'Reading the text',
          });
      });
      if (job !== myJob) return 0;
      const file = new File([wav(toBuffer(out.audio, out.rate))], `${name} – ${text.slice(0, 32)}.wav`, { type: 'audio/wav' });
      const asset = await addDerivedMedia(file, { tts: true });
      made.push({ textId: c.id, text, mediaId: asset.id, duration: getMedia(asset.id)?.asset.duration ?? out.audio.length / out.rate });
    }
    if (!made.length) return 0;
    edit((d) => {
      for (const m of made) {
        const t = clipById(d, m.textId);
        if (!t) continue;
        const old = speechFor(d, t.id);
        const clip = createClip('audio', { name: `${name}: ${m.text.slice(0, 40)}`, mediaId: m.mediaId, duration: wholeFrames(m.duration, d.fps) });
        clip.tts = { text: m.text, voice, speed, from: t.id };
        const at = old ? old.start : t.start;
        const track = old?.trackId;
        if (old) {
          clip.volume = structuredClone(old.volume);
          d.clips = d.clips.filter((x) => x.id !== old.id);
        }
        addClip(d, clip, { at, trackId: track, toMain: false });
        if (fit) t.duration = Math.max(0.5, clip.duration);
      }
    }, editor.get().selection);
    toast(made.length === 1 ? `Speech added in ${name}'s voice` : `Speech added for ${made.length} texts in ${name}'s voice`);
    return made.length;
  } catch (e) {
    if (job !== myJob) return 0;
    toast(failNote(e), 7000);
    return 0;
  } finally {
    if (job === myJob) ttsJob.set({ phase: 'idle', progress: 0, label: '' });
  }
}
