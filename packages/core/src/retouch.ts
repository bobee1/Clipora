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
  // Added for body retouch (step 113); these follow the body points the pose finder found.
  'waist',
  'shoulders',
  'head',
  'arms',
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
  /** Whether it can only work once the body (shoulders, hips, arms) is known. */
  pose?: boolean;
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
  { key: 'waist', label: 'Slim waist', group: 'body', face: false, pose: true },
  { key: 'shoulders', label: 'Wider shoulders', group: 'body', face: false, pose: true },
  { key: 'arms', label: 'Slim arms', group: 'body', face: false, pose: true },
  { key: 'head', label: 'Smaller head', group: 'body', face: false, pose: true },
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
  { id: 'figure', name: 'Figure', values: { body: 20, waist: 40, shoulders: 20, arms: 25, legs: 30 } },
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
  if (!c.retouch && !c.retouchPeople) return false;
  delete c.retouch;
  delete c.retouchPeople;
  return true;
}

/** Whether a retouch changes anything. */
export function retouchActive(r: ClipRetouch | undefined): r is ClipRetouch {
  return !!r && RETOUCH_KEYS.some((k) => (r[k] ?? 0) > 0);
}

/** Whether any amount set needs the body points. Slim body and longer legs use them too, when they're known. */
export function needsBody(r: ClipRetouch | undefined): boolean {
  return !!r && RETOUCH_ITEMS.some((i) => i.group === 'body' && (r[i.key] ?? 0) > 0);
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

/**
 * The body points kept per person, each as x, y (shares of the source picture) and how sure the finder is that the
 * point is seen (0 to 1), in this order. The numbers are the pose landmarks they come from.
 */
export const BODY_POINTS = {
  nose: 0,
  earLeft: 7,
  earRight: 8,
  shoulderLeft: 11,
  shoulderRight: 12,
  elbowLeft: 13,
  elbowRight: 14,
  wristLeft: 15,
  wristRight: 16,
  hipLeft: 23,
  hipRight: 24,
  kneeLeft: 25,
  kneeRight: 26,
  ankleLeft: 27,
  ankleRight: 28,
} as const;
export type BodyPoint = keyof typeof BODY_POINTS;
export const BODY_POINT_NAMES = Object.keys(BODY_POINTS) as BodyPoint[];
/** Numbers per body: three per point. */
export const BODY_SIZE = BODY_POINT_NAMES.length * 3;
/** How sure the finder must be before a point is used. */
export const BODY_SEEN = 0.5;

/** One point of a body, and whether it is seen well enough to use. */
export function bodyPoint(b: Float32Array, p: BodyPoint): { x: number; y: number; seen: boolean } {
  const i = BODY_POINT_NAMES.indexOf(p) * 3;
  return { x: b[i]!, y: b[i + 1]!, seen: b[i + 2]! >= BODY_SEEN };
}

/** Bodies between two found frames, blended; a point seen in only one of them keeps that frame's place. */
export function blendBodies(a: Float32Array | null, b: Float32Array | null, f: number): Float32Array | null {
  if (!a || f >= 1) return b ?? a;
  if (!b || f <= 0) return a;
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i += 3) {
    const sa = a[i + 2]! >= BODY_SEEN;
    const sb = b[i + 2]! >= BODY_SEEN;
    const w = sa && sb ? f : sa ? 0 : sb ? 1 : f;
    out[i] = a[i]! + (b[i]! - a[i]!) * w;
    out[i + 1] = a[i + 1]! + (b[i + 1]! - a[i + 1]!) * w;
    out[i + 2] = a[i + 2]! + (b[i + 2]! - a[i + 2]!) * f;
  }
  return out;
}

/**
 * Where the body is, as shares of the picture, from its points: its middle and half width across and the hip line
 * down. Null without both shoulders, or without both hips.
 */
export function bodyGuideOf(b: Float32Array): { x: number; halfW: number; hipY: number } | null {
  const sl = bodyPoint(b, 'shoulderLeft');
  const sr = bodyPoint(b, 'shoulderRight');
  const hl = bodyPoint(b, 'hipLeft');
  const hr = bodyPoint(b, 'hipRight');
  if (!sl.seen || !sr.seen || !hl.seen || !hr.seen) return null;
  const sw = Math.abs(sr.x - sl.x);
  const hw = Math.abs(hr.x - hl.x);
  return { x: (sl.x + sr.x + hl.x + hr.x) / 4, halfW: Math.max(0.05, Math.max(sw, hw * 1.4) * 0.75), hipY: (hl.y + hr.y) / 2 };
}

