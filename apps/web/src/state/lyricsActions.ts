/**
 * Lyrics: pasted song words timed by tapping along as the song plays, or heard by the speech model, shown as
 * captions that fill with colour as they're sung.
 */
import { captionClips, lyricLines, projectDuration, timeLyrics, type Project, type TextStyle } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, getPlayhead, toast } from './editor';
import { placeCaptions } from './captionActions';
import { autoCaptions } from './speechActions';
import { player } from '../engine/player';

/** How lyrics look when they're made: big bold white letters that fill with yellow as they're sung. */
export const LYRIC_STYLE: Partial<TextStyle> = {
  font: 'Inter',
  size: 72,
  bold: true,
  color: '#ffffff',
  strokeColor: '#000000',
  strokeWidth: 6,
  align: 'center',
  highlight: '#ffd84a',
  karaoke: true,
};

const KEY = 'clipora.lyrics';
export interface LyricsState {
  text: string;
  /** Tapping along: when each line starts, in timeline seconds. */
  taps: number[];
  tapping: boolean;
}
function load(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}
export const lyrics = createStore<LyricsState>({ text: load(), taps: [], tapping: false });
export const useLyrics = <T,>(f: (s: LyricsState) => T) => useStore(lyrics, f);

export function setLyricsText(text: string): void {
  lyrics.set({ text });
  try {
    localStorage.setItem(KEY, text);
  } catch {
    /* nothing kept */
  }
}

const hasSound = (p: Project) => p.clips.some((c) => (c.kind === 'audio' || c.kind === 'video') && !c.muted);

/** Starts tapping along: the song plays from the playhead (or the start, at the end) and each tap starts a line. */
export function startTapping(): boolean {
  const p = editor.get().project;
  if (!lyricLines(lyrics.get().text).length) return false;
  if (!hasSound(p)) {
    toast('Add the song first: there is no sound in the project to tap along with.', 5000);
    return false;
  }
  if (getPlayhead() >= projectDuration(p) - 0.5) player.seek(0);
  lyrics.set({ tapping: true, taps: [] });
  player.play();
  return true;
}

/** Marks the start of the next line at the playhead. Finishes when every line has its start. */
export function tap(): void {
  const s = lyrics.get();
  if (!s.tapping) return;
  const lines = lyricLines(s.text);
  const t = getPlayhead();
  const last = s.taps[s.taps.length - 1];
  if (last !== undefined && t <= last + 0.15) return;
  const taps = [...s.taps, t];
  lyrics.set({ taps });
  if (taps.length >= lines.length) finishTapping();
}

/** Takes the last tap back and plays again from a little before it. */
export function undoTap(): void {
  const s = lyrics.get();
  if (!s.tapping || !s.taps.length) return;
  const taps = s.taps.slice(0, -1);
  lyrics.set({ taps });
  player.seek(Math.max(0, (s.taps[s.taps.length - 1] ?? 0) - 2));
  if (!player.isPlaying()) player.play();
}

export function cancelTapping(): void {
  if (!lyrics.get().tapping) return;
  player.pause();
  lyrics.set({ tapping: false, taps: [] });
}

/** Puts the tapped lines on the timeline as a new set of lyric captions, in one undo step. Returns how many lines. */
export function finishTapping(): number {
  const s = lyrics.get();
  if (!s.tapping) return 0;
  player.pause();
  lyrics.set({ tapping: false });
  const lines = lyricLines(s.text);
  const cues = timeLyrics(lines, s.taps, projectDuration(editor.get().project));
  if (!cues.length) {
    toast('No lines were tapped, so nothing was added.');
    return 0;
  }
  let first = '';
  edit((d) => {
    const made = placeCaptions(d, cues, 'auto', false);
    for (const c of made) c.text = { ...c.text!, ...LYRIC_STYLE, content: c.text!.content };
    first = made[0]?.id ?? '';
  }, []);
  if (first) editor.set({ selection: [first], inspectorTab: 'captions' });
  toast(`Timed ${cues.length} ${cues.length === 1 ? 'line' : 'lines'} of lyrics`);
  lyrics.set({ taps: [] });
  return cues.length;
}

/** Hears the words of the songs on the audio tracks with the speech model and shows them as lyrics. */
export async function autoLyrics(language: string): Promise<void> {
  const before = new Set(captionClips(editor.get().project).map((c) => c.caption!.group));
  await autoCaptions({ source: 'audio', language, replace: false });
  const made = captionClips(editor.get().project).filter((c) => !before.has(c.caption!.group));
  if (!made.length) return;
  const ids = new Set(made.map((c) => c.id));
  edit((d) => {
    for (const c of d.clips) if (ids.has(c.id)) c.text = { ...c.text!, ...LYRIC_STYLE, content: c.text!.content };
  });
}
