/** Multi-camera editing: make a multi-camera clip from camera recordings, cut between its cameras, pick its sound. */
import {
  breakMulticam,
  clipById,
  makeMulticam,
  multicamBlocker,
  multicamClipAt,
  multicamClips,
  multicamOf,
  setMulticamSound,
  soundOnsets,
  switchAngle,
  syncRecordings,
  type Clip,
  type Id,
  type Project,
} from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, getPlayhead, select, toast } from './editor';
import { getMedia } from '../media/library';

interface MulticamJob {
  phase: 'idle' | 'working';
}
export const multicamJob = createStore<MulticamJob>({ phase: 'idle' });
export const useMulticamJob = <T,>(sel: (s: MulticamJob) => T) => useStore(multicamJob, sel);

/** The picked clips as cameras: in timeline order, the main track first where two start together. */
function cameraOrder(p: Project, ids: Id[]): Id[] {
  const ti = (c: Clip) => {
    const t = p.tracks.findIndex((x) => x.id === c.trackId);
    return p.tracks[t]?.kind === 'main' ? -1 : t;
  };
  return ids
    .map((id) => clipById(p, id)!)
    .filter(Boolean)
    .sort((a, b) => a.start - b.start || ti(a) - ti(b))
    .map((c) => c.id);
}

async function soundReady(mediaId: string): Promise<AudioBuffer | null> {
  for (let i = 0; i < 300; i++) {
    const m = getMedia(mediaId);
    if (!m) return null;
    if (m.audioState !== 'loading') return m.audio ?? null;
    await new Promise((r) => setTimeout(r, 100));
  }
  return getMedia(mediaId)?.audio ?? null;
}

/** One channel of a sound: the channels mixed together. */
function mono(b: AudioBuffer): Float32Array {
  if (b.numberOfChannels === 1) return b.getChannelData(0);
  const out = new Float32Array(b.length);
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < d.length; i++) out[i]! += d[i]! / b.numberOfChannels;
  }
  return out;
}

/** Why the selection can't become a multi-camera clip, or null. */
export function multicamSelectionBlocker(): string | null {
  const s = editor.get();
  return multicamBlocker(s.project, s.selection);
}

/**
 * Makes a multi-camera clip from the selected video clips, one from each camera: their whole recordings, lined up by
 * their sound (or all from their starts with `bySound` false). Camera 1 is the clip that comes first on the timeline.
 */
export async function createMulticam(bySound = true): Promise<boolean> {
  const s0 = editor.get();
  const why = multicamBlocker(s0.project, s0.selection);
  if (why) {
    toast(why);
    return false;
  }
  if (multicamJob.get().phase === 'working') return false;
  multicamJob.set({ phase: 'working' });
  try {
    const ids = cameraOrder(s0.project, s0.selection);
    const clips = ids.map((id) => clipById(s0.project, id)!);
    const sounds = await Promise.all(clips.map((c) => (bySound ? soundReady(c.mediaId!) : Promise.resolve(null))));
    const onsets = sounds.map((b) => (b ? soundOnsets(mono(b), b.sampleRate) : null));
    const sync = syncRecordings(onsets, bySound);
    const cameras = clips.map((c) => ({ mediaId: c.mediaId!, duration: getMedia(c.mediaId)?.asset.duration || c.inPoint + c.duration }));
    let made: Clip[] = [];
    const ok = edit((d) => {
      const r = makeMulticam(d, ids, cameras, sync.offsets);
      if (!r) return false;
      made = r;
    });
    if (!ok || !made.length) {
      toast('The clips could not be made into a multi-camera clip.');
      return false;
    }
    select([made[0]!.id]);
    editor.set({ inspectorTab: 'cameras' });
    const name = made[0]!.multicam!.name;
    const byStart = sync.how.map((h, i) => (h === 'start' ? `Camera ${i + 1}` : '')).filter(Boolean);
    let note = `Made ${name} from ${ids.length} cameras`;
    if (!bySound) note += ', lined up by their starts.';
    else if (!byStart.length) note += ', lined up by their sound.';
    else note += `. ${byStart.join(', ')} ${byStart.length > 1 ? "didn't match" : "didn't match"} Camera 1's sound, so ${byStart.length > 1 ? 'they start' : 'it starts'} with it.`;
    toast(note, 5000);
    return true;
  } finally {
    multicamJob.set({ phase: 'idle' });
  }
}

