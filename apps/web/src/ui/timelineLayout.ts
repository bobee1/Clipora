import type { Project, Track, TrackKind } from '@clipora/core';

export const RULER_H = 26;
export const TOP_PAD = 30; // room above the first track to drop onto a new overlay track
export const BOTTOM_PAD = 40; // room below the last track to drop onto a new audio track
export const GAP = 6;

export function trackHeight(kind: TrackKind): number {
  return kind === 'main' ? 64 : kind === 'overlay' ? 50 : kind === 'effect' ? 34 : 46;
}

export interface Row {
  track: Track;
  y: number; // top, relative to the area below the ruler
  h: number;
}

export function layoutRows(p: Project): { rows: Row[]; height: number } {
  let y = TOP_PAD;
  const rows: Row[] = [];
  for (const t of p.tracks) {
    const h = trackHeight(t.kind);
    rows.push({ track: t, y, h });
    y += h + GAP;
  }
  return { rows, height: y + BOTTOM_PAD };
}

export type DropTarget = { kind: 'track'; trackId: string } | { kind: 'new-overlay' } | { kind: 'new-audio' };

/** Which track (or new-track zone) a y position falls on. y is relative to the area below the ruler. */
export function targetAt(rows: Row[], y: number): DropTarget {
  if (!rows.length) return { kind: 'new-overlay' };
  if (y < rows[0]!.y - GAP / 2) return { kind: 'new-overlay' };
  for (const r of rows) {
    if (y < r.y + r.h + GAP / 2) return { kind: 'track', trackId: r.track.id };
  }
  return { kind: 'new-audio' };
}

/** Major and minor tick spacing for the ruler at a zoom level (pixels per second). */
export function tickSpacing(zoom: number, fps: number): { major: number; minor: number } {
  const f = 1 / fps;
  const candidates = [f, 2 * f, 5 * f, 10 * f, 15 * f, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200];
  const major = candidates.find((c) => c * zoom >= 90) ?? 1200;
  let minor = major / 5;
  if (major < 1) minor = Math.max(f, major / 5);
  if (major === 15 * f || major === 15 || major === 30) minor = major / 3;
  return { major, minor };
}

export function rulerLabel(t: number, major: number, fps: number): string {
  const total = Math.round(t * fps);
  const fr = total % fps;
  const s = Math.floor(total / fps);
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  if (major < 1) return fr === 0 ? `${mm}:${ss}` : `${fr}f`;
  return `${mm}:${ss}`;
}
