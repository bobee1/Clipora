/**
 * The music library's tracks as sound: the composer and instruments live in packages/core (music.ts and
 * musicsynth.ts); this file runs them a little at a time so the page stays responsive, turns the result into an
 * AudioBuffer, and keeps finished tracks in the browser's cache so they open at once next time.
 */
import { musicById, renderMusicSteps, type MusicDef } from '@clipora/core';
import { SAMPLE_RATE } from './library';
import { wav } from './samples';

// Bump when the composer or instruments change, so old renders aren't reused.
const MUSIC_CACHE = 'clipora-music-v1';

const pause = () => new Promise<void>((r) => setTimeout(r, 0));

/** Plays a whole track into a buffer, pausing now and then for the page. */
export async function renderTrack(def: MusicDef, onProgress?: (f: number) => void): Promise<AudioBuffer> {
  const g = renderMusicSteps(def, SAMPLE_RATE);
  let t = performance.now();
  for (;;) {
    const r = g.next();
    if (r.done) {
      const b = new AudioBuffer({ length: r.value.left.length, numberOfChannels: 2, sampleRate: SAMPLE_RATE });
      b.copyToChannel(r.value.left as Float32Array<ArrayBuffer>, 0);
      b.copyToChannel(r.value.right as Float32Array<ArrayBuffer>, 1);
      return b;
    }
    onProgress?.(r.value);
    if (performance.now() - t > 30) {
      await pause();
      t = performance.now();
    }
  }
}

let decoder: OfflineAudioContext | null = null;

async function fromCache(id: string): Promise<AudioBuffer | null> {
  try {
    if (!('caches' in window)) return null;
    const c = await caches.open(MUSIC_CACHE);
    const r = await c.match('/clipora-music/' + id);
    if (!r) return null;
    decoder ??= new OfflineAudioContext(2, 1, SAMPLE_RATE);
    return await decoder.decodeAudioData(await r.arrayBuffer());
  } catch {
    return null;
  }
}

async function keep(id: string, b: AudioBuffer): Promise<void> {
  try {
    if (!('caches' in window)) return;
    const c = await caches.open(MUSIC_CACHE);
    await c.put('/clipora-music/' + id, new Response(wav(b), { headers: { 'content-type': 'audio/wav' } }));
  } catch {
    /* the cache is only a speed-up */
  }
}

const cache = new Map<string, Promise<AudioBuffer>>();

/** A library track as sound: from memory, the browser's cache, or made now (once; later calls share it). */
export function renderMusic(id: string): Promise<AudioBuffer> {
  const def = musicById(id);
  if (!def) return Promise.reject(new Error('unknown track ' + id));
  let p = cache.get(id);
  if (!p) {
    p = (async () => {
      const hit = await fromCache(id);
      if (hit) return hit;
      const b = await renderTrack(def);
      void keep(id, b);
      return b;
    })();
    cache.set(id, p);
    p.catch(() => cache.delete(id));
  }
  return p;
}
