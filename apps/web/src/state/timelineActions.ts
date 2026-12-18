import { prefs } from './prefs';
import {
  addClip,
  addMarker,
  clipById,
  clipEnd,
  clone,
  createClip,
  magnetOn,
  mainTrack,
  markerById,
  MARKER_COLORS,
  moveMarker,
  pasteClips,
  removeMarker,
  rippleDelete,
  setMainMagnet,
  linkOn,
  setLinkClips,
  sourceTime,
  splitClip,
  trackById,
  trimToTime,
  type Clip,
  type Id,
  type Marker,
  type Project,
} from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, getPlayhead, select, toast } from './editor';
import { app, addDerivedMedia } from './actions';
import { getMedia, mediaDuration } from '../media/library';
import { grabFrame, reverseVideo } from '../media/derive';
import { Cancelled } from '../export/encode';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

// ---------- copy, cut, paste ----------

interface Clipboard {
  projectId: string;
  clips: Clip[];
  fromMain: Id[];
}
let clipboard: Clipboard | null = null;
const clipboardStore = createStore<{ has: boolean }>({ has: false });
export const useHasClipboard = () => useStore(clipboardStore, (s) => s.has);
export const hasClipboard = (): boolean => clipboardStore.get().has;

function selectedClips(): Clip[] {
  const p = editor.get().project;
  return editor.get().selection.map((id) => clipById(p, id)).filter((c): c is Clip => !!c);
}

export function copySelection(): boolean {
  const p = editor.get().project;
  const clips = selectedClips();
  if (!clips.length) {
    toast('Select clips to copy');
    return false;
  }
  const main = mainTrack(p).id;
  clipboard = { projectId: p.id, clips: clips.map((c) => clone(c)), fromMain: clips.filter((c) => c.trackId === main).map((c) => c.id) };
  clipboardStore.set({ has: true });
  toast(`Copied ${plural(clips.length, 'clip')}`);
  return true;
}

export function cutSelection(): void {
  const ids = editor.get().selection;
  if (!ids.length) {
    toast('Select clips to cut');
    return;
  }
  if (!copySelection()) return;
  edit((p) => rippleOrDelete(p, ids), []);
}

/** Deleting on the main track closes the gap while the magnet is on; elsewhere a plain delete leaves it. */
function rippleOrDelete(p: Project, ids: Id[]): boolean {
  const main = mainTrack(p).id;
  const before = p.clips.length;
  const onMain = ids.filter((id) => clipById(p, id)?.trackId === main);
  const rest = ids.filter((id) => !onMain.includes(id));
  if (onMain.length && magnetOn(p)) rippleDelete(p, onMain);
  else if (onMain.length) p.clips = p.clips.filter((c) => !onMain.includes(c.id) || trackById(p, c.trackId)?.locked);
  if (rest.length) {
    const locked = new Set(p.tracks.filter((t) => t.locked).map((t) => t.id));
    p.clips = p.clips.filter((c) => !rest.includes(c.id) || locked.has(c.trackId));
  }
  p.tracks = p.tracks.filter((t) => t.kind === 'main' || p.clips.some((c) => c.trackId === t.id));
  return p.clips.length < before;
}

export function pasteClipboard(): void {
  if (!clipboard) {
    toast('Copy clips first (Ctrl C)');
    return;
  }
  if (clipboard.projectId !== editor.get().project.id) {
    toast('Copied clips can only be pasted in the project they came from');
    return;
  }
  const cb = clipboard;
  const usable = cb.clips.filter((c) => !c.mediaId || getMedia(c.mediaId));
  let made: Clip[] = [];
  edit((p) => {
    made = pasteClips(p, usable, getPlayhead(), cb.fromMain);
    return made.length > 0;
  });
  if (made.length) {
    select(made.map((c) => c.id));
    toast(`Pasted ${plural(made.length, 'clip')}`);
  }
}

// ---------- ripple delete, delete left and right ----------

export function rippleDeleteSelection(): void {
  const ids = editor.get().selection;
  if (!ids.length) return;
  let n = 0;
  edit((p) => (n = rippleDelete(p, ids)) > 0, []);
  if (n) toast(`Deleted ${plural(n, 'clip')} and closed the gap`);
}

/** The clips "Delete left" and "Delete right" act on: the selected ones under the playhead, or the main track's. */
function clipsAtPlayhead(p: Project, t: number): Clip[] {
  const sel = editor.get().selection;
  const under = p.clips.filter((c) => c.start < t && clipEnd(c) > t);
  if (sel.length) return under.filter((c) => sel.includes(c.id));
  const main = mainTrack(p).id;
  return under.filter((c) => c.trackId === main);
}

