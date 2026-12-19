import { toDb } from './volumeline';

/**
 * Sound level meters: how loud the preview is, left and right, while it plays. Each meter shows the level of the
 * last moment, holds the highest point for a while, and lights a red mark when the sound reaches full scale, where
 * an export would distort.
 */

/** The quietest level shown, in decibels below full scale. */
export const METER_FLOOR = -60;
/** Marks along the meter. */
export const METER_TICKS = [0, -6, -12, -18, -24, -36, -48, -60];
/** From here up the meter is yellow, and from METER_HOT up red. */
export const METER_WARM = -12;
export const METER_HOT = -3;
/** How long the highest point stays, and how fast it falls after that (decibels per second). */
export const HOLD_SECONDS = 1.5;
export const HOLD_FALL = 20;
/** How fast the level bar falls when the sound drops (decibels per second); it rises at once. */
export const BAR_FALL = 26;
/** A sample this close to full scale counts as too loud. */
export const CLIP_LEVEL = 0.999;


/**
 * Where a level sits on the meter, 0 at the bottom (METER_FLOOR) to 1 at the top (0 dB). The quiet half below
 * -24 dB takes a third of the height, so the levels that matter get the most room.
 */
export function meterFraction(db: number): number {
  if (!(db > METER_FLOOR)) return 0;
  if (db >= 0) return 1;
  if (db >= -24) return 1 / 3 + ((db + 24) / 24) * (2 / 3);
  return ((db - METER_FLOOR) / (-24 - METER_FLOOR)) * (1 / 3);
}

/** The largest sample size in a block of sound. */
export function peakOf(samples: ArrayLike<number>): number {
  let m = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]!);
    if (a > m) m = a;
  }
  return m;
}

export interface MeterChannel {
  /** The bar: the level shown now, in dB. */
  level: number;
  /** The highest point held, in dB, and when it was reached (seconds). */
  hold: number;
  holdAt: number;
  /** Set while the channel has reached full scale; stays until cleared. */
  clipped: boolean;
}

export function quietChannel(): MeterChannel {
  return { level: -Infinity, hold: -Infinity, holdAt: 0, clipped: false };
}

/**
 * The next state of one channel after `dt` seconds, given the peak of the sound heard in that time (0 when none).
 * The bar jumps up and falls back at BAR_FALL; the held point stays HOLD_SECONDS and then falls at HOLD_FALL, or is
 * pushed up by a louder peak.
 */
export function stepChannel(ch: MeterChannel, peak: number, now: number, dt: number): MeterChannel {
  const db = toDb(peak);
  const fallen = ch.level - BAR_FALL * Math.max(0, dt);
  const level = Math.max(db, fallen < METER_FLOOR ? -Infinity : fallen);
  let hold = ch.hold;
  let holdAt = ch.holdAt;
  if (level >= hold) {
    hold = level;
    holdAt = now;
  } else if (now - holdAt > HOLD_SECONDS) {
    hold = Math.max(level, hold - HOLD_FALL * Math.max(0, dt));
    if (hold < METER_FLOOR) hold = -Infinity;
  }
  return { level, hold, holdAt, clipped: ch.clipped || peak >= CLIP_LEVEL };
}

/** How a level is written beside the meter: whole and tenths of decibels, or a dash for silence. */
export function meterLabel(db: number): string {
  if (!(db > METER_FLOOR)) return '-∞';
  return (Math.round(db * 10) / 10).toFixed(1);
}

/** The colour zone of a level: 'cool' (green), 'warm' (yellow) or 'hot' (red). */
export function meterZone(db: number): 'cool' | 'warm' | 'hot' {
  return db >= METER_HOT ? 'hot' : db >= METER_WARM ? 'warm' : 'cool';
}
