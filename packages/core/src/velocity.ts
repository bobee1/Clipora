/**
 * Velocity edit: a speed curve built from the music's beats, so a clip rushes between beats and slows on them (or
 * the other way round, or builds up to each beat). The clip keeps its place and length on the timeline, so the
 * beats still land where they are; it shows more or less of its source instead.
 */
import { CURVE_MAX, CURVE_MIN, curveAverage, type SpeedCurve, type SpeedPoint } from './speed';
import { clipById, mainTrack, packMain } from './timeline';
import type { Clip, Id, Project } from './types';

export type VelocityStyle = 'hit' | 'burst' | 'build';

export const VELOCITY_STYLES: readonly { id: VelocityStyle; name: string; hint: string }[] = [
  { id: 'hit', name: 'Slow on the beat', hint: 'Fast between beats, slowing hard on each one' },
  { id: 'burst', name: 'Burst on the beat', hint: 'Slow between beats, a rush of speed on each one' },
  { id: 'build', name: 'Build to the beat', hint: 'Speeds up into each beat, then drops back to slow' },
];

export interface VelocityOptions {
  style: VelocityStyle;
  /** 0 to 100: how far apart the fast and slow speeds are. */
  strength: number;
  /** Use every beat, every second beat or every fourth. */
  every: 1 | 2 | 4;
}

/** What a clip's velocity edit was made with, so it can be shown and made again. */
export interface ClipVelocity extends VelocityOptions {
  /** The music clip whose beats it follows, or a steady tempo. */
  source: Id | null;
  bpm?: number;
}

export const DEFAULT_VELOCITY: VelocityOptions = { style: 'hit', strength: 60, every: 1 };

const clampStrength = (s: number) => (Number.isFinite(s) ? Math.max(0, Math.min(100, s)) : DEFAULT_VELOCITY.strength);

/** The fast and slow speeds for a strength: 0 is no change, 100 is 6x against about 0.17x. */
export function velocitySpeeds(strength: number): { fast: number; slow: number } {
  const k = 1 + (clampStrength(strength) / 100) * 5;
  return { fast: k, slow: 1 / k };
}

/** Beats at a steady tempo from `from` up to `to`, starting on `from`. */
export function tempoBeats(bpm: number, from: number, to: number): number[] {
  const gap = 60 / Math.max(30, Math.min(300, bpm || 120));
  const out: number[] = [];
  for (let t = from; t <= to + 1e-9; t += gap) out.push(+t.toFixed(6));
  return out;
}

/** The beats inside a clip, every Nth, as places along it (0 to 1). Beats closer than 0.2 s are skipped. */
export function velocityMarks(start: number, duration: number, beats: number[], every: number): number[] {
  if (!(duration > 0)) return [];
  const inside = beats.filter((b) => b > start + 1e-3 && b < start + duration - 1e-3).sort((a, b) => a - b);
  const kept: number[] = [];
  for (const b of inside) if (!kept.length || b - kept[kept.length - 1]! >= 0.2) kept.push(b);
  return kept.filter((_, i) => i % Math.max(1, every) === 0).map((b) => (b - start) / duration);
}

const clampY = (y: number) => Math.min(CURVE_MAX, Math.max(CURVE_MIN, y));

/** Points sorted by x with any closer than `gap` to the one before dropped; the ends stay at 0 and 1. */
function tidy(points: SpeedPoint[], gap: number): SpeedPoint[] {
  const s = points.filter((p) => p.x >= 0 && p.x <= 1).sort((a, b) => a.x - b.x);
  const out: SpeedPoint[] = [];
  for (const p of s) {
    const last = out[out.length - 1];
    if (last && p.x - last.x < gap) continue;
    out.push({ x: +p.x.toFixed(5), y: +clampY(p.y).toFixed(3) });
  }
  if (out.length && out[0]!.x > 0) out.unshift({ x: 0, y: out[0]!.y });
  if (out.length && out[out.length - 1]!.x < 1) out.push({ x: 1, y: out[out.length - 1]!.y });
  if (out.length < 2) return [{ x: 0, y: 1 }, { x: 1, y: 1 }];
  return out;
}

/**
 * The speed curve for a clip of `duration` seconds with beats at `marks` (0 to 1 along it). The shape around a beat
 * takes up to a fifth of a second on each side, and never more than about a third of the gap to the next beat.
 */
