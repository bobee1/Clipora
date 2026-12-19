import { clipById, copyKeys, pasteKeys, type KeyClipboard } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, getPlayhead, toast } from './editor';

/** Keyframes copied for pasting, kept for this visit. */
export const keyClipboard = createStore<{ cb: KeyClipboard | null }>({ cb: null });
export const useKeyClipboard = () => useStore(keyClipboard, (s) => s.cb);
export const hasKeyClipboard = () => !!keyClipboard.get().cb;

/** Keyframe marks chosen on a clip with Shift-click, as clip-local times; copying takes only these when set. */
export const keySelection = createStore<{ clipId: string | null; times: number[] }>({ clipId: null, times: [] });
export const useKeySelection = () => useStore(keySelection, (s) => s);

export function toggleKeyMark(clipId: string, t: number): void {
  const cur = keySelection.get();
  const times = cur.clipId === clipId ? cur.times : [];
  const has = times.some((x) => Math.abs(x - t) < 1e-6);
  keySelection.set({ clipId, times: has ? times.filter((x) => Math.abs(x - t) >= 1e-6) : [...times, t].sort((a, b) => a - b) });
}
export const clearKeyMarks = () => keySelection.set({ clipId: null, times: [] });

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Copies the keyframes of the selected clip (only the chosen marks, if any are chosen). */
export function copyKeyframes(id?: string): boolean {
  const { project, selection } = editor.get();
  const cid = id ?? (selection.length === 1 ? selection[0] : undefined);
  const c = cid ? clipById(project, cid) : undefined;
  if (!c) {
    toast('Pick one clip to copy its keyframes');
    return false;
  }
  const sel = keySelection.get();
  const times = sel.clipId === c.id && sel.times.length ? sel.times : undefined;
  const cb = copyKeys(c, times);
  if (!cb) {
    toast('This clip has no keyframes to copy');
    return false;
  }
  keyClipboard.set({ cb });
  toast(`Copied ${plural(cb.times, 'keyframe')}`);
  return true;
}

/**
 * Pastes the copied keyframes onto every selected clip, the first key at the playhead (or at the clip's start when
 * the playhead isn't over it).
 */
export function pasteKeyframes(ids?: string[]): number {
  const cb = keyClipboard.get().cb;
  const { project, selection } = editor.get();
  const targets = (ids ?? selection).map((x) => clipById(project, x)).filter(Boolean);
  if (!cb) {
    toast('Copy some keyframes first');
    return 0;
  }
  if (!targets.length) {
    toast('Pick a clip to paste the keyframes on');
    return 0;
  }
  const t = getPlayhead();
  let placed = 0;
  let dropped = 0;
  let skipped = 0;
  let first = 0;
  edit((d) => {
    for (const x of targets) {
      const c = clipById(d, x!.id);
      if (!c) continue;
      const at = t >= c.start - 1e-6 && t <= c.start + c.duration + 1e-6 ? t - c.start : 0;
      if (c === clipById(d, targets[0]!.id)) first = at;
      const r = pasteKeys(c, cb, at);
      placed += r.placed;
      dropped += r.dropped;
      skipped += r.skipped.length;
    }
  });
  const where = targets.length === 1 ? ` at ${first.toFixed(2)} s into the clip` : ` on ${targets.length} clips`;
  let msg = placed ? `Pasted ${plural(placed, 'keyframe')}${where}` : 'Nothing to paste here';
  if (dropped) msg += `; ${plural(dropped, 'keyframe')} fell past the end`;
  if (skipped) msg += `; ${skipped === 1 ? 'one setting' : `${skipped} settings`} this clip doesn't have`;
  toast(msg);
  return placed;
}