export function deleteToPlayhead(side: 'left' | 'right'): void {
  const t = getPlayhead();
  let n = 0;
  edit((p) => {
    for (const c of clipsAtPlayhead(p, t)) if (trimToTime(p, c.id, t, side, mediaDuration)) n++;
    return n > 0;
  });
  if (!n) toast(editor.get().selection.length ? 'Move the playhead over the selected clip' : 'Move the playhead over a clip on the main track');
}

// ---------- main track magnet ----------

export function toggleMainMagnet(): void {
  const on = !magnetOn(editor.get().project);
  edit((p) => setMainMagnet(p, on));
  toast(on ? 'Main track magnet on: clips close up with no gaps' : 'Main track magnet off: clips stay where you put them');
}

// ---------- linked clips ----------

export function toggleLinkClips(): void {
  const on = !linkOn(editor.get().project);
  edit((p) => setLinkClips(p, on));
  toast(on ? 'Linked clips on: text, overlays and sound move with the main clip they sit on' : 'Linked clips off: other tracks stay where they are');
}

// ---------- markers ----------

export function addMarkerAtPlayhead(): void {
  const t = getPlayhead();
  let id = '';
  edit((p) => {
    const before = p.markers?.length ?? 0;
    id = addMarker(p, t).id;
    return (p.markers?.length ?? 0) > before;
  });
  if (id) selectMarker(id);
}

export function selectMarker(id: Id | null): void {
  editor.set({ markerSel: id, ...(id ? { selection: [], transitionSel: null } : {}) });
}

export function updateMarker(id: Id, patch: Partial<Pick<Marker, 'color' | 'label' | 't'>>): void {
  edit((p) => {
    const m = markerById(p, id);
    if (!m) return false;
    if (patch.color) m.color = patch.color;
    if (patch.label !== undefined) {
      if (patch.label.trim()) m.label = patch.label.slice(0, 80);
      else delete m.label;
    }
    if (patch.t !== undefined) moveMarker(p, id, patch.t);
  });
}

export function deleteMarker(id: Id): void {
  edit((p) => removeMarker(p, id));
  if (editor.get().markerSel === id) editor.set({ markerSel: null });
}

export { MARKER_COLORS };

// ---------- freeze frame ----------

/** The video clip a freeze or reverse acts on: the selected one, or the main track's video under the playhead. */
function videoTarget(p: Project, t: number, needPlayhead: boolean): Clip | undefined {
  const sel = editor.get().selection;
  const inside = (c: Clip) => !needPlayhead || (t >= c.start - 1e-6 && t < clipEnd(c) - 1e-6);
  if (sel.length === 1) {
    const c = clipById(p, sel[0]!);
    return c?.kind === 'video' && inside(c) ? c : undefined;
  }
  const main = mainTrack(p).id;
  const under = p.clips.filter((c) => c.kind === 'video' && inside(c) && c.start <= t && clipEnd(c) > t);
  return under.find((c) => c.trackId === main) ?? under[0];
}

/**
 * Inserts a still (3 seconds unless the preferences say otherwise) of the video frame under the playhead, splitting the clip there.
 * Everything after it on the same track moves along.
 */
export async function freezeFrame(): Promise<void> {
  const p0 = editor.get().project;
  const t = getPlayhead();
  const c0 = videoTarget(p0, t, true);
  if (!c0 || !c0.mediaId) {
    toast('Put the playhead over a video clip to freeze a frame');
    return;
  }
  if (trackById(p0, c0.trackId)?.locked) {
    toast('Unlock the track first');
    return;
  }
  app.set({ busy: 'Freezing the frame' });
  let asset;
  try {
    asset = await addDerivedMedia(await grabFrame(c0.mediaId, sourceTime(c0, t), `${c0.name} frame`));
  } catch (e) {
    toast('Could not freeze this frame: ' + (e as Error).message, 5000);
    return;
  } finally {
    app.set({ busy: null });
  }
  const still = createClip('image', { name: 'Freeze frame', mediaId: asset.id, duration: prefs().freeze });
  still.freeze = true;
  edit((p) => {
    const c = clipById(p, c0.id);
    if (!c) return false;
    // The still looks like the frame it came from: same place, size, look, mask and key.
    still.transform = clone(c.transform);
    for (const k of ['x', 'y', 'scale', 'rotation', 'opacity'] as const) {
      const a = still.transform[k];
      a.value = keyedValue(a, t - c.start);
      delete a.keys;
    }
    if (c.filter) still.filter = { id: c.filter.id, intensity: { value: c.filter.intensity.value } };
    if (c.adjust) still.adjust = clone(c.adjust);
    if (c.mask) still.mask = clone(c.mask);
    if (c.chroma) still.chroma = clone(c.chroma);
    if (c.crop) still.crop = clone(c.crop);
    if (c.flipH) still.flipH = true;
    if (c.flipV) still.flipV = true;
    if (c.background) still.background = clone(c.background);
    const main = mainTrack(p).id;
    if (c.trackId === main && magnetOn(p)) {
      splitClip(p, c.id, t);
      addClip(p, still, { at: t, trackId: main });
    } else {
      const right = splitClip(p, c.id, t);
      for (const o of p.clips) if (o.trackId === c.trackId && o.start >= t - 1e-6) o.start += still.duration;
      void right;
      p.clips.push(still);
      still.trackId = c.trackId;
      still.start = t;
    }
  }, [still.id]);
  toast(`Added a ${still.duration}-second freeze frame`);
}

