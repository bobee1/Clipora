/**
 * Auto edit: turns a set of videos and pictures, and optionally a song, into an edit cut to the song's beats in one
 * of a few styles. The plan is pure; the editor turns it into clips on the main track and the song on an audio track.
 */
import type { AnimRef, ClipAnimations, Id } from './types';

export type AutoStyleId = 'punchy' | 'smooth' | 'story' | 'flash';

export interface AutoStyle {
  id: AutoStyleId;
  name: string;
  /** A few words on how it cuts. */
  blurb: string;
  /** Beats per cut. */
  every: number;
  /** Shortest a shot may be, in seconds; closer beats are skipped. */
  minShot: number;
  /** Transitions used in turn, and their length. */
  transitions: string[];
  transitionSeconds: number;
  /** Movement for pictures (and videos where `moveVideos`): combo animations used in turn. */
  combos: string[];
  moveVideos?: boolean;
  /** An entrance on every n-th shot (0 for none). */
  entrance?: { id: string; seconds: number; every: number };
  /** Shot length when there is no song. */
  pace: number;
}

export const AUTO_STYLES: AutoStyle[] = [
  { id: 'punchy', name: 'Punchy', blurb: 'A cut on every beat, quick zooms', every: 1, minShot: 0.35, transitions: [], transitionSeconds: 0, combos: ['zoom-in-out-combo'], entrance: { id: 'zoom-in', seconds: 0.2, every: 2 }, pace: 0.6 },
  { id: 'smooth', name: 'Smooth', blurb: 'Every second beat, soft mixes, slow zooms', every: 2, minShot: 0.8, transitions: ['mix'], transitionSeconds: 0.4, combos: ['ken-burns'], moveVideos: true, pace: 1.6 },
  { id: 'story', name: 'Story', blurb: 'Every fourth beat, pushes between shots', every: 4, minShot: 1.5, transitions: ['push-left', 'push-up'], transitionSeconds: 0.45, combos: ['drift', 'ken-burns'], pace: 3 },
  { id: 'flash', name: 'Flash', blurb: 'Every beat, a flash on each cut', every: 1, minShot: 0.35, transitions: ['flash'], transitionSeconds: 0.2, combos: ['ken-burns'], pace: 0.75 },
];

export const autoStyle = (id: string): AutoStyle => AUTO_STYLES.find((s) => s.id === id) ?? AUTO_STYLES[0]!;

export interface AutoItem {
  mediaId: Id;
  kind: 'video' | 'image';
  /** Source length in seconds; 0 for a still picture. An animated picture counts as a picture. */
  duration: number;
}

export interface AutoPiece {
  mediaId: Id;
  kind: 'video' | 'image';
  /** Times from the start of the edit. */
  start: number;
  duration: number;
  inPoint: number;
  speed: number;
  transition?: AnimRef;
  anim?: ClipAnimations;
}

export interface AutoEditOptions {
  style: AutoStyleId;
  /** Beats of the song, in seconds from its start. Empty without a song (shots then follow the style's pace). */
  beats: number[];
  /** Length of the edit in seconds. */
  length: number;
  /** Beats per cut; the style's own when left out. */
  every?: number;
}

/** Slowest a video is slowed to fill a shot it is too short for. */
export const AUTO_SLOWEST = 0.5;

/** Where the cuts go: 0, the chosen beats, and the end. */
/** The shortest shot an auto edit ever makes. */
export const AUTO_MIN_SHOT = 0.35;

export function autoCuts(beats: number[], length: number, every: number, minShot: number, pace: number): number[] {
  const cuts = [0];
  if (!(length > 0)) return [0];
  const marks = beats.length
    ? [...beats].sort((a, b) => a - b)
    : Array.from({ length: Math.max(0, Math.ceil(length / pace)) }, (_, i) => (i + 1) * pace);
  const n = Math.max(1, Math.round(beats.length ? every : 1));
  let count = 0;
  let due = false;
  for (const b of marks) {
    if (b <= 0 || b >= length - minShot + 1e-9) continue;
    count++;
    if (count % n === 0) due = true;
    // A beat too soon after the last cut waits for the next one.
    if (!due || b - cuts[cuts.length - 1]! < minShot - 1e-9) continue;
    cuts.push(b);
    due = false;
  }
  cuts.push(length);
  return cuts;
}

/** The whole plan: which media plays in each shot, from where, at what speed, and how shots join. */
export function planAutoEdit(items: AutoItem[], o: AutoEditOptions): AutoPiece[] {
  if (!items.length || !(o.length > 0)) return [];
  const st = autoStyle(o.style);
  // A cut rate the person picks wins over the style's own shortest shot.
  const minShot = o.every ? Math.min(st.minShot, AUTO_MIN_SHOT) : st.minShot;
  const cuts = autoCuts(o.beats, o.length, o.every ?? st.every, minShot, st.pace);
  const shots = cuts.slice(1).map((end, i) => ({ start: cuts[i]!, len: end - cuts[i]! }));
  // Pick media in turn, skipping a video too short for a shot even slowed down.
  const picks: number[] = [];
  let next = 0;
  for (const s of shots) {
    let chosen = -1;
    for (let k = 0; k < items.length; k++) {
      const i = (next + k) % items.length;
      const it = items[i]!;
      if (it.kind === 'image' || it.duration >= s.len * AUTO_SLOWEST) {
        chosen = i;
        break;
      }
    }
    if (chosen < 0) chosen = items.reduce((b, it, i) => (it.duration > items[b]!.duration ? i : b), 0);
    picks.push(chosen);
    next = (chosen + 1) % items.length;
  }
  const uses = new Map<number, number>();
  for (const i of picks) uses.set(i, (uses.get(i) ?? 0) + 1);
  const used = new Map<number, number>();
  const pieces: AutoPiece[] = [];
  let move = 0;
  shots.forEach((s, n) => {
    const i = picks[n]!;
    const it = items[i]!;
    const k = used.get(i) ?? 0;
    used.set(i, k + 1);
    let inPoint = 0;
    let speed = 1;
    let duration = s.len;
    if (it.kind === 'video') {
      if (it.duration >= s.len) {
        // Spread the shots taken from one video along it, each centred in its own share.
        const u = uses.get(i)!;
        const centre = (it.duration * (k + 0.5)) / u;
        inPoint = Math.min(it.duration - s.len, Math.max(0, centre - s.len / 2));
      } else {
        speed = Math.max(0.1, it.duration / s.len);
        if (speed < AUTO_SLOWEST) duration = it.duration / AUTO_SLOWEST;
        speed = Math.max(speed, AUTO_SLOWEST);
      }
    }
    const piece: AutoPiece = { mediaId: it.mediaId, kind: it.kind, start: s.start, duration, inPoint: +inPoint.toFixed(4), speed: +speed.toFixed(4) };
    const anim: ClipAnimations = {};
    if ((it.kind === 'image' || st.moveVideos) && st.combos.length) anim.combo = { id: st.combos[move++ % st.combos.length]!, duration };
    if (!anim.combo && st.entrance && st.entrance.every > 0 && n % st.entrance.every === 0) anim.in = { id: st.entrance.id, duration: Math.min(st.entrance.seconds, duration / 2) };
    if (anim.combo || anim.in) piece.anim = anim;
    if (st.transitions.length && n < shots.length - 1) {
      const nextLen = shots[n + 1]!.len;
      const t = Math.min(st.transitionSeconds, 0.4 * Math.min(duration, nextLen));
      if (t >= 0.1) piece.transition = { id: st.transitions[n % st.transitions.length]!, duration: +t.toFixed(3) };
    }
    pieces.push(piece);
  });
  return pieces;
}