// ---------------------------------------------------------------------------------------------------------------
// Several people (step 120). Each face found is a person; people are followed from frame to frame and numbered
// from the left, so the same person keeps their number through a video. A person can have their own amounts, or be
// left alone; everyone else gets the clip's amounts.

/** Most people retouched each on their own: one per face found. */
export const MAX_PEOPLE = MAX_FACES;

/** Each person's own amounts, by person number; an empty set leaves the person as they are. */
export type ClipRetouchPeople = Record<string, ClipRetouch>;

/** Where a face is: its nose tip. */
export function faceCentre(face: Float32Array): [number, number] {
  return centre(face);
}

/** How far apart (shares of the picture) a face can move between found frames and still be the same person. */
const SAME_PERSON = 0.12;

/**
 * Numbers the people in found face frames: frame index to the person number of each face, in the faces' order.
 * The first frame's people are numbered from left to right; after that each face takes the number of the nearest
 * person seen in the frames just before (within REACH frames), and a face matching nobody is a new person.
 */
export function trackPeople(frames: [number, Float32Array[]][], reach = FACE_FPS * 2): Map<number, number[]> {
  const out = new Map<number, number[]>();
  const sorted = [...frames].sort((a, b) => a[0] - b[0]);
  const last = new Map<number, { x: number; y: number; at: number }>();
  let next = 1;
  for (const [i, faces] of sorted) {
    const cs = faces.map(centre);
    const ids = new Array<number>(faces.length).fill(0);
    // Pairs from the nearest up, so two people crossing paths each keep their own number.
    const pairs: { f: number; id: number; d: number }[] = [];
    for (const [id, p] of last) {
      if (i - p.at > reach) continue;
      cs.forEach(([x, y], f) => {
        const d = Math.hypot(x - p.x, y - p.y);
        if (d < SAME_PERSON) pairs.push({ f, id, d });
      });
    }
    pairs.sort((a, b) => a.d - b.d);
    const usedId = new Set<number>();
    for (const pr of pairs) {
      if (ids[pr.f] || usedId.has(pr.id)) continue;
      ids[pr.f] = pr.id;
      usedId.add(pr.id);
    }
    // New people, numbered from the left.
    const fresh = cs.map((c, f) => ({ c, f })).filter((x) => !ids[x.f]).sort((a, b) => a.c[0] - b.c[0]);
    for (const { f } of fresh) ids[f] = next++;
    ids.forEach((id, f) => last.set(id, { x: cs[f]![0], y: cs[f]![1], at: i }));
    out.set(i, ids);
  }
  return out;
}

/** The amounts one person gets: their own, or the clip's. `id` null is a body or face nobody was matched to. */
export function retouchFor(c: Clip, id: number | null): ClipRetouch {
  if (id !== null) {
    const own = c.retouchPeople?.[String(id)];
    if (own) return own;
  }
  return c.retouch ?? {};
}

/** Whether a person has amounts of their own. */
export function hasOwnRetouch(c: Clip, id: number): boolean {
  return !!c.retouchPeople?.[String(id)];
}

/** Every set of amounts the clip uses: the clip's and each person's own. */
export function retouchSets(c: Clip): ClipRetouch[] {
  return [c.retouch ?? {}, ...Object.values(c.retouchPeople ?? {})];
}

/** Whether the clip's retouch changes anything for anyone. */
export function clipRetouchActive(c: Clip): boolean {
  return retouchSets(c).some((r) => retouchActive(r));
}

/** Whether the clip needs the faces found: a face tool is set, or someone has amounts of their own. */
export function clipNeedsFaces(c: Clip): boolean {
  return retouchSets(c).some((r) => needsFaces(r)) || (!!c.retouchPeople && Object.keys(c.retouchPeople).length > 0 && clipRetouchActive(c));
}

/** Whether the clip needs the bodies found. */
export function clipNeedsBody(c: Clip): boolean {
  return retouchSets(c).some((r) => needsBody(r));
}

/**
 * Sets one amount for one person. Their own amounts start as a copy of the clip's, so changing one slider changes
 * only that one for them. Returns false when nothing changed.
 */
export function setPersonRetouch(c: Clip, id: number, key: RetouchKey, v: number): boolean {
  if (!canRetouch(c) || !Number.isFinite(v) || !RETOUCH_KEYS.includes(key) || id < 1) return false;
  const k = String(id);
  const base: ClipRetouch = { ...(c.retouchPeople?.[k] ?? c.retouch ?? {}) };
  const next = Math.round(clamp(v, 0, 100));
  const had = !!c.retouchPeople?.[k];
  if ((base[key] ?? 0) === next && had) return false;
  if (next) base[key] = next;
  else delete base[key];
  c.retouchPeople = { ...(c.retouchPeople ?? {}), [k]: base };
  return true;
}

