/** Audio tools: separating a video's sound, beat marks (by hand and found automatically) and voice-over recording. */
import {
  beatSecs,
  musicBeatTimes,
  musicById,
  addBeat,
  beatTimes,
  clipById,
  clipEnd,
  detectBeats,
  extractAudio,
  removeBeat,
  setAutoBeats,
  sourceTime,
  type Clip,
  type Project,
} from '@clipora/core';
import { player } from '../engine/player';
import { getMedia } from '../media/library';
import { addMediaToTimeline, importFiles } from './actions';
import { createStore, useStore } from './createStore';
import { edit, editor, getPlayhead, select, toast } from './editor';

const hasSound = (c: Clip) => c.kind === 'video' || c.kind === 'audio';

/** The clip an audio command works on: the selected clip with sound, or else one under the playhead. */
export function soundClipAt(p: Project, t: number, prefer: 'video' | 'any' = 'any'): Clip | undefined {
  const sel = editor.get().selection;
  if (sel.length === 1) {
    const c = clipById(p, sel[0]!);
    if (c && hasSound(c) && (prefer === 'any' || c.kind === prefer)) return c;
    if (c) return undefined;
  }
  const under = p.clips.filter((c) => hasSound(c) && (prefer === 'any' || c.kind === prefer) && t >= c.start && t < clipEnd(c));
  // Music first for beats, the main track first for separating.
  return under.find((c) => c.kind === 'audio') ?? under[0];
}

export function canSeparate(c: Clip | undefined): boolean {
  if (!c || c.kind !== 'video' || c.muted) return false;
  const m = getMedia(c.mediaId);
  return !!m && m.audioState !== 'failed' && m.asset.hasAudio;
}

/** Moves a video clip's sound to its own audio track. */
export function separateAudio(id?: string): void {
  const p = editor.get().project;
  const c = id ? clipById(p, id) : soundClipAt(p, getPlayhead(), 'video');
  if (!canSeparate(c)) {
    toast(c?.kind === 'video' ? (c.muted ? 'This clip’s sound is already separated or muted' : 'This clip has no sound') : 'Select a video clip to separate its sound');
    return;
  }
  let made: Clip | null = null;
  edit((d) => {
    made = extractAudio(d, c!.id);
    return !!made;
  });
  if (made) {
    select([(made as Clip).id]);
    toast('Sound separated onto its own track');
  }
}

/** Adds a beat mark at the playhead on the selected clip (or the music under the playhead); takes it away if one is there. */
export function toggleBeatAtPlayhead(): void {
  const p = editor.get().project;
  const t = getPlayhead();
  const c = soundClipAt(p, t);
  if (!c || t < c.start || t > clipEnd(c)) {
    toast('Put the playhead over a music or video clip to mark a beat');
    return;
  }
  const onBeat = beatTimes(c).some((b) => Math.abs(b - t) < 0.05);
  edit((d) => (onBeat ? removeBeat(d, c.id, t, 0.05) : addBeat(d, c.id, t)));
}

const found = new Map<string, number[]>();

/** Finds the beats in a clip's sound (level 1: main beats, 2: more) and puts them on the clip. */
export function autoBeats(id: string, level: 1 | 2 | 0): void {
  const c = clipById(editor.get().project, id);
  if (!c) return;
  if (level === 0) {
    edit((d) => {
      const cc = clipById(d, id);
      if (!cc?.autoBeats) return false;
      delete cc.beats;
      delete cc.autoBeats;
    });
    return;
  }
  const m = getMedia(c.mediaId);
  if (!m?.audio) {
    toast(m?.audioState === 'loading' ? 'The sound is still loading. Try again in a moment.' : 'This clip has no sound to find beats in');
    return;
  }
  const all = mediaBeats(m.asset.id, level)!;
  const from = c.inPoint;
  const to = sourceTime(c, clipEnd(c));
  const inside = all.filter((s) => s >= from && s <= to);
  edit((d) => setAutoBeats(d, id, level, inside));
  toast(inside.length ? `Found ${inside.length} beats` : 'No clear beats found in this clip');
}

