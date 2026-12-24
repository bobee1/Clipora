import { workerBase } from './modelSource';
/**
 * Vocal isolation: a clip's whole source sound is split once into the voice and the rest by the separation worker.
 * Both parts are kept as media files made by Clipora, so switching between them, splitting the clip into two, undo
 * and export need no second pass. Other clips of the same file reuse the parts.
 */
import { clipById, setVocals, splitVoiceAndMusic, minus, SEP_RATE, type Clip, type Project } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, select, toast } from './editor';
import { addDerivedMedia } from './actions';
import { getMedia } from '../media/library';
import { wav } from '../media/samples';
import type { VocalsIn, VocalsOut } from '../engine/vocalsWorker';
import { downloadNote } from '../platform/offline';

export type VocalsKeep = 'voice' | 'music';

interface VocalsJob {
  phase: 'idle' | 'working';
  clipId: string;
  progress: number;
  label: string;
}
export const vocalsJob = createStore<VocalsJob>({ phase: 'idle', clipId: '', progress: 0, label: '' });
export const useVocalsJob = <T,>(sel: (s: VocalsJob) => T) => useStore(vocalsJob, sel);

let worker: Worker | null = null;
let runId = 0;
let job = 0;

function getWorker(): Worker {
  if (!worker) worker = new Worker(new URL('../engine/vocalsWorker.ts', import.meta.url), { type: 'module' });
  return worker;
}

export function stopVocals(): void {
  if (vocalsJob.get().phase === 'idle') return;
  worker?.postMessage({ type: 'cancel', id: runId } satisfies VocalsIn);
  runId++;
  job++;
  vocalsJob.set({ phase: 'idle', clipId: '', progress: 0, label: '' });
}

/** The voice of a stereo sound at 44.1 kHz, from the worker. */
function voiceFromWorker(left: Float32Array, right: Float32Array, onProgress: (stage: 'download' | 'separate', x: number) => void): Promise<[Float32Array, Float32Array]> {
  const id = ++runId;
  const w = getWorker();
  return new Promise((resolve, reject) => {
    const on = (ev: MessageEvent<VocalsOut>) => {
      const m = ev.data;
      if (m.id !== id) return;
      if (m.type === 'progress') onProgress(m.stage, m.progress);
      else {
        w.removeEventListener('message', on);
        if (m.type === 'done') resolve([m.left, m.right]);
        else reject(new Error(m.message));
      }
    };
    w.addEventListener('message', on);
    w.addEventListener('error', (e) => reject(new Error('Failed to start the separation engine' + (e.message ? ': ' + e.message : ''))), { once: true });
    w.postMessage({ type: 'run', id, left, right, base: workerBase() } satisfies VocalsIn, [left.buffer, right.buffer]);
  });
}

/** For tests: the separation step can be swapped for a stand-in. */
export const separator = { run: voiceFromWorker };

/** Parts made in this session, by source media, kept so turning isolation off and on again needs no second pass. */
const made = new Map<string, { voice: string; music: string }>();

/** For tests: forgets the parts made so far, so the next request splits the sound again. */
export function forgetVocalParts(): void {
  made.clear();
}

/** Parts already made for a media file, from this session or from any clip in the project that uses them. */
export function partsFor(p: Project, mediaId: string | undefined): { voice: string; music: string } | undefined {
  if (!mediaId) return undefined;
  const kept = made.get(mediaId);
  if (kept && getMedia(kept.voice) && getMedia(kept.music)) return kept;
  const c = p.clips.find((x) => x.mediaId === mediaId && x.vocals && getMedia(x.vocals.voice) && getMedia(x.vocals.music));
  return c ? { voice: c.vocals!.voice, music: c.vocals!.music } : undefined;
}

export function canIsolate(c: Clip | undefined): boolean {
  if (!c || (c.kind !== 'audio' && c.kind !== 'video')) return false;
  const m = getMedia(c.mediaId);
  return !!m && m.asset.hasAudio && m.audioState !== 'failed';
}

/** The source's sound as stereo at the separation model's rate. */
async function stereo44(buf: AudioBuffer): Promise<[Float32Array, Float32Array]> {
  const len = Math.max(1, Math.ceil(buf.duration * SEP_RATE));
  const ctx = new OfflineAudioContext(2, len, SEP_RATE);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
  const out = await ctx.startRendering();
  return [out.getChannelData(0).slice(), out.getChannelData(1).slice()];
}

