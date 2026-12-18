import { PICTURE_LENGTH } from './animated';
import { DEFAULT_EFFECT_SECONDS } from './effect';
import { DEFAULT_TRANSITION_SECONDS, MAX_TRANSITION_SECONDS } from './transition';

/**
 * Editor preferences: how long new clips are when they are added. They belong to the person (kept in their browser),
 * not to a project, and only change clips added after they are set.
 */
export interface EditPrefs {
  /** A still photo added to the timeline. */
  photo: number;
  /** A text, sticker or colour clip. */
  text: number;
  /** An effect or filter layer. */
  effect: number;
  /** A transition put on a cut. */
  transition: number;
  /** A freeze frame. */
  freeze: number;
}

export const EDIT_PREF_DEFAULTS: EditPrefs = {
  photo: PICTURE_LENGTH,
  text: 3,
  effect: DEFAULT_EFFECT_SECONDS,
  transition: DEFAULT_TRANSITION_SECONDS,
  freeze: 3,
};

export const EDIT_PREF_LIMITS: Record<keyof EditPrefs, [number, number]> = {
  photo: [0.5, 60],
  text: [0.5, 60],
  effect: [0.5, 60],
  transition: [0.1, MAX_TRANSITION_SECONDS],
  freeze: [0.5, 30],
};

export const EDIT_PREF_KEYS = Object.keys(EDIT_PREF_DEFAULTS) as (keyof EditPrefs)[];

/** One preference kept inside its limits and rounded to a tenth of a second; anything unreadable is the default. */
export function clampPref(k: keyof EditPrefs, v: unknown): number {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number);
  if (typeof n !== 'number' || !isFinite(n)) return EDIT_PREF_DEFAULTS[k];
  const [lo, hi] = EDIT_PREF_LIMITS[k];
  return Math.round(Math.min(hi, Math.max(lo, n)) * 10) / 10;
}

/** Saved preferences read back safely: missing or broken values fall back to the defaults. */
export function normalizeEditPrefs(raw: unknown): EditPrefs {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out = { ...EDIT_PREF_DEFAULTS };
  for (const k of EDIT_PREF_KEYS) if (k in r) out[k] = clampPref(k, r[k]);
  return out;
}

/** A clip's length when a media item is added: a still photo takes the photo preference, the rest their own length. */
export function prefClipLength(
  a: { kind: string; duration: number; anim?: unknown },
  prefs: Pick<EditPrefs, 'photo'>,
  own: number,
): number {
  return a.kind === 'image' && !a.anim ? prefs.photo : own;
}
