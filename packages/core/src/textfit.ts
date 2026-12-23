import { CAPTION_Y, DEFAULT_GROUP } from './captions';
import { hasNoSpaceScript, textWidth, wordSegments } from './wordsplit';

/**
 * Keeping captions and text inside the frame when the video changes shape (step 131). A tall frame (9:16, 4:5)
 * keeps clear of the bars that phone apps draw over a video: the top tenth and the bottom fifth. Every frame keeps a
 * margin at its sides.
 */
export interface SafeArea {
  /** Shares of the frame's width (left, right) and height (top, bottom) kept clear. */
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** A frame at least this much taller than wide counts as a phone video, with app bars over its top and bottom. */
export const TALL = 1.2;

export function isTall(w: number, h: number): boolean {
  return h >= w * TALL;
}

export function safeArea(w: number, h: number): SafeArea {
  return isTall(w, h) ? { left: 0.07, right: 0.07, top: 0.1, bottom: 0.2 } : { left: 0.05, right: 0.05, top: 0.05, bottom: 0.05 };
}

export interface Fit {
  /** What to multiply the clip's scale by (1 when it already fits; never more than 1). */
  f: number;
  /** The clip's centre, as shares of the frame's width and height from its centre. */
  x: number;
  y: number;
  changed: boolean;
}

/**
 * Where a box (w by h, in project pixels, centred at x, y) goes to sit inside the frame's safe area: shrunk only if
 * it is bigger than the area, then moved the least that brings it inside.
 */
export function fitInFrame(box: { w: number; h: number }, at: { x: number; y: number }, frame: { w: number; h: number }): Fit {
  const s = safeArea(frame.w, frame.h);
  const availW = frame.w * (1 - s.left - s.right);
  const availH = frame.h * (1 - s.top - s.bottom);
  const f = Math.min(1, availW / Math.max(1, box.w), availH / Math.max(1, box.h));
  const w = box.w * f;
  const h = box.h * f;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const cx = clamp(at.x * frame.w, -frame.w / 2 + s.left * frame.w + w / 2, frame.w / 2 - s.right * frame.w - w / 2);
  const cy = clamp(at.y * frame.h, -frame.h / 2 + s.top * frame.h + h / 2, frame.h / 2 - s.bottom * frame.h - h / 2);
  const x = cx / frame.w;
  const y = cy / frame.h;
  const changed = f < 0.999 || Math.abs(x - at.x) > 1e-4 || Math.abs(y - at.y) > 1e-4;
  return { f, x, y, changed };
}

/**
 * The text split into two lines at the word break nearest its middle by width, or null if it is one word. Chinese,
 * Japanese and Thai split between the words the browser's word finder gives.
 */
export function balancedBreak(text: string): string | null {
  const t = text.trim();
  if (!t || t.includes('\n')) return null;
  // the places a line may break: after a space, or between two words of a script written without spaces
  const cuts: number[] = [];
  if (hasNoSpaceScript(t)) {
    let at = 0;
    for (const w of wordSegments(t)) {
      at += w.text.length;
      if (at < t.length && !/^\s/.test(t.slice(at))) cuts.push(at);
    }
  }
  for (let i = 1; i < t.length; i++) if (t[i] === ' ' && t[i - 1] !== ' ') cuts.push(i);
  if (!cuts.length) return null;
  const total = textWidth(t);
  let best = -1;
  let bestGap = Infinity;
  for (const c of cuts) {
    const gap = Math.abs(textWidth(t.slice(0, c)) - total / 2);
    if (gap < bestGap) {
      bestGap = gap;
      best = c;
    }
  }
  const a = t.slice(0, best).trimEnd();
  const b = t.slice(best).trimStart();
  return a && b ? `${a}\n${b}` : null;
}

/** How many letters' width a caption line may take in a frame, at the captions' own size (64 at 1080). */
export function captionMaxChars(w: number, h: number, size = 64): number {
  const s = safeArea(w, h);
  const room = w * (1 - s.left - s.right);
  // a bold letter with its outline takes about 0.62 of the size
  const per = 0.62 * size * (Math.min(w, h) / 1080);
  return Math.max(12, Math.min(DEFAULT_GROUP.maxChars, Math.floor(room / per)));
}

/** Where new captions sit, as a share of the frame's height below its middle: above the app bars in a tall frame. */
export function captionY(w: number, h: number): number {
  return isTall(w, h) ? 0.22 : CAPTION_Y;
}
