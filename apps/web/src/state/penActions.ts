import { clipById, insertPenPoint, penFromPoints, removePenPoint } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit } from './editor';

/** Which clip's mask is being drawn on the preview, point by point. */
export const penDraw = createStore<{ clipId: string | null }>({ clipId: null });
export const usePenDraw = () => useStore(penDraw, (s) => s.clipId);

export const startPenDraw = (id: string) => penDraw.set({ clipId: id });
export const stopPenDraw = () => penDraw.set({ clipId: null });

/** Makes the drawn points the clip's pen mask, as one undo step, and ends drawing. */
export function finishPen(id: string, pts: { x: number; y: number }[], W: number, H: number): boolean {
  let ok = false;
  edit((d) => {
    const c = clipById(d, id);
    if (c) ok = penFromPoints(c, pts, W, H);
  });
  if (ok) stopPenDraw();
  return ok;
}

export function deletePenPoint(id: string, i: number): void {
  edit((d) => {
    const c = clipById(d, id);
    if (c) removePenPoint(c, i);
  });
}

export function addPenPoint(id: string, after: number): void {
  edit((d) => {
    const c = clipById(d, id);
    if (c) insertPenPoint(c, after);
  });
}
