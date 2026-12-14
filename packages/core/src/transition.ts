import type { AnimRef, Clip, Project } from './types';
import { clipEnd, isActiveAt } from './timeline';

/** The transitions on offer, in panel order. How each one draws lives with the renderer. */
export const TRANSITIONS: { id: string; name: string }[] = [
  { id: 'mix', name: 'Mix' },
  { id: 'black', name: 'Fade to black' },
  { id: 'white', name: 'Fade to white' },
  { id: 'flash', name: 'Flash' },
  { id: 'wipe-left', name: 'Wipe left' },
  { id: 'wipe-right', name: 'Wipe right' },
  { id: 'wipe-up', name: 'Wipe up' },
  { id: 'wipe-down', name: 'Wipe down' },
  { id: 'push-left', name: 'Push left' },
  { id: 'push-right', name: 'Push right' },
  { id: 'push-up', name: 'Push up' },
  { id: 'push-down', name: 'Push down' },
  { id: 'slide-over', name: 'Slide over' },
  { id: 'zoom-in', name: 'Zoom in' },
  { id: 'zoom-out', name: 'Zoom out' },
  { id: 'circle', name: 'Circle' },
  { id: 'doors', name: 'Doors' },
  { id: 'diagonal', name: 'Diagonal' },
  { id: 'blur', name: 'Blur' },
  { id: 'spin', name: 'Spin' },
  { id: 'pixelate', name: 'Pixelate' },
];

const IDS = new Set(TRANSITIONS.map((t) => t.id));
export const isTransitionId = (id: string): boolean => IDS.has(id);
export const transitionName = (id: string): string => TRANSITIONS.find((t) => t.id === id)?.name ?? id;

export const DEFAULT_TRANSITION_SECONDS = 0.5;
export const MAX_TRANSITION_SECONDS = 3;
const EPS = 1e-6;

/** A transition as it plays: from clip a into clip b over [start, end), centred on the cut. */
export interface TransitionSpan {
  a: Clip;
  b: Clip;
  id: string;
  cut: number;
  duration: number;
  start: number;
  end: number;
}

/** Main-track clips in time order. */
function mainClips(p: Project): Clip[] {
  const main = p.tracks.find((t) => t.kind === 'main');
  if (!main) return [];
  return p.clips.filter((c) => c.trackId === main.id).sort((x, y) => x.start - y.start);
}

/** The clip right after c on the main track, if it starts where c ends. */
export function nextOnMain(p: Project, c: Clip): Clip | undefined {
  const list = mainClips(p);
  const i = list.findIndex((x) => x.id === c.id);
  const n = i >= 0 ? list[i + 1] : undefined;
  return n && Math.abs(n.start - clipEnd(c)) < 1e-3 ? n : undefined;
}

/** Longest a transition can run between two clips: no more than the shorter clip, and the cap. */
export function maxTransitionSeconds(a: Clip, b: Clip): number {
  return Math.max(0.1, Math.min(MAX_TRANSITION_SECONDS, a.duration, b.duration));
}

/** Every transition that will play, with its length fitted to the clips on each side. */
export function transitionSpans(p: Project): TransitionSpan[] {
  const main = p.tracks.find((t) => t.kind === 'main');
  if (!main || main.hidden) return [];
  const list = mainClips(p);
  const out: TransitionSpan[] = [];
  for (let i = 0; i + 1 < list.length; i++) {
    const a = list[i]!;
    const b = list[i + 1]!;
    if (!a.transition || !isTransitionId(a.transition.id)) continue;
    const cut = clipEnd(a);
    if (Math.abs(b.start - cut) > 1e-3) continue;
    const d = Math.min(Math.max(0, a.transition.duration), maxTransitionSeconds(a, b));
    if (d <= EPS) continue;
    out.push({ a, b, id: a.transition.id, cut, duration: d, start: cut - d / 2, end: cut + d / 2 });
  }
  return out;
}

/** The transition playing at time t, if any. */
export function transitionAt(p: Project, t: number): TransitionSpan | undefined {
  return transitionSpans(p).find((s) => t >= s.start - EPS && t < s.end - EPS);
}

/** True while a clip is on screen at t: inside it, or on either side of a cut during its transition. */
export function visibleAt(p: Project, c: Clip, t: number): boolean {
  if (isActiveAt(c, t)) return true;
  const s = transitionAt(p, t);
  return !!s && (s.a.id === c.id || s.b.id === c.id);
}

/** Sets or clears the transition after a clip. */
export function setTransition(c: Clip, ref: AnimRef | null): void {
  if (ref) c.transition = { ...ref };
  else delete c.transition;
}

/** Puts the same transition on every cut of the main track. Returns how many cuts it covers. */
export function setTransitionOnAll(p: Project, ref: AnimRef | null): number {
  const list = mainClips(p);
  let n = 0;
  for (let i = 0; i + 1 < list.length; i++) {
    if (!nextOnMain(p, list[i]!)) continue;
    setTransition(list[i]!, ref);
    n++;
  }
  return n;
}

