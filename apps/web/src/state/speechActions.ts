import { workerBase } from './modelSource';
/**
 * Auto captions: the project's speech, mixed down and sent to the speech worker, comes back as words with times,
 * which are grouped into caption lines and put on a caption track.
 */
import { captionMaxChars, clipEnd, DEFAULT_GROUP, groupWords, projectDuration, type Project } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, toast } from './editor';
import { placeCaptions } from './captionActions';
import { mixProjectAudio } from '../export/encode';
import type { SpeechIn, SpeechOut } from '../engine/speechWorker';
import type { CaptionWord } from '@clipora/core';
import { downloadNote } from '../platform/offline';

/** Heard words (times from `offset` in the project) become caption lines on their own track. */
export function captionsFromWords(words: CaptionWord[], replace: boolean, offset = 0): number {
  // lines are made shorter in a tall frame, so a caption fits across a phone video (step 131)
  const { width, height } = editor.get().project;
  const cues = groupWords(words, { ...DEFAULT_GROUP, maxChars: captionMaxChars(width, height) });
  let first = '';
  edit((d) => {
    first = placeCaptions(d, cues, 'auto', replace, offset)[0]?.id ?? '';
  }, []);
  if (first) editor.set({ selection: [first], inspectorTab: 'captions' });
  toast(`${cues.length} ${cues.length === 1 ? 'caption' : 'captions'} added`);
  return cues.length;
}

export type CaptionSource = 'video' | 'audio' | 'all';

export const CAPTION_SOURCES: { id: CaptionSource; label: string }[] = [
  { id: 'video', label: 'Video sound' },
  { id: 'audio', label: 'Audio tracks (voice-over, music)' },
  { id: 'all', label: 'Everything you hear' },
];

/** Languages Whisper hears well, by its codes. */
export const CAPTION_LANGUAGES: { id: string; label: string }[] = [
  { id: 'auto', label: 'Find it for me' },
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Spanish' },
  { id: 'fr', label: 'French' },
  { id: 'de', label: 'German' },
  { id: 'it', label: 'Italian' },
  { id: 'pt', label: 'Portuguese' },
  { id: 'nl', label: 'Dutch' },
  { id: 'ru', label: 'Russian' },
  { id: 'tr', label: 'Turkish' },
  { id: 'ar', label: 'Arabic' },
  { id: 'hi', label: 'Hindi' },
  { id: 'ur', label: 'Urdu' },
  { id: 'bn', label: 'Bengali' },
  { id: 'id', label: 'Indonesian' },
  { id: 'vi', label: 'Vietnamese' },
  { id: 'th', label: 'Thai' },
  { id: 'ja', label: 'Japanese' },
  { id: 'ko', label: 'Korean' },
  { id: 'zh', label: 'Chinese' },
];

interface CaptionJob {
  phase: 'idle' | 'working';
  progress: number;
  label: string;
}
export const captionJob = createStore<CaptionJob>({ phase: 'idle', progress: 0, label: '' });
export const useCaptionJob = <T,>(sel: (s: CaptionJob) => T) => useStore(captionJob, sel);

let worker: Worker | null = null;
let runId = 0;

function getWorker(): Worker {
  if (!worker) worker = new Worker(new URL('../engine/speechWorker.ts', import.meta.url), { type: 'module' });
  return worker;
}

export function stopCaptions(): void {
  if (captionJob.get().phase === 'idle') return;
  worker?.postMessage({ type: 'cancel', id: runId } satisfies SpeechIn);
  runId++;
  captionJob.set({ phase: 'idle', progress: 0, label: '' });
}

/** The project with only the sound the captions should listen to. */
function soundOnly(p: Project, source: CaptionSource): Project {
  const q = structuredClone(p);
  q.clips = q.clips.filter((c) => (source === 'all' ? true : source === 'video' ? c.kind === 'video' : c.kind === 'audio'));
  return q;
}

/** The part of the project that holds the chosen sound. */
function soundRange(p: Project): [number, number] {
  const cs = p.clips.filter((c) => (c.kind === 'video' || c.kind === 'audio') && !c.muted);
  if (!cs.length) return [0, 0];
  return [Math.min(...cs.map((c) => c.start)), Math.min(projectDuration(p), Math.max(...cs.map((c) => clipEnd(c))))];
}

