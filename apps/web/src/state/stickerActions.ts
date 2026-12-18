import { prefs } from './prefs';
import { addClip, addTrack, createClip, type Project } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, getPlayhead } from './editor';
import { stickerById } from '../stickers/library';

const KEY = 'clipora.recentStickers';
const MAX_RECENT = 16;

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && stickerById(x)).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

/** Stickers used lately, newest first; kept on this device. */
export const recentStickers = createStore<{ ids: string[] }>({ ids: readRecent() });
export const useRecentStickers = () => useStore(recentStickers, (s) => s.ids);

function remember(id: string): void {
  const ids = [id, ...recentStickers.get().ids.filter((x) => x !== id)].slice(0, MAX_RECENT);
  recentStickers.set({ ids });
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    /* private mode: recents last for this visit only */
  }
}

export function clearRecentStickers(): void {
  recentStickers.set({ ids: [] });
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing kept */
  }
}

/** Puts a sticker on an overlay track at the playhead (or at `at`), 3 seconds long, and selects it. */
export function addSticker(id: string, at?: number, place: { trackId?: string; newTrack?: boolean } = {}): void {
  const def = stickerById(id);
  if (!def) return;
  const clip = createClip('sticker', { name: def.name, sticker: { id }, duration: prefs().text });
  edit((p: Project) => {
    const trackId = place.newTrack ? addTrack(p, 'overlay').id : place.trackId;
    addClip(p, clip, { at: at ?? getPlayhead(), trackId, toMain: false });
  }, [clip.id]);
  editor.set({ inspectorTab: 'sticker' });
  remember(id);
}