/** A keyed property's value at local time lt, without importing the editor's keyframe helpers. */
function keyedValue(a: { value: number; keys?: { t: number; v: number }[] }, lt: number): number {
  const k = a.keys;
  if (!k?.length) return a.value;
  if (lt <= k[0]!.t) return k[0]!.v;
  for (let i = 1; i < k.length; i++) {
    if (lt <= k[i]!.t) {
      const f = (lt - k[i - 1]!.t) / Math.max(1e-9, k[i]!.t - k[i - 1]!.t);
      return k[i - 1]!.v + (k[i]!.v - k[i - 1]!.v) * f;
    }
  }
  return k[k.length - 1]!.v;
}

// ---------- reverse ----------

interface ReverseJob {
  phase: 'idle' | 'working';
  progress: number;
  clipId: string | null;
}
export const reverseJob = createStore<ReverseJob>({ phase: 'idle', progress: 0, clipId: null });
export const useReverseJob = <T>(sel: (s: ReverseJob) => T) => useStore(reverseJob, sel);
let cancelReverse = false;
export function stopReverse(): void {
  cancelReverse = true;
}
/** Reversed copies made in this session, by source and range, so turning reverse off and on again is instant. */
const reversedCache = new Map<string, string>();

/** Plays the selected video clip backwards, or forwards again if it was reversed. */
export async function toggleReverse(): Promise<void> {
  const p0 = editor.get().project;
  const c0 = videoTarget(p0, getPlayhead(), false);
  if (!c0 || !c0.mediaId) {
    toast('Select a video clip to reverse');
    return;
  }
  if (trackById(p0, c0.trackId)?.locked) {
    toast('Unlock the track first');
    return;
  }
  if (reverseJob.get().phase === 'working') return;
  if (c0.processed) {
    toast('Turn off smooth slow-mo and motion blur first, then reverse');
    return;
  }
  const from = c0.inPoint;
  const to = sourceTime(c0, clipEnd(c0));
  if (c0.reversed) {
    // Back to the original file: the used part of the reversed copy maps back onto the original's range.
    const r = c0.reversed;
    const len = mediaDuration(c0.mediaId) ?? to;
    edit((p) => {
      const c = clipById(p, c0.id);
      if (!c?.reversed) return false;
      const used = to - from;
      c.mediaId = r.mediaId;
      c.inPoint = Math.max(0, r.inPoint + len - from - used);
      if (c.beats) c.beats = c.beats.map((b) => r.inPoint + len - b);
      delete c.reversed;
    });
    toast('Playing forwards again');
    return;
  }
  const key = `${c0.mediaId}|${from.toFixed(3)}|${to.toFixed(3)}`;
  let id = reversedCache.get(key);
  if (!id || !getMedia(id)) {
    cancelReverse = false;
    reverseJob.set({ phase: 'working', progress: 0, clipId: c0.id });
    try {
      const file = await reverseVideo(
        c0.mediaId,
        from,
        to,
        p0.fps,
        `${c0.name} reversed`,
        (f) => reverseJob.set({ progress: f }),
        () => cancelReverse,
      );
      id = (await addDerivedMedia(file)).id;
      reversedCache.set(key, id);
    } catch (e) {
      if (!(e instanceof Cancelled)) toast('Could not reverse this clip: ' + (e as Error).message, 5000);
      return;
    } finally {
      reverseJob.set({ phase: 'idle', progress: 0, clipId: null });
    }
  }
  const newId = id;
  edit((p) => {
    const c = clipById(p, c0.id);
    if (!c || c.mediaId !== c0.mediaId) return false;
    c.reversed = { mediaId: c0.mediaId!, inPoint: from };
    c.mediaId = newId;
    c.inPoint = 0;
    if (c.beats) c.beats = c.beats.map((b) => to - b).filter((b) => b >= 0).sort((a, b) => a - b);
  });
  toast('Reversed');
}
