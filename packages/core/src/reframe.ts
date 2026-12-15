/**
 * Auto reframe: a clip is scaled to fill a new canvas shape and moved over time so its subject stays in view. The
 * subject's place in each sampled frame is found by the app; here it is smoothed and turned into keyframes.
 */
import { constant } from './keyframes';
import type { Animated, Clip, Keyframe, Project } from './types';

export type ReframeSpeed = 'slow' | 'normal' | 'fast';
export const REFRAME_SPEEDS: ReframeSpeed[] = ['slow', 'normal', 'fast'];

/** How a clip was reframed, kept so it can be redone or taken off. */
export interface ClipReframe {
  speed: ReframeSpeed;
}

/** Where the subject is at clip-local time t, as shares of the clip's (cropped) picture. */
export interface SubjectSample {
  t: number;
  x: number;
  y: number;
}

/** Seconds it takes the frame to catch up with the subject. */
const LAG: Record<ReframeSpeed, number> = { slow: 1.6, normal: 0.7, fast: 0.25 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Smooths the subject's path without lagging behind it: each point becomes a straight-line fit of its neighbours,
 * weighted by how near in time they are. A slower speed looks further either way, so small moves are ignored.
 */
export function smoothPath(samples: SubjectSample[], speed: ReframeSpeed): SubjectSample[] {
  if (samples.length < 3) return samples.map((s) => ({ ...s }));
  const tau = LAG[speed];
  const reach = tau * 3;
  return samples.map((s0) => {
    let sw = 0, st = 0, stt = 0, sx = 0, sy = 0, stx = 0, sty = 0;
    for (const s of samples) {
      const d = s.t - s0.t;
      if (Math.abs(d) > reach) continue;
      const w = Math.exp(-(d * d) / (2 * tau * tau));
      sw += w;
      st += w * d;
      stt += w * d * d;
      sx += w * s.x;
      sy += w * s.y;
      stx += w * d * s.x;
      sty += w * d * s.y;
    }
    // Value of the weighted line at d = 0; falls back to the weighted mean when the fit is flat.
    const den = sw * stt - st * st;
    const at = (sv: number, stv: number) => (den > 1e-9 ? (sv * stt - st * stv) / den : sv / sw);
    return { t: s0.t, x: clamp(at(sx, stx), 0, 1), y: clamp(at(sy, sty), 0, 1) };
  });
}

/** How much bigger than "fit" a picture of w x h (after its crop) must be to fill the canvas. */
export function coverScale(p: Pick<Project, 'width' | 'height'>, c: Pick<Clip, 'crop'>, srcW: number, srcH: number): number {
  const pw = Math.max(1, srcW * (c.crop?.w ?? 1));
  const ph = Math.max(1, srcH * (c.crop?.h ?? 1));
  const fit = Math.min(p.width / pw, p.height / ph);
  const fill = Math.max(p.width / pw, p.height / ph);
  return fill / fit;
}

/** Drops keys that a straight line between their neighbours already gives, within tol. */
export function simplifyKeys(keys: Keyframe[], tol: number): Keyframe[] {
  if (keys.length <= 2) return keys;
  const keep = new Array<boolean>(keys.length).fill(false);
  keep[0] = keep[keys.length - 1] = true;
  const stack: [number, number][] = [[0, keys.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ka = keys[a]!;
    const kb = keys[b]!;
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const k = keys[i]!;
      const f = (k.t - ka.t) / Math.max(1e-9, kb.t - ka.t);
      const d = Math.abs(k.v - (ka.v + (kb.v - ka.v) * f));
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tol && at > 0) {
      keep[at] = true;
      stack.push([a, at], [at, b]);
    }
  }
  return keys.filter((_, i) => keep[i]);
}

function track(values: Keyframe[]): Animated {
  const keys = simplifyKeys(values, 0.002);
  if (keys.every((k) => Math.abs(k.v - keys[0]!.v) < 0.002)) return constant(keys[0]?.v ?? 0);
  return { value: keys[0]!.v, keys };
}

/**
 * Fills the canvas with the clip and moves it so the subject sits as near the middle as the picture allows.
 * Samples are in clip-local time; the picture is srcW x srcH before its crop.
 */
export function reframeClip(p: Project, clip: Clip, samples: SubjectSample[], srcW: number, srcH: number, speed: ReframeSpeed): boolean {
  if ((clip.kind !== 'video' && clip.kind !== 'image') || !samples.length || srcW <= 0 || srcH <= 0) return false;
  const scale = coverScale(p, clip, srcW, srcH);
  const pw = srcW * (clip.crop?.w ?? 1);
  const ph = srcH * (clip.crop?.h ?? 1);
  const fit = Math.min(p.width / pw, p.height / ph);
  const boxW = pw * fit * scale;
  const boxH = ph * fit * scale;
  const roomX = Math.max(0, (boxW - p.width) / 2 / p.width);
  const roomY = Math.max(0, (boxH - p.height) / 2 / p.height);
  const path = smoothPath(samples, speed);
  const xs: Keyframe[] = [];
  const ys: Keyframe[] = [];
  for (const s of path) {
    // A picture mirrored in its box puts the subject on the other side.
    const sx = clip.flipH ? 1 - s.x : s.x;
    const sy = clip.flipV ? 1 - s.y : s.y;
    xs.push({ t: s.t, v: clamp(((0.5 - sx) * boxW) / p.width, -roomX, roomX), ease: 'linear' });
    ys.push({ t: s.t, v: clamp(((0.5 - sy) * boxH) / p.height, -roomY, roomY), ease: 'linear' });
  }
  clip.transform.scale = constant(scale);
  clip.transform.x = track(xs);
  clip.transform.y = track(ys);
  clip.transform.rotation = constant(0);
  clip.reframe = { speed };
  return true;
}

/** Puts the clip back to fit the canvas, centred, and forgets the reframe. */
export function clearReframe(clip: Clip): boolean {
  if (!clip.reframe) return false;
  clip.transform.scale = constant(1);
  clip.transform.x = constant(0);
  clip.transform.y = constant(0);
  delete clip.reframe;
  return true;
}