function toBuffer(l: Float32Array, r: Float32Array): AudioBuffer {
  const b = new AudioBuffer({ length: l.length, numberOfChannels: 2, sampleRate: SEP_RATE });
  b.copyToChannel(l, 0);
  b.copyToChannel(r, 1);
  return b;
}

/** Makes (or finds) the voice and music parts of a clip's source sound. */
async function ensureParts(c: Clip): Promise<{ voice: string; music: string } | null> {
  const have = partsFor(editor.get().project, c.mediaId);
  if (have) return have;
  const m = getMedia(c.mediaId);
  if (!m?.audio) {
    toast(m?.audioState === 'loading' ? 'The sound is still loading. Try again in a moment.' : 'This clip has no sound to split.', 4000);
    return null;
  }
  vocalsJob.set({ phase: 'working', clipId: c.id, progress: 0, label: 'Getting the sound ready' });
  const my = ++job;
  try {
    const [l, r] = await stereo44(m.audio);
    if (my !== job) return null;
    const keepL = l.slice();
    const keepR = r.slice();
    const [vl, vr] = await separator.run(l, r, (stage, x) => {
      vocalsJob.set(
        stage === 'download'
          ? { progress: x * 0.3, label: 'Loading the separation model' }
          : { progress: 0.3 + x * 0.65, label: 'Finding the voice' },
      );
    });
    if (my !== job) return null;
    vocalsJob.set({ progress: 0.96, label: 'Saving the parts' });
    const base = m.asset.name.replace(/\.[^.]+$/, '');
    const voiceAsset = await addDerivedMedia(new File([wav(toBuffer(vl, vr))], `${base} – voice.wav`, { type: 'audio/wav' }));
    const musicAsset = await addDerivedMedia(new File([wav(toBuffer(minus(keepL, vl), minus(keepR, vr)))], `${base} – music.wav`, { type: 'audio/wav' }));
    if (my !== job) return null;
    const parts = { voice: voiceAsset.id, music: musicAsset.id };
    if (c.mediaId) made.set(c.mediaId, parts);
    return parts;
  } catch (e) {
    if (my !== job) return null;
    const msg = (e as Error).message || String(e);
    console.warn('Vocal isolation stopped:', msg);
    toast(
      /fetch|network|load|Failed to|404|CORS|Content Security/i.test(msg)
        ? downloadNote('The separation model could not be downloaded here. Vocal isolation needs Clipora running from its own address.', msg)
        : 'Vocal isolation stopped: ' + msg,
      7000,
    );
    return null;
  } finally {
    if (my === job) vocalsJob.set({ phase: 'idle', clipId: '', progress: 0, label: '' });
  }
}

/** Keeps only the voice or only the rest of a clip's sound, or (null) plays it whole again. */
export async function isolate(clipId: string, keep: VocalsKeep | null): Promise<boolean> {
  const c = clipById(editor.get().project, clipId);
  if (!c) return false;
  if (!keep) return edit((d) => setVocals(d, clipId, null)) !== false;
  if (!canIsolate(c) || vocalsJob.get().phase !== 'idle') return false;
  const parts = c.vocals ?? (await ensureParts(c));
  if (!parts) return false;
  edit((d) => setVocals(d, clipId, keep, parts));
  toast(keep === 'voice' ? 'Only the voice plays now' : 'The voice is taken out');
  return true;
}

/** Splits a clip's sound into a voice clip and a music clip on their own tracks. */
export async function splitVoice(clipId: string): Promise<boolean> {
  const c = clipById(editor.get().project, clipId);
  if (!canIsolate(c) || c!.muted || vocalsJob.get().phase !== 'idle') return false;
  const parts = c!.vocals ?? (await ensureParts(c!));
  if (!parts) return false;
  let made: string[] = [];
  edit((d) => {
    const r = splitVoiceAndMusic(d, clipId, parts);
    made = r ? r.map((x) => x.id) : [];
    return !!r;
  });
  if (made.length) {
    select(made);
    toast('Voice and music are on their own tracks');
  }
  return !!made.length;
}
