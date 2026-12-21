/**
 * Remove background: a clip keeps only the people in its picture. The cut-out shape (the matte) is worked out per
 * source frame on the device and kept with the media; the clip holds only how the edge looks.
 */
import type { Clip } from './types';

export interface ClipCutout {
  /** How soft the edge is, 0 to 1. */
  feather: number;
  /** Moves the edge in (negative) or out (positive), -1 to 1. */
  edge: number;
  /** An outline around the cut-out: colour as #rrggbb and thickness in project pixels (short side 1080); 0 is off. */
  stroke: { color: string; width: number };
  /** Smart cutout: keep the object picked by these clicks instead of the people. Absent means people. */
  target?: CutoutTarget;
}

/** A click on the picture: where (shares of the whole source picture) and whether it marks a part to keep. */
export interface CutoutPoint {
  x: number;
  y: number;
  keep: boolean;
}

/** The object to keep: the clicks, all on the source frame at `at` seconds, which the rest of a video follows from. */
export interface CutoutTarget {
  points: CutoutPoint[];
  at: number;
}

/** Clicks kept on one object; older ones drop off. */
export const CUTOUT_POINTS_MAX = 12;
/** An object's matte is worked out on every third matte frame (ten a second) and the nearest is used between. */
export const OBJECT_STEP = 3;

export const STROKE_COLORS = ['#ffffff', '#000000', '#ff4f73', '#ffd36e', '#3ccf91', '#3d8bff', '#b388ff'] as const;

/** Frames per second the matte is worked out at, for video. */
export const MATTE_FPS = 30;

export function newCutout(): ClipCutout {
  return { feather: 0.2, edge: 0, stroke: { color: '#ffffff', width: 0 } };
}

export function canCutout(c: Clip): boolean {
  return c.kind === 'video' || c.kind === 'image';
}

