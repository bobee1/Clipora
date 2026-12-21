import { beatHitAnim } from './beathits';
import type { AnimRef, Clip } from './types';

/** How an animation changes a clip at one moment. Neutral values leave the clip as it is. */
export interface AnimState {
  /** Offset as a share of the canvas width and height, like the clip's own position. */
  dx: number;
  dy: number;
  scale: number;
  /** Degrees, added to the clip's rotation. */
  rotation: number;
  opacity: number;
  /** Blur radius in project pixels. */
  blur: number;
  /** Share of the clip shown, from the left edge. */
  wipe: number;
  /** Share of the letters shown, for text. */
  reveal: number;
}

export const NEUTRAL: Readonly<AnimState> = Object.freeze({ dx: 0, dy: 0, scale: 1, rotation: 0, opacity: 1, blur: 0, wipe: 1, reveal: 1 });

export type AnimKind = 'in' | 'out' | 'combo' | 'loop';

export interface AnimDef {
  id: string;
  name: string;
  kind: AnimKind;
  /** Only offered for text. */
  textOnly?: boolean;
  /** State at progress p, 0 to 1 through the animation (for a loop, through one cycle). */
  at: (p: number) => Partial<AnimState>;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const easeOutCubic = (p: number) => 1 - Math.pow(1 - p, 3);
export const easeInCubic = (p: number) => p * p * p;
const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const easeOutBack = (p: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
};
const easeOutBounce = (p: number) => {
  const n = 7.5625;
  const d = 2.75;
  if (p < 1 / d) return n * p * p;
  if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
  if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
  return n * (p -= 2.625 / d) * p + 0.984375;
};
const TAU = Math.PI * 2;

/** Ways of being "gone": g is 0 when the clip is in place and 1 when it has fully left. */
const gone = {
  fade: (g: number) => ({ opacity: 1 - g }),
  small: (g: number) => ({ scale: 1 - 0.6 * g, opacity: 1 - g }),
  big: (g: number) => ({ scale: 1 + 0.6 * g, opacity: 1 - g }),
  left: (g: number) => ({ dx: -g }),
  right: (g: number) => ({ dx: g }),
  up: (g: number) => ({ dy: -g }),
  down: (g: number) => ({ dy: g }),
  spin: (g: number) => ({ rotation: -360 * g, scale: 1 - 0.8 * g, opacity: 1 - g }),
  blur: (g: number) => ({ blur: 40 * g, opacity: 1 - 0.9 * g }),
  wipe: (g: number) => ({ wipe: 1 - g }),
};

const bounceIn = (p: number) => ({ scale: Math.max(0, easeOutBack(p)), opacity: clamp01(p * 3) });
const dropIn = (p: number) => ({ dy: -0.35 * (1 - easeOutBounce(p)), opacity: clamp01(p * 4) });
const swingIn = (p: number) => ({ rotation: 35 * (1 - p) * Math.cos(p * 2.5 * Math.PI), opacity: clamp01(p * 4) });

const IN = (id: string, name: string, f: (g: number) => Partial<AnimState>, textOnly = false): AnimDef => ({
  id,
  name,
  kind: 'in',
  textOnly,
  at: (p) => f(1 - easeOutCubic(clamp01(p))),
});
const OUT = (id: string, name: string, f: (g: number) => Partial<AnimState>, textOnly = false): AnimDef => ({
  id,
  name,
  kind: 'out',
  textOnly,
  at: (p) => f(easeInCubic(clamp01(p))),
});

/** Every preset, in the order the panel shows them. */
export const ANIMATIONS: AnimDef[] = [
  IN('fade-in', 'Fade in', gone.fade),
  IN('zoom-in', 'Zoom in', gone.small),
  IN('zoom-out', 'Zoom out', gone.big),
  IN('slide-left', 'Slide left', gone.right),
  IN('slide-right', 'Slide right', gone.left),
  IN('slide-up', 'Slide up', gone.down),
  IN('slide-down', 'Slide down', gone.up),
  IN('rotate', 'Rotate', gone.spin),
  IN('blur-in', 'Blur', gone.blur),
  IN('wipe-in', 'Wipe', gone.wipe),
  { id: 'bounce-in', name: 'Bounce', kind: 'in', at: (p) => bounceIn(clamp01(p)) },
  { id: 'drop-in', name: 'Drop', kind: 'in', at: (p) => dropIn(clamp01(p)) },
  { id: 'swing-in', name: 'Swing', kind: 'in', at: (p) => swingIn(clamp01(p)) },
  { id: 'type-in', name: 'Typewriter', kind: 'in', textOnly: true, at: (p) => ({ reveal: clamp01(p) }) },

  OUT('fade-out', 'Fade out', gone.fade),
  OUT('zoom-in-out', 'Zoom in', gone.big),
  OUT('zoom-out-out', 'Zoom out', gone.small),
  OUT('slide-left-out', 'Slide left', gone.left),
  OUT('slide-right-out', 'Slide right', gone.right),
  OUT('slide-up-out', 'Slide up', gone.up),
  OUT('slide-down-out', 'Slide down', gone.down),
  OUT('rotate-out', 'Rotate', gone.spin),
  OUT('blur-out', 'Blur', gone.blur),
  OUT('wipe-out', 'Wipe', gone.wipe),
  { id: 'bounce-out', name: 'Bounce', kind: 'out', at: (p) => bounceIn(1 - clamp01(p)) },
  { id: 'sink-out', name: 'Sink', kind: 'out', at: (p) => ({ dy: 0.35 * easeInCubic(clamp01(p)), opacity: 1 - easeInCubic(clamp01(p)) }) },
  { id: 'type-out', name: 'Erase', kind: 'out', textOnly: true, at: (p) => ({ reveal: 1 - clamp01(p) }) },

  { id: 'ken-burns', name: 'Slow zoom', kind: 'combo', at: (p) => ({ scale: 1 + 0.2 * easeInOut(clamp01(p)) }) },
  { id: 'zoom-in-out-combo', name: 'Zoom in and out', kind: 'combo', at: (p) => ({ scale: 1 + 0.18 * Math.sin(Math.PI * clamp01(p)) }) },
  { id: 'drift', name: 'Drift', kind: 'combo', at: (p) => ({ dx: 0.06 - 0.12 * easeInOut(clamp01(p)), scale: 1.12 }) },
  { id: 'rock', name: 'Rock', kind: 'combo', at: (p) => ({ rotation: 6 * Math.sin(TAU * 2 * clamp01(p)) }) },
  {
    id: 'spin-combo',
    name: 'Spin in and out',
    kind: 'combo',
    at: (p) => (p < 0.25 ? gone.spin(1 - easeOutCubic(p / 0.25)) : p > 0.75 ? gone.spin(easeInCubic((p - 0.75) / 0.25)) : {}),
  },
  {
    id: 'pop-fade',
    name: 'Pop and fade',
    kind: 'combo',
    at: (p) => (p < 0.2 ? bounceIn(p / 0.2) : p > 0.8 ? gone.fade(easeInCubic((p - 0.8) / 0.2)) : {}),
  },
  {
    id: 'slide-through',
    name: 'Slide through',
    kind: 'combo',
    at: (p) => (p < 0.25 ? gone.right(1 - easeOutCubic(p / 0.25)) : p > 0.75 ? gone.left(easeInCubic((p - 0.75) / 0.25)) : {}),
  },

  { id: 'pulse', name: 'Pulse', kind: 'loop', textOnly: true, at: (p) => ({ scale: 1 + 0.08 * Math.sin(TAU * p) }) },
  { id: 'float', name: 'Float', kind: 'loop', textOnly: true, at: (p) => ({ dy: 0.02 * Math.sin(TAU * p) }) },
  { id: 'shake', name: 'Shake', kind: 'loop', textOnly: true, at: (p) => ({ dx: 0.008 * Math.sin(TAU * 4 * p) }) },
  { id: 'sway', name: 'Sway', kind: 'loop', textOnly: true, at: (p) => ({ rotation: 8 * Math.sin(TAU * p) }) },
  {
    id: 'heartbeat',
    name: 'Heartbeat',
    kind: 'loop',
    textOnly: true,
    at: (p) => {
      const bump = (x: number) => Math.sin(Math.PI * x);
      const h = p < 0.15 ? bump(p / 0.15) : p >= 0.2 && p < 0.35 ? 0.7 * bump((p - 0.2) / 0.15) : 0;
      return { scale: 1 + 0.12 * h };
    },
  },
  { id: 'flicker', name: 'Flicker', kind: 'loop', textOnly: true, at: (p) => ({ opacity: 0.55 + 0.45 * Math.abs(Math.cos(TAU * p)) }) },
  { id: 'blink', name: 'Blink', kind: 'loop', textOnly: true, at: (p) => ({ opacity: p % 1 < 0.5 ? 1 : 0.15 }) },
  { id: 'spin-loop', name: 'Spin', kind: 'loop', textOnly: true, at: (p) => ({ rotation: 360 * p }) },
];

const BY_ID = new Map(ANIMATIONS.map((a) => [a.id, a]));
export const animById = (id: string): AnimDef | undefined => BY_ID.get(id);

/** Presets that can go in one slot for a kind of clip. */
export function animationsFor(kind: AnimKind, clipKind: Clip['kind']): AnimDef[] {
  // Loops suit text and stickers; the other text-only ones (typewriter, erase) need letters.
  const ok = (a: AnimDef) => !a.textOnly || clipKind === 'text' || (a.kind === 'loop' && clipKind === 'sticker');
  return ANIMATIONS.filter((a) => a.kind === kind && ok(a));
}

export const DEFAULT_ANIM_SECONDS: Record<AnimKind, number> = { in: 0.5, out: 0.5, combo: 0, loop: 1 };

/** Joins two states the way they stack: moves add, sizes and opacity multiply, reveals take the smaller. */
export function combineAnim(a: AnimState, b: Partial<AnimState>): AnimState {
  return {
    dx: a.dx + (b.dx ?? 0),
    dy: a.dy + (b.dy ?? 0),
    scale: a.scale * (b.scale ?? 1),
    rotation: a.rotation + (b.rotation ?? 0),
    opacity: a.opacity * (b.opacity ?? 1),
    blur: a.blur + (b.blur ?? 0),
    wipe: Math.min(a.wipe, b.wipe ?? 1),
    reveal: Math.min(a.reveal, b.reveal ?? 1),
  };
}

/**
 * How long in and out really run on a clip: as chosen, but shrunk together when they would overlap.
 */
export function inOutSeconds(c: Clip): { in: number; out: number } {
  const a = c.anim;
  if (!a || a.combo) return { in: 0, out: 0 };
  let i = a.in && animById(a.in.id) ? Math.max(0, a.in.duration) : 0;
  let o = a.out && animById(a.out.id) ? Math.max(0, a.out.duration) : 0;
  const total = i + o;
  if (total > c.duration && total > 0) {
    const k = c.duration / total;
    i *= k;
    o *= k;
  }
  return { in: i, out: o };
}

/** The animation state of a clip at clip-local time lt (seconds from the clip's start). */
export function animAt(c: Clip, lt: number): AnimState {
  const a = c.anim;
  let s: AnimState = { ...NEUTRAL };
  if (!a) return withBeatHits(c, lt, s);
  const d = c.duration;
  if (a.combo) {
    const def = animById(a.combo.id);
    if (def && d > 0) s = combineAnim(s, def.at(clamp01(lt / d)));
  } else {
    const io = inOutSeconds(c);
    const inDef = a.in && animById(a.in.id);
    const outDef = a.out && animById(a.out.id);
    if (inDef && io.in > 0 && lt < io.in) s = combineAnim(s, inDef.at(lt / io.in));
    if (outDef && io.out > 0 && lt > d - io.out) s = combineAnim(s, outDef.at((lt - (d - io.out)) / io.out));
  }
  if (a.loop && (c.kind === 'text' || c.kind === 'sticker')) {
    const def = animById(a.loop.id);
    const period = Math.max(0.1, a.loop.duration);
    if (def) s = combineAnim(s, def.at((((lt % period) + period) % period) / period));
  }
  return withBeatHits(c, lt, s);
}

/** Adds a clip's beat zoom and shake. */
function withBeatHits(c: Clip, lt: number, s: AnimState): AnimState {
  const h = c.beatHits ? beatHitAnim(c, lt) : null;
  return h ? combineAnim(s, h) : s;
}

/** Sets or clears one slot. A combo clears in and out, and in or out clears a combo, the way the panel works. */
export function setAnimation(c: Clip, kind: AnimKind, ref: AnimRef | null): void {
  const a: NonNullable<Clip['anim']> = { ...(c.anim ?? {}) };
  if (ref) {
    a[kind] = { ...ref };
    if (kind === 'combo') {
      delete a.in;
      delete a.out;
    }
    if (kind === 'in' || kind === 'out') delete a.combo;
  } else {
    delete a[kind];
  }
  if (Object.keys(a).length) c.anim = a;
  else delete c.anim;
}
