/** Sound effects: hearing one before adding it, and putting it on the timeline. */
import { addClip, addTrack, createClip, type Project, wholeFrames } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, getPlayhead, toast } from './editor';
import { addDerivedMedia } from './actions';
import { allMedia, getMedia } from '../media/library';
import { renderSfx, sfxById } from '../media/sfx';
import { wav } from '../media/samples';
import { ASLEEP_NOTE, previewAudio, previewAwake } from '../platform/previewAudio';

/** Which sound effect is playing in the panel, and which are being made. */
export const sfxState = createStore<{ playing: string | null; making: string[] }>({ playing: null, making: [] });
export const useSfx = <T,>(sel: (s: { playing: string | null; making: string[] }) => T) => useStore(sfxState, sel);

let ctx: AudioContext | null = null;
let src: AudioBufferSourceNode | null = null;

/** Stops the sound effect playing in the panel, if any. */
export function stopSfxPreview(): void {
  if (src) {
    src.onended = null;
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
    src = null;
  }
  sfxState.set({ playing: null });
}

/** Plays a sound effect in the panel, or stops it if it is the one playing. */
export async function toggleSfxPreview(id: string): Promise<void> {
  // Before anything is awaited, while the browser still counts the click
  const audio = previewAudio();
  const was = sfxState.get().playing;
  stopSfxPreview();
  if (was === id) return;
  sfxState.set({ playing: id });
  try {
    const buf = await renderSfx(id);
    if (sfxState.get().playing !== id) return;
    ctx = audio;
    if (!(await previewAwake(audio))) {
      sfxState.set({ playing: null });
      toast(ASLEEP_NOTE, 5000);
      return;
    }
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.connect(ctx.destination);
    s.onended = () => {
      if (src === s) {
        src = null;
        sfxState.set({ playing: null });
      }
    };
    src = s;
    s.start();
  } catch {
    sfxState.set({ playing: null });
    toast("Couldn't play that sound here.");
  }
}

/** The media file for a sound effect in this project, made the first time it is needed. */
async function sfxMedia(id: string): Promise<string | null> {
  const def = sfxById(id);
  if (!def) return null;
  const have = allMedia().find((m) => m.asset.derived && m.asset.kind === 'audio' && m.asset.sfx === id);
  if (have) return have.asset.id;
  sfxState.set((s) => ({ making: [...s.making, id] }));
  try {
    const buf = await renderSfx(id);
    const asset = await addDerivedMedia(new File([wav(buf)], `${def.name}.wav`, { type: 'audio/wav' }), { sfx: id });
    return asset.id;
  } catch {
    toast(`Couldn't make the ${def.name} sound here.`);
    return null;
  } finally {
    sfxState.set((s) => ({ making: s.making.filter((x) => x !== id) }));
  }
}

/** Puts a sound effect on an audio track at the playhead (or at `at`), and selects it. */
export async function addSfx(id: string, at?: number, place: { trackId?: string; newTrack?: boolean } = {}): Promise<string | null> {
  const t = at ?? getPlayhead();
  const mediaId = await sfxMedia(id);
  const m = getMedia(mediaId ?? undefined);
  if (!mediaId || !m) return null;
  const clip = createClip('audio', { name: sfxById(id)!.name, mediaId, duration: wholeFrames(m.asset.duration, editor.get().project.fps) });
  edit((p: Project) => {
    const trackId = place.newTrack ? addTrack(p, 'audio').id : place.trackId;
    addClip(p, clip, { at: t, trackId, toMain: false });
  }, [clip.id]);
  return clip.id;
}