/** Turns remove background on or off; returns false when nothing changed. */
export function setCutout(c: Clip, on: boolean): boolean {
  if (!canCutout(c) || on === !!c.cutout) return false;
  if (on) c.cutout = newCutout();
  else delete c.cutout;
  return true;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Blur the background: sets how strongly what's behind the people is blurred, 0 (off) to 100. It works from the
 * same people matte as Remove background. Returns false when nothing changed.
 */
export function setBackgroundBlur(c: Clip, v: number): boolean {
  if (!canCutout(c) || !Number.isFinite(v)) return false;
  const next = Math.round(clamp(v, 0, 100));
  if (next === (c.backgroundBlur ?? 0)) return false;
  if (next) c.backgroundBlur = next;
  else delete c.backgroundBlur;
  return true;
}

/** How far the background is blurred, as a share of the picture's short side; 100 is 4%. */
export function backgroundBlurRadius(amount: number): number {
  return (clamp(amount, 0, 100) / 100) * 0.04;
}

/** Whether the clip needs the people matte: for Remove background with people, or to blur the background. */
export function needsPeopleMatte(c: Clip): boolean {
  return canCutout(c) && ((!!c.cutout && !c.cutout.target) || (c.backgroundBlur ?? 0) > 0);
}

/** Changes one setting, kept in range. */
export function setCutoutValue(c: Clip, key: 'feather' | 'edge' | 'strokeWidth', v: number): boolean {
  if (!c.cutout || !Number.isFinite(v)) return false;
  if (key === 'feather') c.cutout.feather = clamp(v, 0, 1);
  else if (key === 'edge') c.cutout.edge = clamp(v, -1, 1);
  else c.cutout.stroke = { ...c.cutout.stroke, width: clamp(v, 0, 60) };
  return true;
}

export function setStrokeColor(c: Clip, color: string): boolean {
  if (!c.cutout || !/^#[0-9a-f]{6}$/i.test(color)) return false;
  c.cutout.stroke = { ...c.cutout.stroke, color: color.toLowerCase() };
  return true;
}

/** The matte frame for a source time. Photos have one frame. */
export function matteIndex(sourceTime: number, isVideo: boolean): number {
  return isVideo ? Math.max(0, Math.round(sourceTime * MATTE_FPS)) : 0;
}

/** Matte frames a clip needs: from its in point to the end of the source it uses. */
export function matteRange(c: Clip, sourceEnd: number): [number, number] {
  if (c.kind !== 'video') return [0, 0];
  return [matteIndex(c.inPoint, true), matteIndex(sourceEnd, true)];
}

/**
 * How much of the matte's value is kept, as a lookup from 0..255 to 0..255: the edge setting moves the cut point and
 * the result is a smooth step around it, so a low-resolution matte still scales up without hard steps.
 */
export function matteCurve(edge: number): Uint8Array {
  const mid = clamp(0.5 - edge * 0.4, 0.05, 0.95);
  const half = 0.18;
  const out = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const x = clamp((i / 255 - (mid - half)) / (2 * half), 0, 1);
    out[i] = Math.round(255 * x * x * (3 - 2 * x));
  }
  return out;
}

/** What the clip keeps: the people, or an object picked by clicks. */
export function setCutoutKeep(c: Clip, what: 'people' | 'object'): boolean {
  if (!c.cutout) return false;
  if (what === 'people') {
    if (!c.cutout.target) return false;
    delete c.cutout.target;
    return true;
  }
  if (c.cutout.target) return false;
  c.cutout.target = { points: [], at: 0 };
  return true;
}

/**
 * Adds a click on the frame at source time `at`. Clicks belong to one frame, so a click on another frame starts the
 * object again from there.
 */
export function addCutoutPoint(c: Clip, x: number, y: number, keep: boolean, at: number): boolean {
  if (!c.cutout || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return false;
  const frame = c.kind === 'video' ? matteIndex(at, true) : 0;
  const t = c.cutout.target;
  const pt = { x: Math.round(x * 1e4) / 1e4, y: Math.round(y * 1e4) / 1e4, keep };
  if (!t || !t.points.length || (c.kind === 'video' && matteIndex(t.at, true) !== frame)) {
    if (!keep) return false; // The first click has to say what to keep.
    c.cutout.target = { points: [pt], at: c.kind === 'video' ? frame / MATTE_FPS : 0 };
    return true;
  }
  t.points.push(pt);
  // The first click always marks what to keep, so the oldest of the others drops off.
  while (t.points.length > CUTOUT_POINTS_MAX) t.points.splice(1, 1);
  return true;
}

/** Takes the last click back; with none left the object is unpicked. */
export function undoCutoutPoint(c: Clip): boolean {
  const t = c.cutout?.target;
  if (!t?.points.length) return false;
  t.points.pop();
  if (t.points.length && !t.points.some((p) => p.keep)) t.points.length = 0;
  return true;
}

export function clearCutoutPoints(c: Clip): boolean {
  const t = c.cutout?.target;
  if (!t?.points.length) return false;
  t.points = [];
  return true;
}

/** Whether the clip keeps an object that has been picked. */
export function hasObjectTarget(c: Clip): boolean {
  return !!c.cutout?.target?.points.length;
}

/**
 * The name a clip's matte is kept under: the media's own id for people (shared by every clip of the file), and the
 * id with a short fingerprint of the clicks for an object, so each object has its own and the same clicks find it again.
 */
export function matteKey(mediaId: string, cut: ClipCutout | undefined): string {
  const t = cut?.target;
  if (!t || !t.points.length) return mediaId;
  const text = Math.round(t.at * MATTE_FPS) + ':' + t.points.map((p) => `${Math.round(p.x * 1e4)},${Math.round(p.y * 1e4)},${p.keep ? 1 : 0}`).join(';');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${mediaId}~o${h.toString(36)}`;
}

/**
 * The matte frames an object needs, in the order they're worked out: the clicked frame first, then on to the end of
 * the part the clip uses, then back to its start, every OBJECT_STEP frames, so each frame starts from its neighbour.
 */
export function objectFrameOrder(anchor: number, from: number, to: number): { forward: number[]; back: number[] } {
  const a = Math.min(Math.max(anchor, from), to);
  const forward: number[] = [];
  for (let i = a; i <= to; i += OBJECT_STEP) forward.push(i);
  if (forward[forward.length - 1]! < to) forward.push(to);
  const back: number[] = [];
  for (let i = a - OBJECT_STEP; i >= from; i -= OBJECT_STEP) back.push(i);
  if (a > from && (back.length ? back[back.length - 1]! : a) > from) back.push(from);
  return { forward, back };
}

/** Where a matte keeps something: its box and centre (shares of the matte), and how much of it, or null if empty. */
export interface MatteSpot {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  area: number;
}

export function matteSpot(data: Uint8Array, w: number, h: number): MatteSpot | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1, sx = 0, sy = 0, n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[y * w + x]! < 128) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      sx += x;
      sy += y;
      n++;
    }
  }
  if (!n) return null;
  return { x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h, cx: (sx / n + 0.5) / w, cy: (sy / n + 0.5) / h, area: n / (w * h) };
}

/**
 * What to tell the model on the next frame of a video, from the last frame's matte: the object's box, grown a little
 * so it can move, and its centre as a click to keep. The centre is moved inside the box's middle when it falls on a
 * gap (a ring-shaped object), so it lands on the object.
 */
export function followPrompt(spot: MatteSpot, data: Uint8Array, w: number, h: number): { box: [number, number, number, number]; point: [number, number] } {
  const gw = (spot.x1 - spot.x0) * 0.12 + 0.02;
  const gh = (spot.y1 - spot.y0) * 0.12 + 0.02;
  const box: [number, number, number, number] = [clamp(spot.x0 - gw, 0, 1), clamp(spot.y0 - gh, 0, 1), clamp(spot.x1 + gw, 0, 1), clamp(spot.y1 + gh, 0, 1)];
  const at = (x: number, y: number) => data[Math.min(h - 1, Math.floor(y * h)) * w + Math.min(w - 1, Math.floor(x * w))]! >= 128;
  let point: [number, number] = [spot.cx, spot.cy];
  if (!at(spot.cx, spot.cy)) {
    // The kept pixel nearest the centre.
    let best = Infinity;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[y * w + x]! < 128) continue;
        const u = (x + 0.5) / w, v = (y + 0.5) / h;
        const d = (u - spot.cx) ** 2 + (v - spot.cy) ** 2;
        if (d < best) {
          best = d;
          point = [u, v];
        }
      }
    }
  }
  return { box, point };
}

