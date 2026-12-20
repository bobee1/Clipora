/**
 * In and out marks on a file: the part of a video or sound to add to the timeline, chosen while previewing it.
 * Marks belong to the file, not to a clip, so every clip made from it after marking takes just that part.
 */

export interface MediaMarks {
  /** Seconds into the file where the part starts. Absent means the start of the file. */
  in?: number;
  /** Seconds into the file where the part ends. Absent means the end of the file. */
  out?: number;
}

/** The shortest part that can be marked, in seconds. */
export const MARK_MIN = 0.1;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The marked part of a file as start and end seconds: the whole file when nothing is marked. */
export function markedRange(m: MediaMarks | undefined, dur: number): { start: number; end: number } {
  const start = clamp(m?.in ?? 0, 0, Math.max(0, dur - MARK_MIN));
  const end = clamp(m?.out ?? dur, start + MARK_MIN, dur);
  return { start, end: Math.max(end, Math.min(dur, start + MARK_MIN)) };
}

/** Whether any part of the file is marked. */
export function hasMarks(m: MediaMarks | undefined): boolean {
  return !!m && (m.in !== undefined || m.out !== undefined);
}

/**
 * Sets the in mark at t. An in mark at or past the out mark drops the out mark, as editors do, so the part runs to
 * the end of the file. Marking at the very start clears the in mark.
 */
export function markIn(m: MediaMarks | undefined, t: number, dur: number): MediaMarks {
  const at = clamp(t, 0, Math.max(0, dur - MARK_MIN));
  const next: MediaMarks = { ...m, in: at };
  if (next.out !== undefined && next.out < at + MARK_MIN) delete next.out;
  if (at <= 1e-6) delete next.in;
  return next;
}

/** Sets the out mark at t. An out mark at or before the in mark drops the in mark. Marking at the end clears it. */
export function markOut(m: MediaMarks | undefined, t: number, dur: number): MediaMarks {
  const at = clamp(t, MARK_MIN, dur);
  const next: MediaMarks = { ...m, out: at };
  if (next.in !== undefined && next.in > at - MARK_MIN) delete next.in;
  if (at >= dur - 1e-6) delete next.out;
  return next;
}

/**
 * Where a new clip of the file starts in it and how long it is. Marks apply to videos and sounds; a photo, or a file
 * with no marks, keeps its usual length.
 */
export function markedPart(kind: 'video' | 'image' | 'audio', dur: number, m: MediaMarks | undefined, usual: number): { inPoint: number; duration: number } {
  if (kind === 'image' || !hasMarks(m) || !(dur > 0)) return { inPoint: 0, duration: usual };
  const r = markedRange(m, dur);
  return { inPoint: r.start, duration: r.end - r.start };
}
