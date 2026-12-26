/** The music library: hearing a track before adding it, and putting it on the timeline with its beats marked. */
import { addClip, addTrack, createClip, musicBeatTimes, musicById, type Project, wholeFrames } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { bumpMedia, edit, editor, getPlayhead, toast } from './editor';
import { addDerivedMedia } from './actions';
import { allMedia, getMedia, peaksOf } from '../media/library';
import { renderMusic } from '../media/music';
import { wav } from '../media/samples';
import { ASLEEP_NOTE, previewAudio, previewAwake } from '../platform/previewAudio';

interface MusicState {
  /** The track playing in the panel. */
  playing: string | null;
  /** Where in it, in seconds, when it started, and the context time it started at. */
  from: number;
  startedAt: number;
  /** Tracks being made (played for the first time takes a moment). */
  making: string[];
}
export const musicState = createStore<MusicState>({ playing: null, from: 0, startedAt: 0, making: [] });
export const useMusic = <T,>(sel: (s: MusicState) => T) => useStore(musicState, sel);

let ctx: AudioContext | null = null;
let src: AudioBufferSourceNode | null = null;

const making = (id: string, on: boolean) => musicState.set((s) => ({ making: on ? [...s.making, id] : s.making.filter((x) => x !== id) }));

/** Seconds into the playing track, or 0. */
export function musicPosition(): number {
  const s = musicState.get();
  if (!s.playing || !ctx) return 0;
  return s.from + (ctx.currentTime - s.startedAt);
}

/** Stops the track playing in the panel, if any. */
export function stopMusicPreview(): void {
  if (src) {
    src.onended = null;
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
    src = null;
  }
  musicState.set({ playing: null });
}

async function trackBuffer(id: string): Promise<AudioBuffer> {
  making(id, true);
  try {
    return await renderMusic(id);
  } finally {
    making(id, false);
  }
}

/** Plays a track in the panel from `from` seconds, or stops it if it is the one playing (and no place is given). */
export async function toggleMusicPreview(id: string, from?: number): Promise<void> {
  // Before anything is awaited, while the browser still counts the click
  const audio = previewAudio();
  const was = musicState.get().playing;
  stopMusicPreview();
  if (was === id && from === undefined) return;
  musicState.set({ playing: id, from: from ?? 0 });
  try {
    const buf = await trackBuffer(id);
    if (musicState.get().playing !== id) return;
    ctx = audio;
    if (!(await previewAwake(audio))) {
      musicState.set({ playing: null });
      toast(ASLEEP_NOTE, 5000);
      return;
    }
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.connect(ctx.destination);
    s.onended = () => {
      if (src === s) {
        src = null;
        musicState.set({ playing: null });
      }
    };
    src = s;
    const at = Math.min(Math.max(0, from ?? 0), buf.duration - 0.05);
    musicState.set({ from: at, startedAt: ctx.currentTime });
    s.start(0, at);
  } catch {
    musicState.set({ playing: null });
    toast("Couldn't play that track here.");
  }
}

/** The media file for a track in this project, made the first time it is needed. */
async function musicMedia(id: string): Promise<string | null> {
  const def = musicById(id);
  if (!def) return null;
  const have = allMedia().find((m) => m.asset.derived && m.asset.kind === 'audio' && m.asset.music === id);
  if (have) return have.asset.id;
  try {
    const buf = await trackBuffer(id);
    const asset = await addDerivedMedia(new File([wav(buf)], `${def.name}.wav`, { type: 'audio/wav' }), { music: id });
    // The sound is already in hand, so it can play at once instead of waiting for the file to be read back.
    const m = getMedia(asset.id);
    if (m && !m.audio) {
      m.audio = buf;
      m.peaks = peaksOf(buf);
      m.audioState = 'ready';
      bumpMedia();
    }
    return asset.id;
  } catch {
    toast(`Couldn't make ${def.name} here.`);
    return null;
  }
}

/** Puts a track on an audio track at the playhead (or at `at`), with its beats marked, and selects it. */
export async function addMusic(id: string, at?: number, place: { trackId?: string; newTrack?: boolean } = {}): Promise<string | null> {
  const t = at ?? getPlayhead();
  const mediaId = await musicMedia(id);
  const m = getMedia(mediaId ?? undefined);
  const def = musicById(id);
  if (!mediaId || !m || !def) return null;
  const clip = createClip('audio', { name: def.name, mediaId, duration: wholeFrames(m.asset.duration, editor.get().project.fps) });
  clip.beats = musicBeatTimes(def);
  edit((p: Project) => {
    const trackId = place.newTrack ? addTrack(p, 'audio').id : place.trackId;
    addClip(p, clip, { at: t, trackId, toMain: false });
  }, [clip.id]);
  toast(`Added ${def.name}. Its beats are marked, so you can cut to them.`);
  return clip.id;
}
