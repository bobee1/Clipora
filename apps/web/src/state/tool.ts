import { bladeTime, clipEnd, splitAt, type Id } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, getPlayhead, toast } from './editor';

/**
 * The timeline's pointer tool. Select (A) picks, moves and trims clips; the split tool (B) cuts a clip where you
 * click it, without moving the playhead. Shift-click with the split tool cuts every clip at that time.
 */
export type TimelineTool = 'select' | 'split';

export const toolStore = createStore<{ tool: TimelineTool }>({ tool: 'select' });
export const useTool = () => useStore(toolStore, (s) => s.tool);
export const getTool = () => toolStore.get().tool;

export function setTool(tool: TimelineTool): void {
  if (toolStore.get().tool === tool) return;
  toolStore.set({ tool });
  toast(tool === 'split' ? 'Split tool: click a clip to cut it there. Press A or Esc to go back.' : 'Select tool', 1800);
}

/** Where the split tool would cut at this timeline time: on a frame, pulled to the playhead, markers and edges. */
export function bladeAt(raw: number): number {
  const s = editor.get();
  const p = s.project;
  const snaps = s.snapping ? [getPlayhead(), ...(p.markers ?? []).map((m) => m.t), ...p.clips.flatMap((c) => [c.start, clipEnd(c)])] : [];
  return bladeTime(raw, p.fps, s.zoom, snaps);
}

/** Cuts one clip (or, with `all`, every clip under that time) at timeline time t. Returns how many were cut. */
export function bladeCut(clipId: Id, t: number, all = false): number {
  let made = 0;
  const p0 = editor.get().project;
  const c = p0.clips.find((x) => x.id === clipId);
  if (!c) return 0;
  if (!all && p0.tracks.find((tr) => tr.id === c.trackId)?.locked) {
    toast('That track is locked');
    return 0;
  }
  edit((p) => {
    made = splitAt(p, t, all ? undefined : [clipId]).length;
    return made > 0;
  });
  if (!made) toast('Too close to the end of the clip to cut there');
  return made;
}
