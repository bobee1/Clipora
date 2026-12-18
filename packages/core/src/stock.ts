import type { BlendMode } from './types';

/**
 * The library: short stock clips of Clipora's own (moving backgrounds, overlays to lay over a video, and a countdown),
 * drawn by code and made into video files the first time they are used. Nothing is downloaded or licensed.
 */

export type StockKind = 'background' | 'overlay' | 'element';

export const STOCK_KINDS: { id: StockKind; label: string }[] = [
  { id: 'background', label: 'Backgrounds' },
  { id: 'overlay', label: 'Overlays' },
  { id: 'element', label: 'Elements' },
];

export interface StockDef {
  id: string;
  name: string;
  kind: StockKind;
  /** Words it can be found by, besides its name. */
  tags: string[];
  /** Length in seconds. */
  duration: number;
  /** How an overlay mixes with what is below it. */
  blend?: BlendMode;
  /** True when the last frame leads straight back into the first, so copies placed end to end play as one. */
  seamless: boolean;
  /** One line on what it is. */
  note: string;
}

/** Size and frame rate the clips are made at. */
export const STOCK_W = 1280;
export const STOCK_H = 720;
export const STOCK_FPS = 30;

export const STOCK: StockDef[] = [
  { id: 'aurora', name: 'Aurora', kind: 'background', tags: ['northern lights', 'night', 'glow', 'calm', 'green'], duration: 8, seamless: true, note: 'Glowing bands drifting over a night sky' },
  { id: 'bokeh', name: 'Bokeh lights', kind: 'background', tags: ['lights', 'blur', 'warm', 'party', 'circles'], duration: 8, seamless: true, note: 'Soft out-of-focus lights rising' },
  { id: 'starfield', name: 'Starfield', kind: 'background', tags: ['space', 'stars', 'warp', 'fly', 'night'], duration: 8, seamless: true, note: 'Flying through stars' },
  { id: 'neon-grid', name: 'Neon grid', kind: 'background', tags: ['retro', 'synthwave', '80s', 'sun', 'road'], duration: 8, seamless: true, note: 'A glowing grid racing to a striped sun' },
  { id: 'waves', name: 'Pastel waves', kind: 'background', tags: ['sea', 'soft', 'pink', 'blue', 'calm'], duration: 8, seamless: true, note: 'Layers of soft waves rolling' },
  { id: 'confetti', name: 'Confetti', kind: 'background', tags: ['party', 'celebrate', 'birthday', 'fun', 'colour'], duration: 8, seamless: true, note: 'Paper confetti tumbling down' },
  { id: 'clouds', name: 'Blue sky', kind: 'background', tags: ['clouds', 'day', 'sky', 'fresh', 'outdoor'], duration: 8, seamless: true, note: 'Clouds drifting across a blue sky' },
  { id: 'blobs', name: 'Colour blobs', kind: 'background', tags: ['gradient', 'liquid', 'abstract', 'purple', 'modern'], duration: 8, seamless: true, note: 'Bright colours flowing into each other' },
  { id: 'light-leak', name: 'Light leak', kind: 'overlay', tags: ['film', 'warm', 'glow', 'vintage', 'flare'], duration: 8, blend: 'screen', seamless: true, note: 'Warm light washing in from the edge' },
  { id: 'film-grain', name: 'Old film', kind: 'overlay', tags: ['grain', 'dust', 'scratches', 'vintage', 'retro'], duration: 8, blend: 'overlay', seamless: false, note: 'Grain, dust and scratches of an old print' },
  { id: 'snow', name: 'Snow', kind: 'overlay', tags: ['winter', 'christmas', 'cold', 'falling', 'white'], duration: 8, blend: 'screen', seamless: true, note: 'Snow falling in three depths' },
  { id: 'rain', name: 'Rain', kind: 'overlay', tags: ['storm', 'wet', 'weather', 'sad', 'falling'], duration: 8, blend: 'screen', seamless: true, note: 'Steady rain streaking down' },
  { id: 'sparkles', name: 'Sparkles', kind: 'overlay', tags: ['glitter', 'stars', 'magic', 'shine', 'twinkle'], duration: 8, blend: 'screen', seamless: true, note: 'Little stars twinkling' },
  { id: 'lens-flare', name: 'Lens flare', kind: 'overlay', tags: ['sun', 'light', 'cinematic', 'glow', 'flare'], duration: 8, blend: 'screen', seamless: true, note: 'A bright light sweeping across with its reflections' },
  { id: 'vhs', name: 'VHS lines', kind: 'overlay', tags: ['tape', 'retro', 'glitch', '90s', 'scanlines'], duration: 8, blend: 'overlay', seamless: false, note: 'Scan lines, a rolling band and tape noise' },
  { id: 'countdown', name: 'Countdown', kind: 'element', tags: ['3 2 1', 'intro', 'leader', 'timer', 'start'], duration: 3, seamless: false, note: 'A film-leader count from 3 to 1' },
];

export function stockById(id: string): StockDef | undefined {
  return STOCK.find((s) => s.id === id);
}

/** Number of frames a clip is made of. */
export function stockFrames(def: StockDef): number {
  return Math.round(def.duration * STOCK_FPS);
}

/**
 * Where something that repeats `cycles` times over the clip is at time t, from 0 to 1. Whole cycles end where they
 * began, which is what makes a clip loop without a jump.
 */
export function loopPhase(t: number, duration: number, cycles = 1): number {
  const x = (t / duration) * Math.round(cycles);
  return x - Math.floor(x);
}

/** A fixed random number from 0 to 1 for an index and a stream, the same every time. */
export function hash01(i: number, stream = 0): number {
  let h = (Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(stream + 7, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

/** The clips whose name, kind or words match a search (every word must match), optionally of one kind. */
export function searchStock(query: string, kind?: StockKind): StockDef[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return STOCK.filter((s) => {
    if (kind && s.kind !== kind) return false;
    const hay = [s.name, s.kind, STOCK_KINDS.find((k) => k.id === s.kind)!.label, s.note, ...s.tags].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
