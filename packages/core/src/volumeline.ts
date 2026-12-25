import { hasKeys, setKey, valueAt } from './keyframes';
import type { Animated } from './types';

/**
 * The volume line drawn across a clip with sound on the timeline, as in CapCut: its height follows the volume in
 * decibels, so the middle of the range (where people mostly work) gets most of the room. The top is the loudest a clip
 * can go (500%, about +14 dB), 0 dB (100%) sits about three quarters up, and the bottom is silence.
 */

export const VOL_MAX = 5;
/** Quieter than this is drawn at the bottom, with silence. */
export const VOL_DB_FLOOR = -40;
export const VOL_DB_TOP = 20 * Math.log10(VOL_MAX);
/** Within this many decibels of 0 dB, a drag lands on exactly 100%. */
export const VOL_SNAP_DB = 0.6;

export const toDb = (v: number) => (v > 0 ? 20 * Math.log10(v) : -Infinity);
export const fromDb = (db: number) => (Number.isFinite(db) ? Math.pow(10, db / 20) : 0);

/** Where a volume sits on the line, 0 (bottom, silent) to 1 (top, loudest). */
export function volumeToLine(v: number): number {
  const db = toDb(v);
  if (!(db > VOL_DB_FLOOR)) return 0;
  return Math.min(1, (db - VOL_DB_FLOOR) / (VOL_DB_TOP - VOL_DB_FLOOR));
}

/** The volume for a height on the line, rounded to a whole percent, snapping to 100% near 0 dB. */
/**
 * How near 0 dB a drag snaps to 100% on a line this many pixels tall: VOL_SNAP_DB, or more on a short line, where one
 * pixel spans more than that, so some pixel always lands on 100%.
 */
export function volumeSnapDb(heightPx: number): number {
  return Math.max(VOL_SNAP_DB, (0.75 * (VOL_DB_TOP - VOL_DB_FLOOR)) / Math.max(1, heightPx));
}

export function lineToVolume(f: number, snapDb = VOL_SNAP_DB): number {
  if (!(f > 0.005)) return 0;
  const db = VOL_DB_FLOOR + Math.min(1, f) * (VOL_DB_TOP - VOL_DB_FLOOR);
  if (Math.abs(db) <= snapDb) return 1;
  return Math.min(VOL_MAX, Math.max(0.01, Math.round(fromDb(db) * 100) / 100));
}

/** "0.0 dB · 100%", "-6.0 dB · 50%", "Silent". */
export function volumeLabel(v: number): string {
  if (v <= 0) return 'Silent';
  const db = toDb(v);
  const s = (db >= 0 ? '+' : '') + db.toFixed(1);
  return `${Math.abs(db) < 0.05 ? '0.0' : s} dB · ${Math.round(v * 100)}%`;
}

/**
 * Moves the whole volume by a number of decibels, as dragging the line does: a plain volume changes, and on a clip
 * with volume keyframes every key moves by the same amount, so the shape of the changes is kept. A silent key stays
 * silent; every value stays between silence and 500%.
 */
export function offsetVolume(a: Animated, db: number): Animated {
  const f = fromDb(db);
  const scale = (v: number) => (v <= 0 ? 0 : Math.min(VOL_MAX, Math.max(0.01, Math.round(v * f * 100) / 100)));
  if (!hasKeys(a)) return { value: scale(a.value) };
  return { value: scale(a.value), keys: a.keys!.map((k) => ({ ...k, v: scale(k.v) })) };
}

/** Adds a volume keyframe at t (clip time) with the volume heard there, as double-clicking the line does. */
export function addVolumeKey(a: Animated, t: number): Animated {
  return setKey(a, t, Math.round(valueAt(a, t) * 100) / 100);
}

/** The line's path in clip seconds across and 0 (top) to 1 (bottom) down, for an SVG with that view box. */
export function volumeLinePath(a: Animated, duration: number, samples = 200): string {
  if (!hasKeys(a)) {
    const y = (1 - volumeToLine(a.value)).toFixed(4);
    return `M0 ${y} L${duration.toFixed(4)} ${y}`;
  }
  const n = Math.max(2, samples);
  let d = '';
  for (let i = 0; i <= n; i++) {
    const t = (duration * i) / n;
    d += `${i ? ' L' : 'M'}${t.toFixed(4)} ${(1 - volumeToLine(valueAt(a, t))).toFixed(4)}`;
  }
  return d;
}

/** The longest fade a clip takes, as the Audio tab's sliders allow: 10 seconds, or the clip's length. */
export const FADE_MAX = 10;

/**
 * Sets a clip's fade in or out from a handle on the timeline: rounded to a frame, never below 0 or past 10 s, and the
 * two fades together never longer than the clip, so they meet in the middle at most.
 */
export function fadeFromHandle(c: { duration: number; fadeIn: number; fadeOut: number }, which: 'in' | 'out', secs: number, fps: number): number {
  const other = which === 'in' ? c.fadeOut : c.fadeIn;
  const most = Math.max(0, Math.min(FADE_MAX, c.duration - other, c.duration));
  const f = Math.max(1, fps);
  const v = Math.round(Math.max(0, Math.min(most, Number.isFinite(secs) ? secs : 0)) * f) / f;
  return Math.min(most, v);
}

/** "Fade in 1.5 s", "No fade out". */
export function fadeLabel(which: 'in' | 'out', secs: number): string {
  const name = which === 'in' ? 'fade in' : 'fade out';
  if (secs <= 0) return `No ${name}`;
  return `${name[0]!.toUpperCase()}${name.slice(1)} ${secs < 10 ? secs.toFixed(1) : Math.round(secs)} s`;
}
