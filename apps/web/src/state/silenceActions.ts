/** Remove silences: the pauses found in the selected clip's own sound, shown on the timeline and cut on request. */
import { DEFAULT_KEEP, DEFAULT_PAUSE, KEEP_MAX, PAUSE_MAX, PAUSE_MIN, clipById, clipPauses, removeRanges, type Clip } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, toast } from './editor';
import { getMedia } from '../media/library';
import { bufferActivity } from '../engine/ducking';
import { denoised } from '../engine/cleanup';

interface SilenceState {
  minPause: number;
  keep: number;
  /** The clip whose pauses are marked on the timeline, while its panel is open. */
  showing: string | null;
}

const KEY = 'clipora.silences';
function load(): SilenceState {
  const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SilenceState>;
    return { minPause: clamp(s.minPause, PAUSE_MIN, PAUSE_MAX, DEFAULT_PAUSE), keep: clamp(s.keep, 0, KEEP_MAX, DEFAULT_KEEP), showing: null };
  } catch {
    return { minPause: DEFAULT_PAUSE, keep: DEFAULT_KEEP, showing: null };
  }
}

export const silenceState = createStore<SilenceState>(load());
export const useSilences = <T,>(sel: (s: SilenceState) => T) => useStore(silenceState, sel);

export function setSilenceOptions(o: Partial<Pick<SilenceState, 'minPause' | 'keep'>>): void {
  silenceState.set(o);
  const { minPause, keep } = silenceState.get();
  try {
    localStorage.setItem(KEY, JSON.stringify({ minPause, keep }));
  } catch {
    /* private mode */
  }
}

/** The clip's own sound as it is heard (after noise reduction), or undefined when it has none loaded. */
function soundOf(c: Clip): AudioBuffer | undefined {
  const raw = getMedia(c.mediaId)?.audio;
  if (!raw) return undefined;
  return c.denoise ? denoised(raw, c.denoise) : raw;
}

/** The pauses in a clip's sound, as timeline ranges; null when the clip has no sound to read. */
export function pausesOf(c: Clip, o = silenceState.get()): [number, number][] | null {
  if (c.kind !== 'video' && c.kind !== 'audio') return null;
  const buf = soundOf(c);
  if (!buf) return null;
  return clipPauses(c, bufferActivity(buf), { minPause: o.minPause, keep: o.keep });
}

/** Cuts the pauses out of a clip, closing the gaps, as one undo step. */
export function removeSilences(id: string): number {
  const c = clipById(editor.get().project, id);
  const pauses = c ? pausesOf(c) : null;
  if (!c || !pauses?.length) {
    toast('No pauses to remove with these settings.');
    return 0;
  }
  let res = { kept: [] as string[], removed: 0, cuts: 0 };
  edit((d) => {
    res = removeRanges(d, id, pauses);
  }, [id]);
  if (!res.removed) {
    toast('Those pauses are too short to cut.');
    return 0;
  }
  editor.set({ selection: res.kept.slice(0, 1), inspectorTab: 'audio' });
  silenceState.set({ showing: res.kept[0] ?? null });
  const n = res.cuts;
  toast(`Removed ${n} ${n === 1 ? 'pause' : 'pauses'} (${res.removed.toFixed(1)} s)`);
  return n;
}
