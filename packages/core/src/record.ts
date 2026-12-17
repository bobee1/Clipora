/** Recording the screen or camera: the size of the file, where the camera bubble sits, and the teleprompter's scroll. */

export type RecordSource = 'screen' | 'camera' | 'both';
export type BubbleCorner = 'tl' | 'tr' | 'bl' | 'br';

/** The recording's size: the source's own size, at most `maxLong` on its long side, both sides even (encoders need that). */
export function recordSize(w: number, h: number, maxLong = 1920): { width: number; height: number } {
  if (!(w > 0) || !(h > 0)) return { width: 1280, height: 720 };
  const k = Math.min(1, maxLong / Math.max(w, h));
  const even = (v: number) => Math.max(2, Math.round((v * k) / 2) * 2);
  return { width: even(w), height: even(h) };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The camera bubble: a circle a quarter of the short side across, a margin in from the chosen corner. */
export function bubbleRect(width: number, height: number, corner: BubbleCorner, share = 0.26): Rect {
  const d = Math.round(Math.min(width, height) * share);
  const m = Math.round(Math.min(width, height) * 0.04);
  const x = corner === 'tl' || corner === 'bl' ? m : width - m - d;
  const y = corner === 'tl' || corner === 'tr' ? m : height - m - d;
  return { x, y, w: d, h: d };
}

/** Where to draw a source of size sw×sh to cover a box completely (cropping the overflow), centred. */
export function coverRect(sw: number, sh: number, box: Rect): Rect {
  if (!(sw > 0) || !(sh > 0)) return { ...box };
  const k = Math.max(box.w / sw, box.h / sh);
  const w = sw * k;
  const h = sh * k;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/** Where to draw a source of size sw×sh to fit inside a box with nothing cut, centred. */
export function containRect(sw: number, sh: number, box: Rect): Rect {
  if (!(sw > 0) || !(sh > 0)) return { ...box };
  const k = Math.min(box.w / sw, box.h / sh);
  const w = sw * k;
  const h = sh * k;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/**
 * How far the teleprompter text has scrolled, in pixels, after `seconds` of recording.
 * Speed 1 to 10 maps to about 15 to 150 pixels a second at text size 32; bigger text scrolls faster to read at the same pace.
 * It stops when the last line reaches the top of the box.
 */
export function promptOffset(seconds: number, speed: number, size: number, textHeight: number): number {
  const pxPerSec = 15 * Math.max(1, Math.min(10, speed)) * (size / 32);
  return Math.max(0, Math.min(Math.max(0, textHeight), seconds * pxPerSec));
}

/** A short name for a recording: "Screen recording 2", "Camera recording 1". */
export function recordingName(source: RecordSource, n: number): string {
  return `${source === 'camera' ? 'Camera' : 'Screen'} recording ${n}`;
}
