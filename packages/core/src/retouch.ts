/**
 * Retouch: face and body touch-ups on a video or photo clip. Skin tools (smooth, even tone, shine, dark circles)
 * work on any picture; the others need to know where the faces are, which is worked out per source frame on the
 * device and kept with the media. Every amount runs from 0 (off) to 100.
 */
import type { Clip } from './types';

export const RETOUCH_KEYS = [
  'smooth',
  'even',
  'shine',
  'circles',
  'teeth',
  'eyes',
  'slim',
  'jaw',
  'bigEyes',
  'nose',
  'body',
  'legs',
] as const;
export type RetouchKey = (typeof RETOUCH_KEYS)[number];
export type ClipRetouch = Partial<Record<RetouchKey, number>>;

export type RetouchGroup = 'skin' | 'shape' | 'body';
export interface RetouchItem {
  key: RetouchKey;
  label: string;
  group: RetouchGroup;
  /** Whether it can only work once the faces in the picture are known. */
  face: boolean;
}

export const RETOUCH_ITEMS: readonly RetouchItem[] = [
  { key: 'smooth', label: 'Smooth skin', group: 'skin', face: false },
  { key: 'even', label: 'Even skin tone', group: 'skin', face: false },
  { key: 'shine', label: 'Remove shine', group: 'skin', face: false },
  { key: 'circles', label: 'Dark circles', group: 'skin', face: true },
  { key: 'teeth', label: 'Whiten teeth', group: 'skin', face: true },
  { key: 'eyes', label: 'Brighten eyes', group: 'skin', face: true },
  { key: 'slim', label: 'Slim face', group: 'shape', face: true },
  { key: 'jaw', label: 'V-shape jaw', group: 'shape', face: true },
  { key: 'bigEyes', label: 'Bigger eyes', group: 'shape', face: true },
  { key: 'nose', label: 'Smaller nose', group: 'shape', face: true },
  { key: 'body', label: 'Slim body', group: 'body', face: false },
  { key: 'legs', label: 'Longer legs', group: 'body', face: false },
];

export interface RetouchPreset {
  id: string;
  name: string;
  values: ClipRetouch;
}

export const RETOUCH_PRESETS: readonly RetouchPreset[] = [
  { id: 'natural', name: 'Natural', values: { smooth: 35, even: 20, shine: 25, eyes: 15 } },
  { id: 'glow', name: 'Glow', values: { smooth: 60, even: 40, shine: 30, circles: 45, teeth: 40, eyes: 35 } },
  { id: 'sculpt', name: 'Sculpt', values: { smooth: 30, slim: 40, jaw: 35, bigEyes: 25, nose: 30 } },
  { id: 'doll', name: 'Doll', values: { smooth: 70, even: 50, bigEyes: 55, nose: 35, slim: 30, eyes: 40 } },
];

/** Frames per second the faces are found at, for video; frames between are blended. */
export const FACE_FPS = 10;
/** Most faces kept per frame. */
export const MAX_FACES = 3;

/**
 * The points kept per face, each as x and y shares of the source picture (0 to 1 across and down), in this order.
 * The numbers are the face mesh landmarks they come from.
 */
export const FACE_POINTS = {
  eyeAInner: 362,
  eyeAOuter: 263,
  eyeATop: 386,
  eyeABottom: 374,
  eyeBInner: 133,
  eyeBOuter: 33,
  eyeBTop: 159,
  eyeBBottom: 145,
  mouthLeft: 78,
  mouthRight: 308,
  mouthTop: 13,
  mouthBottom: 14,
  noseTip: 1,
  noseLeft: 129,
  noseRight: 358,
  cheekLeft: 234,
  cheekRight: 454,
  jawLeft: 172,
  jawRight: 397,
  chin: 152,
  forehead: 10,
  // Added for makeup (step 77). New points go at the end, so faces found before keep their places for the others.
  lipOuterLeft: 61,
  lipOuterRight: 291,
  lipOuterTop: 0,
  lipOuterBottom: 17,
  browAInner: 336,
  browAMid: 334,
  browAOuter: 300,
  browBInner: 107,
  browBMid: 105,
  browBOuter: 70,
} as const;
export type FacePoint = keyof typeof FACE_POINTS;
export const FACE_POINT_NAMES = Object.keys(FACE_POINTS) as FacePoint[];
/** Numbers per face: two per point. */
export const FACE_SIZE = FACE_POINT_NAMES.length * 2;

