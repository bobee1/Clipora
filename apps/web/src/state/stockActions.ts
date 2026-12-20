/** The library: making a clip the first time it is used, and putting it on the timeline (overlays mixed in, above the video). */
import { addClip, addTrack, createClip, mediaClipLength, stockById, type Project, wholeFrames } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, getPlayhead, toast } from './editor';
import { addDerivedMedia } from './actions';
import { allMedia, getMedia } from '../media/library';
import { makeStockFile } from '../media/stock';

interface StockState {
  /** Clips being made, and how far along (0 to 1). */
  making: Record<string, number>;
}

export const stockState = createStore<StockState>({ making: {} });
export const useStock = <T,>(sel: (s: StockState) => T) => useStore(stockState, sel);

const setMaking = (id: string, f: number | null) =>
  stockState.set((s) => {
    const making = { ...s.making };
    if (f === null) delete making[id];
    else making[id] = f;
    return { making };
  });

const pending = new Map<string, Promise<string | null>>();

/** The media file for a library clip in this project, made the first time it is needed. */
export function stockMedia(id: string): Promise<string | null> {
  const def = stockById(id);
  if (!def) return Promise.resolve(null);
  const have = allMedia().find((m) => m.asset.derived && m.asset.stock === id);
  if (have) return Promise.resolve(have.asset.id);
  const running = pending.get(id);
  if (running) return running;
  const job = (async () => {
    setMaking(id, 0);
    try {
      const file = await makeStockFile(id, (f) => setMaking(id, f));
      const asset = await addDerivedMedia(file, { stock: id });
      return asset.id;
    } catch {
      toast(`Couldn't make ${def.name} here.`);
      return null;
    } finally {
      setMaking(id, null);
      pending.delete(id);
    }
  })();
  pending.set(id, job);
  return job;
}

export interface StockPlace {
  /** A track to put it on. */
  trackId?: string;
  /** Put it on a new track above the video. */
  newOverlay?: boolean;
  /** Put it on the main track (backgrounds and elements go there when nothing else is said). */
  toMain?: boolean;
}

/**
 * Puts a library clip on the timeline at the playhead (or at `at`) and selects it. Backgrounds and elements go on
 * the main track; overlays go on a track above it, mixed in with their own blend mode, so the video shows through.
 */
export async function addStock(id: string, at?: number, place: StockPlace = {}): Promise<string | null> {
  const def = stockById(id);
  if (!def) return null;
  const t = at ?? getPlayhead();
  const mediaId = await stockMedia(id);
  const m = getMedia(mediaId ?? undefined);
  if (!mediaId || !m) return null;
  const clip = createClip(m.asset.kind === 'image' ? 'image' : 'video', { name: def.name, mediaId, duration: m.asset.kind === 'image' ? def.duration : wholeFrames(mediaClipLength(m.asset), editor.get().project.fps) });
  const overlay = def.kind === 'overlay';
  if (overlay && def.blend) clip.blend = def.blend;
  const toMain = place.toMain ?? (!overlay && !place.trackId && !place.newOverlay);
  edit((p: Project) => {
    const trackId = place.newOverlay ? addTrack(p, 'overlay').id : place.trackId;
    addClip(p, clip, { at: t, trackId, toMain });
  }, [clip.id]);
  toast(overlay ? `Added ${def.name} above your video, mixed in with ${def.blend === 'screen' ? 'Screen' : 'Overlay'}.` : `Added ${def.name}.`);
  return clip.id;
}