export function velocityPoints(marks: number[], duration: number, o: VelocityOptions): SpeedPoint[] {
  const { fast, slow } = velocitySpeeds(o.strength);
  if (!marks.length || fast === slow) return tidy([{ x: 0, y: 1 }, { x: 1, y: 1 }], 0);
  const gapAt = (i: number) => {
    const prev = i > 0 ? marks[i - 1]! : 0;
    const next = i < marks.length - 1 ? marks[i + 1]! : 1;
    return Math.min(marks[i]! - prev, next - marks[i]!) * (i === 0 || i === marks.length - 1 ? 2 : 1);
  };
  const pts: SpeedPoint[] = [];
  const minGap = 0.008 / Math.max(1, duration);
  if (o.style === 'build') {
    // Slow right after each beat, rising to fast just before the next.
    pts.push({ x: 0, y: slow });
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i]!;
      const w = Math.min(0.04 / duration, gapAt(i) * 0.15);
      pts.push({ x: m - w, y: fast }, { x: m + w, y: slow });
    }
    pts.push({ x: 1, y: (fast * slow) ** 0.5 });
  } else {
    const base = o.style === 'hit' ? fast : slow;
    const peak = o.style === 'hit' ? slow : fast;
    pts.push({ x: 0, y: base });
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i]!;
      const w = Math.min(0.2 / duration, gapAt(i) * 0.3);
      if (o.style === 'hit') pts.push({ x: m - w, y: base }, { x: m, y: peak }, { x: m + w * 0.8, y: peak }, { x: m + w * 1.8, y: base });
      else pts.push({ x: m - w * 0.6, y: base }, { x: m, y: peak }, { x: m + w * 0.6, y: base });
    }
    pts.push({ x: 1, y: base });
  }
  return tidy(pts, minGap);
}

/**
 * Puts a velocity edit on a video clip, following `beats` (timeline seconds). The clip's place and length stay as
 * they are. If the source would run out, every speed is lowered by the same factor until it fits.
 * Returns false when the clip isn't a video or there are no beats inside it.
 */
export function setVelocity(p: Project, id: Id, beats: number[], v: ClipVelocity, sourceLeft: number | undefined): boolean {
  const c = clipById(p, id);
  if (!c || c.kind !== 'video' || !(c.duration > 0)) return false;
  const o: VelocityOptions = { style: v.style, strength: clampStrength(v.strength), every: v.every };
  const marks = velocityMarks(c.start, c.duration, beats, o.every);
  if (!marks.length) return false;
  let points = velocityPoints(marks, c.duration, o);
  let curve: SpeedCurve = { id: 'velocity', points };
  const room = sourceLeft !== undefined ? Math.max(0, sourceLeft) : Infinity;
  for (let i = 0; i < 4 && c.duration * curveAverage(curve) > room + 1e-6; i++) {
    const k = room / (c.duration * curveAverage(curve));
    points = points.map((q) => ({ x: q.x, y: +clampY(q.y * k).toFixed(4) }));
    curve = { id: 'velocity', points };
  }
  c.speedCurve = curve;
  c.speed = curveAverage(curve);
  c.velocity = { ...o, source: v.source, ...(v.source === null ? { bpm: Math.round(v.bpm ?? 120) } : {}) };
  return true;
}

/**
 * Takes a clip's velocity edit off: normal speed, keeping the clip's place and length on the timeline (shortened
 * only if its source runs out).
 */
export function clearVelocity(p: Project, id: Id, sourceLeft: number | undefined): boolean {
  const c = clipById(p, id);
  if (!c || !c.velocity) return false;
  delete c.velocity;
  if (c.speedCurve?.id === 'velocity') delete c.speedCurve;
  c.speed = 1;
  if (sourceLeft !== undefined && c.duration > sourceLeft) {
    c.duration = Math.max(0.1, sourceLeft);
    c.fadeIn = Math.min(c.fadeIn, c.duration);
    c.fadeOut = Math.min(c.fadeOut, c.duration);
    if (c.trackId === mainTrack(p).id) packMain(p);
  }
  return true;
}

/** True when the clip's curve is still the velocity edit it was given (not reshaped by hand or replaced). */
export function hasVelocity(c: Clip): boolean {
  return !!c.velocity && c.speedCurve?.id === 'velocity';
}