export function canRetouch(c: Clip): boolean {
  return c.kind === 'video' || c.kind === 'image';
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Sets one amount; 0 removes it, and no amounts left removes the retouch. Returns false when nothing changed. */
export function setRetouch(c: Clip, key: RetouchKey, v: number): boolean {
  if (!canRetouch(c) || !Number.isFinite(v) || !RETOUCH_KEYS.includes(key)) return false;
  const next = Math.round(clamp(v, 0, 100));
  const cur = c.retouch?.[key] ?? 0;
  if (next === cur) return false;
  const r: ClipRetouch = { ...(c.retouch ?? {}) };
  if (next) r[key] = next;
  else delete r[key];
  if (Object.keys(r).length) c.retouch = r;
  else delete c.retouch;
  return true;
}

/** Puts a preset's amounts on the clip, replacing what was there. */
export function applyRetouchPreset(c: Clip, id: string): boolean {
  const p = RETOUCH_PRESETS.find((x) => x.id === id);
  if (!p || !canRetouch(c)) return false;
  c.retouch = { ...p.values };
  return true;
}

export function clearRetouch(c: Clip): boolean {
  if (!c.retouch) return false;
  delete c.retouch;
  return true;
}

/** Whether a retouch changes anything. */
export function retouchActive(r: ClipRetouch | undefined): r is ClipRetouch {
  return !!r && RETOUCH_KEYS.some((k) => (r[k] ?? 0) > 0);
}

/** Whether any amount set needs the faces. */
export function needsFaces(r: ClipRetouch | undefined): boolean {
  return !!r && RETOUCH_ITEMS.some((i) => i.face && (r[i.key] ?? 0) > 0);
}

/** Which preset the clip matches exactly, if any. */
export function retouchPresetOf(r: ClipRetouch | undefined): string | null {
  if (!retouchActive(r)) return null;
  for (const p of RETOUCH_PRESETS) {
    if (RETOUCH_KEYS.every((k) => (p.values[k] ?? 0) === (r[k] ?? 0))) return p.id;
  }
  return null;
}

/** The face frame for a source time. Photos have one frame. */
export function faceIndex(sourceTime: number, isVideo: boolean): number {
  return isVideo ? Math.max(0, Math.round(sourceTime * FACE_FPS)) : 0;
}

/** Face frames a clip needs, from its in point to the end of the source it uses. */
export function faceRange(c: Clip, sourceEnd: number): [number, number] {
  if (c.kind !== 'video') return [0, 0];
  return [faceIndex(c.inPoint, true), faceIndex(sourceEnd, true)];
}

/**
 * Faces between two found frames: matched by nearest centre and blended, so the touch-ups glide between samples.
 * Faces with no partner take the nearer frame's.
 */
export function blendFaces(a: Float32Array[], b: Float32Array[], f: number): Float32Array[] {
  if (f <= 0 || !b.length) return a;
  if (f >= 1 || !a.length) return b;
  const near = f < 0.5 ? a : b;
  const far = f < 0.5 ? b : a;
  const w = f < 0.5 ? f : 1 - f;
  const used = new Set<number>();
  return near.map((n) => {
    const [nx, ny] = centre(n);
    let best = -1;
    let bd = Infinity;
    far.forEach((m, j) => {
      if (used.has(j)) return;
      const [mx, my] = centre(m);
      const d = (mx - nx) ** 2 + (my - ny) ** 2;
      if (d < bd) {
        bd = d;
        best = j;
      }
    });
    // Too far apart to be the same face: don't slide one into the other.
    if (best < 0 || bd > 0.15 ** 2) return n;
    used.add(best);
    const m = far[best]!;
    const out = new Float32Array(n.length);
    for (let i = 0; i < n.length; i++) out[i] = n[i]! + (m[i]! - n[i]!) * w;
    return out;
  });
}

function centre(face: Float32Array): [number, number] {
  const i = FACE_POINT_NAMES.indexOf('noseTip') * 2;
  return [face[i]!, face[i + 1]!];
}

/** One point of a face. */
export function facePoint(face: Float32Array, p: FacePoint): [number, number] {
  const i = FACE_POINT_NAMES.indexOf(p) * 2;
  return [face[i]!, face[i + 1]!];
}