/** Beats found in a media file's whole sound (cached), or undefined when its sound isn't decoded yet. */
export function mediaBeats(mediaId: string, level: 1 | 2 = 1): number[] | undefined {
  const m = getMedia(mediaId);
  if (!m?.audio) return undefined;
  // A library track's beats are known exactly.
  const lib = m.asset.music ? musicById(m.asset.music) : undefined;
  if (lib) {
    const b = musicBeatTimes(lib);
    if (level === 1) return b;
    const half = beatSecs(lib) / 2;
    return b.flatMap((x) => [x, +(x + half).toFixed(6)]);
  }
  const key = `${mediaId}:${level}`;
  let all = found.get(key);
  if (!all) {
    const b = m.audio;
    const mono = new Float32Array(b.length);
    for (let ch = 0; ch < b.numberOfChannels; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < b.length; i++) mono[i] = mono[i]! + d[i]! / b.numberOfChannels;
    }
    all = detectBeats(mono, b.sampleRate, level);
    found.set(key, all);
  }
  return all;
}

// ---------- voice-over ----------

export interface RecState {
  phase: 'idle' | 'countdown' | 'recording' | 'saving';
  count: number;
  /** Timeline time the recording starts at. */
  at: number;
  elapsed: number;
  /** Microphone level, 0 to 1. */
  level: number;
  muteProject: boolean;
}

export const rec = createStore<RecState>({ phase: 'idle', count: 0, at: 0, elapsed: 0, level: 0, muteProject: true });
export const useRec = <T,>(sel: (s: RecState) => T) => useStore(rec, sel);

let stream: MediaStream | null = null;
let recorder: MediaRecorder | null = null;
let chunks: Blob[] = [];
let timer = 0;
let meter: { ctx: AudioContext; an: AnalyserNode } | null = null;
let takes = 0;
/** Bumped on every start and cancel, so a countdown left over from a cancelled take stops by itself. */
let session = 0;

function cleanup(): void {
  clearInterval(timer);
  timer = 0;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  void meter?.ctx.close();
  meter = null;
  player.setOutputMuted(false);
}

/** Asks for the microphone, counts down 3, 2, 1, then records while the project plays from the playhead. */
export async function startVoiceover(): Promise<void> {
  if (rec.get().phase !== 'idle') return;
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    toast('This browser can’t record sound');
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    toast('Clipora needs the microphone to record. Allow it in the browser and try again.', 5000);
    return;
  }
  const my = ++session;
  player.pause();
  const ctx = new AudioContext();
  const an = ctx.createAnalyser();
  an.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(an);
  meter = { ctx, an };
  const buf = new Float32Array(an.fftSize);
  const readLevel = () => {
    an.getFloatTimeDomainData(buf);
    let peak = 0;
    for (const v of buf) peak = Math.max(peak, Math.abs(v));
    return Math.min(1, peak * 1.4);
  };
  rec.set({ phase: 'countdown', count: 3, at: getPlayhead(), elapsed: 0, level: 0 });
  for (let n = 3; n > 0; n--) {
    rec.set({ count: n });
    await new Promise((r) => setTimeout(r, 1000));
    if (session !== my) return;
  }
  chunks = [];
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
  recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.start(250);
  const t0 = performance.now();
  const at = getPlayhead();
  rec.set({ phase: 'recording', at, elapsed: 0 });
  player.setOutputMuted(rec.get().muteProject);
  player.play();
  timer = window.setInterval(() => rec.set({ elapsed: (performance.now() - t0) / 1000, level: readLevel() }), 80);
}

/** Stops recording and puts the take on an audio track where recording began. */
export async function stopVoiceover(): Promise<void> {
  const s = rec.get();
  if (s.phase === 'countdown') {
    cancelVoiceover();
    return;
  }
  if (s.phase !== 'recording' || !recorder) return;
  rec.set({ phase: 'saving' });
  const r = recorder;
  recorder = null;
  const done = new Promise<void>((res) => (r.onstop = () => res()));
  r.stop();
  await done;
  player.pause();
  cleanup();
  const type = r.mimeType || 'audio/webm';
  const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
  const file = new File(chunks, `Voice-over ${++takes}.${ext}`, { type: type.split(';')[0] });
  chunks = [];
  try {
    const [asset] = await importFiles([file]);
    if (asset) {
      addMediaToTimeline(asset.id, s.at);
      player.seek(s.at);
    }
  } finally {
    rec.set({ phase: 'idle', level: 0, elapsed: 0 });
  }
}

export function cancelVoiceover(): void {
  session++;
  if (recorder) {
    recorder.onstop = null;
    try {
      recorder.stop();
    } catch {
      /* already stopped */
    }
    recorder = null;
  }
  chunks = [];
  player.pause();
  cleanup();
  rec.set({ phase: 'idle', level: 0, elapsed: 0 });
}
