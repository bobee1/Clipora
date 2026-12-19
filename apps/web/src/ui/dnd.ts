import type { TextStyle } from '@clipora/core';

/** What is being dragged from the asset panel onto the timeline. */
export type DragPayload =
  | { type: 'media'; id: string; kind: 'video' | 'image' | 'audio'; duration: number }
  | { type: 'text'; style: Partial<TextStyle> }
  | { type: 'color'; color: string }
  | { type: 'sticker'; id: string }
  | { type: 'visualizer'; style: import('@clipora/core').VisualizerStyle }
  | { type: 'textTemplate'; id: string }
  | { type: 'sfx'; id: string }
  | { type: 'music'; id: string }
  | { type: 'stock'; id: string }
  | { type: 'transition'; id: string }
  | { type: 'filter'; id: string }
  | { type: 'effect'; id: string };

let current: DragPayload | null = null;

export function startDrag(e: React.DragEvent, p: DragPayload): void {
  current = p;
  e.dataTransfer.effectAllowed = 'copy';
  e.dataTransfer.setData('application/x-clipora', JSON.stringify(p));
}

export function endDrag(): void {
  current = null;
}

export function currentDrag(): DragPayload | null {
  return current;
}