/** A mix as 16 kHz mono, the way the speech model hears. */
export async function to16k(buf: AudioBuffer): Promise<Float32Array> {
  const len = Math.max(1, Math.ceil(buf.duration * 16000));
  const ctx = new OfflineAudioContext(1, len, 16000);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
  const out = await ctx.startRendering();
  return out.getChannelData(0).slice();
}

export function speechFromWorker(
  audio: Float32Array,
  language: string | null,
  onProgress: (stage: 'download' | 'listen', p: number) => void,
  task: 'transcribe' | 'translate' = 'transcribe',
) {
  const id = ++runId;
  const w = getWorker();
  return new Promise<{ w: string; t0: number; t1: number }[]>((resolve, reject) => {
    const on = (ev: MessageEvent<SpeechOut>) => {
      const m = ev.data;
      if (m.id !== id) return;
      if (m.type === 'progress') onProgress(m.stage, m.progress);
      else {
        w.removeEventListener('message', on);
        if (m.type === 'done') resolve(m.words);
        else if (m.type === 'error') reject(new Error(m.message));
      }
    };
    w.addEventListener('message', on);
    w.addEventListener('error', (e) => reject(new Error('Failed to start the speech engine' + (e.message ? ': ' + e.message : ''))), { once: true });
    const base = workerBase();
    w.postMessage({ type: 'run', id, audio, language, base, task } satisfies SpeechIn, [audio.buffer]);
  });
}

/** Runs a tiny model in the speech thread: shows the engine starts, without the speech model. */
export function speechProbe(model: Uint8Array): Promise<number[]> {
  const id = ++runId;
  const w = getWorker();
  return new Promise((resolve, reject) => {
    const on = (ev: MessageEvent<SpeechOut>) => {
      const m = ev.data;
      if (m.id !== id) return;
      w.removeEventListener('message', on);
      if (m.type === 'probe') resolve(m.output);
      else reject(new Error(m.type === 'error' ? m.message : 'unexpected answer'));
    };
    w.addEventListener('message', on);
    w.postMessage({ type: 'probe', id, model, base: workerBase() } satisfies SpeechIn);
  });
}

/** Listens to the project's speech and adds the captions it hears. */
export async function autoCaptions(o: { source: CaptionSource; language: string; replace: boolean }): Promise<void> {
  if (captionJob.get().phase !== 'idle') return;
  const p = soundOnly(editor.get().project, o.source);
  const [from, to] = soundRange(p);
  if (to - from < 0.3) {
    toast(o.source === 'audio' ? 'There is no sound on the audio tracks to caption.' : 'There is no sound to caption yet. Add a video or audio with speech first.', 5000);
    return;
  }
  captionJob.set({ phase: 'working', progress: 0, label: 'Getting the sound ready' });
  const id = runId + 1;
  try {
    const mix = await mixProjectAudio(p, from, to);
    if (!mix) throw new Error('There is no sound to caption');
    const audio = await to16k(mix);
    if (captionJob.get().phase === 'idle') return;
    const words = await speechFromWorker(audio, o.language === 'auto' ? null : o.language, (stage, x) => {
      captionJob.set(
        stage === 'download'
          ? { progress: x * 0.3, label: 'Loading the speech model' }
          : { progress: 0.3 + x * 0.7, label: 'Listening' },
      );
    });
    if (runId !== id) return;
    if (!words.length) {
      toast('No speech was heard in that sound.', 5000);
      return;
    }
    captionsFromWords(words, o.replace, from);
  } catch (e) {
    if (runId !== id) return;
    const msg = (e as Error).message || String(e);
    console.warn('Auto captions stopped:', msg);
    toast(
      /fetch|network|load|Failed to|404|CORS|Content Security/i.test(msg)
        ? downloadNote('The speech model could not be downloaded here. Auto captions need Clipora running from its own address; you can import a caption file instead.', msg)
        : 'Auto captions stopped: ' + msg,
      7000,
    );
  } finally {
    if (runId === id) captionJob.set({ phase: 'idle', progress: 0, label: '' });
  }
}