/** The multi-camera clip being worked on: the selected clip's, or else the one under the playhead. */
export function activeGroup(p: Project = editor.get().project, selection: Id[] = editor.get().selection): Id | null {
  for (const id of selection) {
    const m = multicamOf(clipById(p, id));
    if (m) return m.group;
  }
  const t = getPlayhead();
  const under = p.clips.find((c) => multicamOf(c) && t >= c.start && t < c.start + c.duration);
  return under?.multicam?.group ?? null;
}

/** The clip of the group the playhead is over, or, past either end, the nearest one. */
export function groupClipAt(p: Project, group: Id, t: number): Clip | undefined {
  const at = multicamClipAt(p, group, t);
  if (at) return at;
  const all = multicamClips(p, group);
  if (!all.length) return undefined;
  return t < all[0]!.start ? all[0] : all[all.length - 1];
}

/**
 * Shows camera k of the multi-camera clip from the playhead on: cuts there (while playing too), and the part from
 * the cut to the next cut shows the camera. With `whole` the part under the playhead changes from its start.
 */
export function cutToCamera(k: number, whole = false, group = activeGroup()): boolean {
  if (!group) return false;
  const p = editor.get().project;
  // On the frame grid, so a cut made while playing lands on a frame as the export makes them.
  const t = Math.round(getPlayhead() * p.fps) / p.fps;
  const c = multicamClipAt(p, group, t);
  const name = multicamClips(p, group)[0]?.multicam?.angles[k]?.name ?? `Camera ${k + 1}`;
  if (!c) {
    toast(`Move the playhead over ${multicamClips(p, group)[0]?.multicam?.name ?? 'the multi-camera clip'} to cut to ${name}.`);
    return false;
  }
  if (multicamOf(c)!.angle === k) return true;
  let why: string | undefined;
  const sel = editor.get().selection;
  const ok = edit((d) => {
    const r = switchAngle(d, c.id, k, whole ? undefined : t);
    if (!r.clip) {
      why = r.why;
      return false;
    }
  }, sel);
  if (why) toast(why);
  return ok;
}

/** Where the multi-camera clip's sound comes from: camera k for all of it, or -1 for whichever camera shows. */
export function setCameraSound(k: number, group = activeGroup()): boolean {
  if (!group) return false;
  return edit((d) => setMulticamSound(d, group, k) > 0);
}

/** Turns the multi-camera clip into ordinary clips, each keeping its camera. */
export function breakApartMulticam(group = activeGroup()): boolean {
  if (!group) return false;
  const p = editor.get().project;
  const name = multicamClips(p, group)[0]?.multicam?.name ?? 'The multi-camera clip';
  const m = multicamClips(p, group)[0]?.multicam;
  const ok = edit((d) => breakMulticam(d, group) > 0);
  if (ok) toast(m && m.sound >= 0 ? `${name} is now ordinary clips. ${m.angles[m.sound]?.name ?? 'The sound camera'}'s sound stays under the other cameras' parts, on an audio track.` : `${name} is now ordinary clips.`, 4500);
  return ok;
}

/** Number keys 1 to 9: cut to that camera at the playhead. */
export function cutToCameraKey(e: KeyboardEvent): boolean {
  const d = /^Digit([1-9])$/.exec(e.code)?.[1] ?? /^Numpad([1-9])$/.exec(e.code)?.[1] ?? (/^[1-9]$/.test(e.key) ? e.key : null);
  if (!d) return false;
  const g = activeGroup();
  if (!g) return false;
  cutToCamera(Number(d) - 1, false, g);
  return true;
}
