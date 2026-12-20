import { prefs } from './prefs';
import {
  clipById,
  clipEnd,
  mainTrack,
  maxTransitionSeconds,
  nextOnMain,
  setTransition,
  setTransitionOnAll,
  transitionName,
  transitionSpans,
  MIN_SOUND_OVERLAP,
  soundOverlap,
  sourceTime,
  voicePitch,
  type SoundRoom,
  type Clip,
  type Id,
  type Project,
} from '@clipora/core';
import { edit, editor, getPlayhead, toast } from './editor';
import { player } from '../engine/player';
import { getMedia } from '../media/library';
import { needsStretch } from '../engine/stretch';

/** A place between two touching clips on the main track, named by the clip on its left. */
export interface Cut {
  a: Clip;
  b: Clip;
  t: number;
}

/** Every cut on the main track, in time order. */
export function cutsOf(p: Project): Cut[] {
  const main = mainTrack(p);
  const list = p.clips.filter((c) => c.trackId === main.id).sort((x, y) => x.start - y.start);
  const out: Cut[] = [];
  for (const a of list) {
    const b = nextOnMain(p, a);
    if (b) out.push({ a, b, t: clipEnd(a) });
  }
  return out;
}

/** The cut closest to time t, if there is one. */
export function nearestCut(p: Project, t: number): Cut | undefined {
  let best: Cut | undefined;
  for (const c of cutsOf(p)) if (!best || Math.abs(c.t - t) < Math.abs(best.t - t)) best = c;
  return best;
}

/** Selects a cut so its transition shows in the inspector. */
export function selectTransition(aId: Id): void {
  editor.set({ selection: [], transitionSel: aId, inspectorTab: '' });
}

/** Which cut a new transition goes on: the selected cut, the end of the selected clip, or the cut nearest the playhead. */
function targetCut(p: Project): Cut | undefined {
  const cuts = cutsOf(p);
  const { transitionSel, selection } = editor.get();
  if (transitionSel) {
    const c = cuts.find((x) => x.a.id === transitionSel);
    if (c) return c;
  }
  if (selection.length === 1) {
    const id = selection[0]!;
    const after = cuts.find((x) => x.a.id === id);
    if (after) return after;
    const before = cuts.find((x) => x.b.id === id);
    if (before) return before;
  }
  return nearestCut(p, getPlayhead());
}

/** Plays the stretch around a transition so the choice can be seen at once. */
export function previewTransition(aId: Id): void {
  const s = transitionSpans(editor.get().project).find((x) => x.a.id === aId);
  if (s) player.playRange(Math.max(0, s.start - 0.3), s.end + 0.3);
}

/** Puts a transition on a cut (the one given, or the best guess) and plays it. */
export function applyTransition(id: string, aId?: Id): boolean {
  const p = editor.get().project;
  const cut = aId ? cutsOf(p).find((x) => x.a.id === aId) : targetCut(p);
  if (!cut) {
    toast('Put two clips next to each other on the main track to add a transition between them');
    return false;
  }
  edit((d) => {
    const a = clipById(d, cut.a.id);
    if (!a) return false;
    const dur = a.transition?.duration ?? prefs().transition;
    setTransition(a, { id, duration: Math.min(dur, maxTransitionSeconds(cut.a, cut.b)) });
  });
  selectTransition(cut.a.id);
  previewTransition(cut.a.id);
  return true;
}

export function removeTransition(aId: Id): void {
  edit((d) => {
    const a = clipById(d, aId);
    if (!a?.transition) return false;
    setTransition(a, null);
  });
}

/** Copies one cut's transition, with its length, onto every cut of the main track. */
export function applyTransitionToAll(aId: Id): void {
  const a = clipById(editor.get().project, aId);
  if (!a?.transition) return;
  const ref = { ...a.transition };
  let n = 0;
  edit((d) => {
    n = setTransitionOnAll(d, ref);
    return n > 0;
  });
  toast(`${transitionName(ref.id)} is now on all ${n} cut${n === 1 ? '' : 's'}`);
}

/** The sound a clip's file has beyond its ends, as the sound engine counts it (see scheduleAudio). */
function roomOfClip(x: Clip): SoundRoom {
  const none = { before: 0, after: 0 };
  const a = x.mediaId ? getMedia(x.mediaId)?.asset : undefined;
  if (!a || !(a.kind === 'audio' || a.hasAudio) || x.muted || x.speedCurve || needsStretch(x) || voicePitch(x) !== 1) return none;
  const sp = x.speed || 1;
  return { before: Math.max(0, x.inPoint / sp), after: Math.max(0, (a.duration - sourceTime(x, clipEnd(x))) / sp) };
}

/**
 * How the sound plays across the transition after clip aId: a cross-fade over the overlap the files allow, a dip
 * (out, then in) when they have no sound past the cut, or nothing when neither clip has sound.
 */
export function transitionSound(aId: Id): { kind: 'cross'; seconds: number } | { kind: 'dip' } | null {
  const p = editor.get().project;
  const s = transitionSpans(p).find((x) => x.a.id === aId);
  if (!s) return null;
  const heard = (c: Clip) => !c.muted && !!c.mediaId && (getMedia(c.mediaId)?.asset.kind === 'audio' || !!getMedia(c.mediaId)?.asset.hasAudio);
  if (!heard(s.a) && !heard(s.b)) return null;
  const o = soundOverlap(s, roomOfClip);
  return o.to - o.from >= MIN_SOUND_OVERLAP ? { kind: 'cross', seconds: o.to - o.from } : { kind: 'dip' };
}
