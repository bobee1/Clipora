import { clampPref, EDIT_PREF_DEFAULTS, mediaClipLength, normalizeEditPrefs, prefClipLength, type EditPrefs, type MediaAsset } from '@clipora/core';
import { createStore, useStore } from './createStore';

/** Editor preferences (how long new clips are), kept in this browser for every project. */
const KEY = 'clipora.prefs';

function read(): EditPrefs {
  try {
    return normalizeEditPrefs(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return { ...EDIT_PREF_DEFAULTS };
  }
}

export const prefsStore = createStore<EditPrefs>(read());
export const usePrefs = () => useStore(prefsStore, (s) => s);
export const prefs = (): EditPrefs => prefsStore.get();

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefsStore.get()));
  } catch {
    /* storage blocked: kept for this visit only */
  }
}

export function setPref(k: keyof EditPrefs, v: unknown): void {
  prefsStore.set({ [k]: clampPref(k, v) } as Partial<EditPrefs>);
  save();
}

export function resetPrefs(): void {
  prefsStore.set({ ...EDIT_PREF_DEFAULTS });
  save();
}

/** How long a media item is when it is added to the timeline: still photos take the photo preference. */
export function clipLength(a: Pick<MediaAsset, 'kind' | 'duration' | 'anim'>): number {
  return prefClipLength(a, prefs(), mediaClipLength(a));
}
