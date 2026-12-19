import type { Clip, TextStyle } from './types';

/**
 * Scrolling text: rolling credits that move up the frame, or a ticker that runs across it. The text comes in from
 * one edge and leaves by the other. With `fit` it does so exactly over the clip; otherwise it moves at `speed`
 * (frame heights per second for up and down, frame widths per second for left and right) and is cut off where the
 * clip ends. The other direction keeps the clip's own place, so credits can sit left of centre and a ticker low.
 */
export type ScrollDir = 'up' | 'down' | 'left' | 'right';

export interface TextScroll {
  dir: ScrollDir;
  /** Enter and leave exactly over the clip's length. Missing is true. */
  fit?: boolean;
  /** For fit false: how far it moves each second, as a share of the frame along the way it moves. */
  speed?: number;
  /** A strip across the whole frame behind a ticker, in this colour; null or missing is none. */
  band?: string | null;
}

export const SCROLL_DIRS: { id: ScrollDir; name: string }[] = [
  { id: 'up', name: 'Up' },
  { id: 'down', name: 'Down' },
  { id: 'left', name: 'Left' },
  { id: 'right', name: 'Right' },
];

export const SCROLL_SPEED_MIN = 0.02;
export const SCROLL_SPEED_MAX = 1.5;
export const SCROLL_SPEED = 0.15;

export const isVertical = (d: ScrollDir) => d === 'up' || d === 'down';

/** Keeps a scroll's settings in range. */
export function normalizeScroll(s: Partial<TextScroll> | null | undefined): TextScroll | null {
  if (!s || !SCROLL_DIRS.some((d) => d.id === s.dir)) return null;
  const out: TextScroll = { dir: s.dir! };
  if (s.fit === false) {
    out.fit = false;
    out.speed = Math.min(SCROLL_SPEED_MAX, Math.max(SCROLL_SPEED_MIN, typeof s.speed === 'number' && isFinite(s.speed) ? s.speed : SCROLL_SPEED));
  }
  if (typeof s.band === 'string' && s.band) out.band = s.band;
  return out;
}

/** How far the text travels from fully outside one edge to fully outside the other, in frame pixels. */
export function scrollTravel(dir: ScrollDir, frameW: number, frameH: number, boxW: number, boxH: number): number {
  return isVertical(dir) ? frameH + boxH : frameW + boxW;
}

/** Seconds the whole pass takes at the scroll's speed (or the clip's length when fitted). */
export function scrollSeconds(s: TextScroll, clipDuration: number, frameW: number, frameH: number, boxW: number, boxH: number): number {
  if (s.fit !== false) return clipDuration;
  const frame = isVertical(s.dir) ? frameH : frameW;
  return scrollTravel(s.dir, frameW, frameH, boxW, boxH) / (frame * (s.speed ?? SCROLL_SPEED));
}

/**
 * Where the middle of the text is at clip-local time lt, along the way it moves, in frame pixels: x for left and
 * right, y for up and down. At lt = 0 the text sits just outside the edge it comes in from.
 */
export function scrollCentre(s: TextScroll, lt: number, clipDuration: number, frameW: number, frameH: number, boxW: number, boxH: number): number {
  const T = scrollSeconds(s, clipDuration, frameW, frameH, boxW, boxH);
  const p = T > 0 ? Math.max(0, lt) / T : 1;
  const travel = scrollTravel(s.dir, frameW, frameH, boxW, boxH);
  const half = (isVertical(s.dir) ? boxH : boxW) / 2;
  const span = isVertical(s.dir) ? frameH : frameW;
  // Coming in from the far edge (bottom or right) and moving towards 0, or the other way.
  const fromFar = s.dir === 'up' || s.dir === 'left';
  return fromFar ? span + half - p * travel : -half + p * travel;
}

/** Sets or clears a text clip's scroll. Returns false for a clip that isn't text. */
export function setScroll(c: Clip, s: Partial<TextScroll> | null): boolean {
  if (c.kind !== 'text' || !c.text) return false;
  const n = normalizeScroll(s);
  if (n) c.text.scroll = n;
  else delete c.text.scroll;
  return true;
}

/** The clip length that lets a scroll at its speed pass once from edge to edge. */
export function fitLength(s: TextScroll, frameW: number, frameH: number, boxW: number, boxH: number): number {
  return scrollSeconds({ ...s, fit: false, speed: s.speed ?? SCROLL_SPEED }, 0, frameW, frameH, boxW, boxH);
}

/** Sample credits for the ready-made roll: a title and role and name pairs, with gaps between groups. */
export const CREDITS_TEXT = ['The End', '', 'Directed by', 'Your Name', '', 'Edited by', 'Your Name', '', 'Music', 'Your Music', '', 'Made with Clipora'].join('\n');
export const TICKER_TEXT = 'Latest: write your news here  •  Add more lines with dots between them  •  Thanks for watching';

/** The text style of the ready-made credits and ticker. */
export function creditsStyle(): Partial<TextStyle> {
  return { content: CREDITS_TEXT, size: 64, align: 'center', lineHeight: 1.5, scroll: { dir: 'up' } };
}
export function tickerStyle(): Partial<TextStyle> {
  return { content: TICKER_TEXT, size: 56, scroll: { dir: 'left', band: '#c81e3a' } };
}
