import { createStore, useStore } from './createStore';
import { toast } from './editor';

/**
 * The preview axis: with it on, pointing at the timeline shows the frame under the pointer in the preview, without
 * moving the playhead. Leaving the timeline, pressing on it or playing goes back to the playhead's frame.
 * The setting belongs to this browser, not to a project.
 */
const PREF = 'clipora.previewAxis';

function readPref(): boolean {
  try {
    return localStorage.getItem(PREF) === '1';
  } catch {
    return false;
  }
}

export const skimStore = createStore<{ on: boolean }>({ on: readPref() });
export const useSkimOn = () => useStore(skimStore, (s) => s.on);

export function setPreviewAxis(on: boolean): void {
  skimStore.set({ on });
  try {
    localStorage.setItem(PREF, on ? '1' : '0');
  } catch {
    /* private mode: kept for this visit only */
  }
  if (!on) setSkim(null);
}

export function togglePreviewAxis(): void {
  const on = !skimStore.get().on;
  setPreviewAxis(on);
  toast(on ? 'Preview axis on: point at the timeline to see that frame' : 'Preview axis off', 1800);
}

let skim: number | null = null;
const subs = new Set<(t: number | null) => void>();

/** The time under the pointer on the timeline, or null when the preview follows the playhead. */
export const getSkim = (): number | null => skim;

export function setSkim(t: number | null): void {
  const v = t === null || !skimStore.get().on ? null : Math.max(0, t);
  if (v === skim) return;
  skim = v;
  subs.forEach((f) => f(v));
}

export function onSkim(fn: (t: number | null) => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}
