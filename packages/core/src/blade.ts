/**
 * The split tool: where a click on a clip cuts it. The time lands on a whole frame, and with snapping on it
 * jumps to the playhead, a marker or a clip edge when the pointer is within a few pixels of one.
 */
export const BLADE_SNAP_PX = 8;

export function bladeTime(raw: number, fps: number, zoom: number, snapTo: number[] = []): number {
  let t = Math.max(0, raw);
  let best = BLADE_SNAP_PX / Math.max(zoom, 1e-6);
  let hit: number | null = null;
  for (const s of snapTo) {
    const d = Math.abs(s - t);
    if (d <= best) {
      best = d;
      hit = s;
    }
  }
  // A snapped time keeps its own frame; a free one takes the frame under the pointer.
  return hit !== null ? Math.round(hit * fps) / fps : Math.floor(t * fps + 1e-6) / fps;
}