/** Puts a look on one person, or with `id` null "None" for them: they're left as they are. */
export function applyPersonPreset(c: Clip, id: number, preset: string | null): boolean {
  if (!canRetouch(c) || id < 1) return false;
  const p = preset ? RETOUCH_PRESETS.find((x) => x.id === preset) : null;
  if (preset && !p) return false;
  c.retouchPeople = { ...(c.retouchPeople ?? {}), [String(id)]: p ? { ...p.values } : {} };
  return true;
}

/** A person goes back to the clip's amounts. */
export function clearPersonRetouch(c: Clip, id: number): boolean {
  const k = String(id);
  if (!c.retouchPeople?.[k]) return false;
  const rest = { ...c.retouchPeople };
  delete rest[k];
  if (Object.keys(rest).length) c.retouchPeople = rest;
  else delete c.retouchPeople;
  return true;
}

/** Which body belongs to a face: the one whose head (nose, or the middle of the shoulders) is nearest the face. */
export function bodyForFace(face: Float32Array, bodies: Float32Array[]): number {
  const [fx, fy] = centre(face);
  const cl = facePoint(face, 'cheekLeft');
  const cr = facePoint(face, 'cheekRight');
  const fw = Math.max(0.02, Math.hypot(cr[0] - cl[0], cr[1] - cl[1]));
  let best = -1;
  let bd = Infinity;
  bodies.forEach((b, i) => {
    const n = bodyPoint(b, 'nose');
    const sl = bodyPoint(b, 'shoulderLeft');
    const sr = bodyPoint(b, 'shoulderRight');
    let d = Infinity;
    if (n.seen) d = Math.hypot(n.x - fx, n.y - fy);
    else if (sl.seen && sr.seen) d = Math.hypot((sl.x + sr.x) / 2 - fx, ((sl.y + sr.y) / 2 - fy) * 0.5);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return bd < fw * 1.5 ? best : -1;
}

/** Where a body is, for matching it between frames: its nose, or the middle of its shoulders. */
function bodyCentre(b: Float32Array): [number, number] | null {
  const n = bodyPoint(b, 'nose');
  if (n.seen) return [n.x, n.y];
  const sl = bodyPoint(b, 'shoulderLeft');
  const sr = bodyPoint(b, 'shoulderRight');
  if (sl.seen && sr.seen) return [(sl.x + sr.x) / 2, (sl.y + sr.y) / 2];
  return null;
}

/** Several bodies between two found frames: matched by where they are and blended (see blendBodies). */
export function blendBodyLists(a: Float32Array[], b: Float32Array[], f: number): Float32Array[] {
  if (f <= 0 || !b.length) return a;
  if (f >= 1 || !a.length) return b;
  const near = f < 0.5 ? a : b;
  const far = f < 0.5 ? b : a;
  const used = new Set<number>();
  return near.map((n) => {
    const c = bodyCentre(n);
    let best = -1;
    let bd = Infinity;
    if (c)
      far.forEach((m, j) => {
        const d2 = bodyCentre(m);
        if (used.has(j) || !d2) return;
        const d = Math.hypot(d2[0] - c[0], d2[1] - c[1]);
        if (d < bd) {
          bd = d;
          best = j;
        }
      });
    if (best < 0 || bd > 0.15) return n;
    used.add(best);
    const m = far[best]!;
    return f < 0.5 ? blendBodies(n, m, f)! : blendBodies(m, n, f)!;
  });
}

/**
 * The part of a picture to look for a person's body in, from their face: a box round where the body would be (about
 * eight heads tall below the forehead, six faces wide), in shares of the picture.
 */
export function bodyBoxForFace(face: Float32Array): { x: number; y: number; w: number; h: number } {
  const [nx] = centre(face);
  const cl = facePoint(face, 'cheekLeft');
  const cr = facePoint(face, 'cheekRight');
  const top = facePoint(face, 'forehead');
  const chin = facePoint(face, 'chin');
  const fw = Math.max(0.02, Math.hypot(cr[0] - cl[0], cr[1] - cl[1]));
  const fh = Math.max(0.02, Math.abs(chin[1] - top[1]));
  const x0 = Math.max(0, nx - fw * 3.2);
  const x1 = Math.min(1, nx + fw * 3.2);
  const y0 = Math.max(0, top[1] - fh * 0.9);
  const y1 = Math.min(1, chin[1] + fh * 7.5);
  return { x: x0, y: y0, w: Math.max(0.01, x1 - x0), h: Math.max(0.01, y1 - y0) };
}
