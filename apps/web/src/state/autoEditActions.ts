import {
  addClip,
  autoStyle,
  clipEnd,
  clipsOnTrack,
  createClip,
  mainTrack,
  planAutoEdit,
  setAutoBeats,
  type AutoItem,
  type AutoPiece,
  type AutoStyleId,
  type Project,
} from '@clipora/core';
import { allMedia, getMedia } from '../media/library';
import { edit, toast } from './editor';
import { mediaBeats } from './audioActions';
import { player } from '../engine/player';

export interface AutoEditChoice {
  /** Videos and pictures, in the order they should come. */
  media: string[];
  /** The song to cut to, or null for a steady pace. */
  musicId: string | null;
  style: AutoStyleId;
  /** Beats per cut; null for the style's own. */
  every: number | null;
  /** Seconds, or 'song' for the whole song. */
  length: number | 'song';
}

/** Videos and pictures that can go into an auto edit. */
export function autoEditMedia() {
  return allMedia().filter((m) => (m.asset.kind === 'video' || m.asset.kind === 'image') && !m.asset.derived && !m.asset.placeholder);
}

/** Songs that can be cut to. */
export function autoEditSongs() {
  return allMedia().filter((m) => m.asset.kind === 'audio' && !m.asset.derived);
}

/** Length of the edit in seconds, held to the song. */
export function autoLength(c: AutoEditChoice): number {
  const song = c.musicId ? getMedia(c.musicId)?.asset.duration : undefined;
  if (c.length === 'song') return song ?? 15;
  return song ? Math.min(song, c.length) : c.length;
}

/** The plan for a choice, or why there is none. */
export function autoPlan(c: AutoEditChoice): { pieces: AutoPiece[]; beats: number[]; length: number } | { why: string } {
  const items: AutoItem[] = [];
  for (const id of c.media) {
    const m = getMedia(id);
    if (!m) continue;
    items.push({ mediaId: id, kind: m.asset.kind === 'video' ? 'video' : 'image', duration: m.asset.kind === 'video' ? m.asset.duration : 0 });
  }
  if (!items.length) return { why: 'Pick at least one video or picture.' };
  let beats: number[] = [];
  if (c.musicId) {
    const m = getMedia(c.musicId);
    if (!m) return { why: 'The song is missing.' };
    if (m.audioState === 'loading' || m.audioState === 'none') return { why: 'The song is still loading.' };
    if (!m.audio) return { why: 'The song’s sound couldn’t be read.' };
    beats = mediaBeats(c.musicId) ?? [];
  }
  const length = autoLength(c);
  if (c.musicId && beats.length < 2) return { why: 'No clear beats were found in this song. Try another, or No song.' };
  const pieces = planAutoEdit(items, { style: c.style, beats, length, every: c.every ?? undefined });
  return { pieces, beats: beats.filter((b) => b < length), length };
}

/** Where the edit goes: after everything on the main track. */
function mainEnd(p: Project): number {
  return clipsOnTrack(p, mainTrack(p).id).reduce((e, c) => Math.max(e, clipEnd(c)), 0);
}

/** Builds the edit at the end of the main track, with the song under it, in one undo step. */
export function makeAutoEdit(c: AutoEditChoice): boolean {
  const plan = autoPlan(c);
  if ('why' in plan) {
    toast(plan.why);
    return false;
  }
  const ids: string[] = [];
  let at = 0;
  const done = edit((p) => {
    at = mainEnd(p);
    const main = mainTrack(p).id;
    for (const piece of plan.pieces) {
      const m = getMedia(piece.mediaId)!;
      const clip = createClip(piece.kind, { name: m.asset.name, mediaId: piece.mediaId, duration: piece.duration });
      clip.inPoint = piece.inPoint;
      clip.speed = piece.speed;
      if (piece.kind === 'video' && c.musicId) clip.muted = true;
      if (piece.transition) clip.transition = { ...piece.transition };
      if (piece.anim) clip.anim = JSON.parse(JSON.stringify(piece.anim));
      addClip(p, clip, { at: at + piece.start, trackId: main });
      ids.push(clip.id);
    }
    if (c.musicId) {
      const m = getMedia(c.musicId)!;
      const song = createClip('audio', { name: m.asset.name, mediaId: c.musicId, duration: plan.length });
      addClip(p, song, { at, toMain: false });
      setAutoBeats(p, song.id, 1, plan.beats);
      ids.push(song.id);
    }
  }, ids);
  if (!done) return false;
  player.seek(at);
  const st = autoStyle(c.style);
  toast(`Made a ${Math.round(plan.length)} s ${st.name.toLowerCase()} edit with ${plan.pieces.length} shots`);
  return true;
}
