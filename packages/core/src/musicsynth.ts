/**
 * The music library's instruments, written as plain sample code: each note is made only for its own few seconds, so
 * a whole track takes a moment instead of the minutes a graph of thousands of browser audio nodes needs. Drums,
 * bass, pads, strings, keys, piano, plucks, marimba, lead and bells, a stereo reverb, gentle bus compression, and a
 * level set to -1 dB at the loudest point. Seeded, so a track comes out the same every time.
 */
import { beatSecs, composeMusic, musicLength, type MusicDef, type MusicNote } from './music';

export interface MusicSamples {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
}

const TAU = Math.PI * 2;
/** The average level every track is brought to (about -19 dBFS), unless its peaks stop it sooner. */
export const MUSIC_RMS = 0.112;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Seeded noise in [-1, 1). */
function noiseGen(seed: number): () => number {
  let s = (seed | 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return s / 2147483648;
  };
}

/** PolyBLEP correction that takes the harsh steps out of saw and square waves. */
function blep(t: number, dt: number): number {
  if (t < dt) {
    t /= dt;
    return t + t - t * t - 1;
  }
  if (t > 1 - dt) {
    t = (t - 1) / dt;
    return t * t + t + t + 1;
  }
  return 0;
}

type Wave = 'sine' | 'tri' | 'saw' | 'square';

interface OscOpts {
  wave?: Wave;
  /** Start frequency, and where it slides to (with a time constant). */
  f: number;
  to?: number;
  tau?: number;
  amp: number;
  vib?: { rate: number; depth: number; delay?: number };
}

function osc(buf: Float32Array, sr: number, o: OscOpts): void {
  const wave = o.wave ?? 'sine';
  const slides = o.to !== undefined;
  const slide = slides ? Math.exp(-1 / (sr * (o.tau ?? 0.05))) : 1;
  let gap = slides ? o.f - o.to! : 0;
  const base = o.to ?? o.f;
  const vib = o.vib;
  const vibFrom = vib ? Math.round((vib.delay ?? 0) * sr) : buf.length;
  const amp = o.amp;
  const plain = !slides && !vib;
  const dt0 = base / sr;
  // One loop per wave, so the sample loop has no choice to make; the pitch is worked out per sample only when it moves.
  let ph = 0;
  const step = (i: number): number => {
    let f = base + gap;
    gap *= slide;
    if (i > vibFrom) f *= 1 + vib!.depth * Math.sin((TAU * vib!.rate * i) / sr);
    return f / sr;
  };
  if (wave === 'sine') {
    for (let i = 0; i < buf.length; i++) {
      const dt = plain ? dt0 : step(i);
      buf[i] = buf[i]! + amp * Math.sin(TAU * ph);
      ph += dt;
      if (ph >= 1) ph -= 1;
    }
  } else if (wave === 'tri') {
    for (let i = 0; i < buf.length; i++) {
      const dt = plain ? dt0 : step(i);
      buf[i] = buf[i]! + amp * (4 * Math.abs(ph - 0.5) - 1);
      ph += dt;
      if (ph >= 1) ph -= 1;
    }
  } else if (wave === 'saw') {
    for (let i = 0; i < buf.length; i++) {
      const dt = plain ? dt0 : step(i);
      buf[i] = buf[i]! + amp * (2 * ph - 1 - blep(ph, dt));
      ph += dt;
      if (ph >= 1) ph -= 1;
    }
  } else {
    for (let i = 0; i < buf.length; i++) {
      const dt = plain ? dt0 : step(i);
      buf[i] = buf[i]! + amp * ((ph < 0.5 ? 1 : -1) + blep(ph, dt) - blep((ph + 0.5) % 1, dt));
      ph += dt;
      if (ph >= 1) ph -= 1;
    }
  }
}

function noise(buf: Float32Array, rnd: () => number, amp: number): void {
  for (let i = 0; i < buf.length; i++) buf[i] = buf[i]! + amp * rnd();
}

type FilterKind = 'lowpass' | 'highpass' | 'bandpass';

/** A biquad filter run in place; the cutoff may slide from `f` to `to` with a time constant. */
function filter(buf: Float32Array, sr: number, kind: FilterKind, f: number, q = 0.707, to?: number, tau = 0.1): void {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  let b0 = 0, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
  const coef = (fc: number) => {
    const w = (TAU * Math.min(fc, sr * 0.45)) / sr;
    const c = Math.cos(w);
    const al = Math.sin(w) / (2 * q);
    const a0 = 1 + al;
    if (kind === 'lowpass') (b0 = (1 - c) / 2 / a0), (b1 = (1 - c) / a0), (b2 = b0);
    else if (kind === 'highpass') (b0 = (1 + c) / 2 / a0), (b1 = -(1 + c) / a0), (b2 = b0);
    else (b0 = al / a0), (b1 = 0), (b2 = -al / a0);
    a1 = (-2 * c) / a0;
    a2 = (1 - al) / a0;
  };
  coef(f);
  for (let i = 0; i < buf.length; i++) {
    if (to !== undefined && i % 32 === 0) coef(to + (f - to) * Math.exp(-i / sr / tau));
    const x = buf[i]!;
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    buf[i] = y;
  }
}

/**
 * Shapes a note: a straight rise over `a`, then either an exponential fall (`tau`) or a hold at `sustain`, and a
 * straight fade over `rel` once the note is let go at `d`.
 */
function envelope(buf: Float32Array, sr: number, o: { a: number; tau?: number; sustain?: number; d: number; rel: number }): void {
  const s = o.sustain ?? 1;
  const na = Math.max(1, Math.round(o.a * sr));
  const nd = Math.round(o.d * sr);
  const nr = Math.max(1, o.rel * sr);
  const k = o.tau !== undefined ? Math.exp(-1 / (o.tau * sr)) : 1;
  let fall = 1;
  for (let i = 0; i < buf.length; i++) {
    let g: number;
    if (i < na) g = i / na;
    else if (o.tau !== undefined) {
      g = fall;
      fall *= k;
    } else g = s;
    if (i > nd) g *= Math.max(0, 1 - (i - nd) / nr);
    buf[i] = buf[i]! * g;
  }
}

/** Where a part sits left to right (-1 to 1), and how much of it goes to the reverb. */
const PLACE: Record<MusicNote['part'], { pan: number; rev: number }> = {
  kick: { pan: 0, rev: 0 },
  snare: { pan: 0, rev: 0.18 },
  clap: { pan: 0.08, rev: 0.25 },
  hat: { pan: 0.25, rev: 0.03 },
  openhat: { pan: 0.3, rev: 0.05 },
  shaker: { pan: -0.3, rev: 0.05 },
  crash: { pan: -0.15, rev: 0.2 },
  tom: { pan: 0, rev: 0.3 },
  bass: { pan: 0, rev: 0 },
  sub: { pan: 0, rev: 0 },
  pad: { pan: 0, rev: 0.5 },
  strings: { pan: 0, rev: 0.55 },
  keys: { pan: -0.12, rev: 0.25 },
  piano: { pan: 0, rev: 0.3 },
  pluck: { pan: 0.2, rev: 0.3 },
  marimba: { pan: 0.15, rev: 0.22 },
  lead: { pan: 0, rev: 0.35 },
  bell: { pan: 0.2, rev: 0.5 },
};

/**
 * How much lower a rate each part can be made at: soft, dark parts hold nothing high, so they are made at a half or a
 * quarter of the rate and stretched back, which saves most of the work.
 */
const RATE_DIV: Partial<Record<MusicNote['part'], number>> = { pad: 4, strings: 4, piano: 2, keys: 2, bell: 2, marimba: 2, sub: 4, tom: 2 };

/**
 * Makes one note (mono, at its own start) and where it sits, at the full rate divided by `div`. Extra voices (pads,
 * strings) come back as more parts.
 */
function makeNote(n: MusicNote, d: number, sr: number, rnd: () => number): { buf: Float32Array; pan: number; div: number }[] {
  const div = RATE_DIV[n.part] ?? 1;
  return makeNoteAt(n, d, sr / div, rnd).map((p) => ({ buf: p.buf, pan: p.pan, div }));
}

/** Stretches a buffer made at a lower rate up to `len` samples at k times the rate (straight lines between samples). */
function upsampleInto(x: Float32Array, k: number, out: Float32Array, gain = 1): void {
  for (let i = 0; i < out.length; i++) {
    const p = i / k;
    const j = Math.floor(p);
    if (j >= x.length) break;
    const a = x[j]!;
    const b = x[j + 1] ?? a;
    out[i] = out[i]! + gain * (a + (b - a) * (p - j));
  }
}

function makeNoteAt(n: MusicNote, d: number, sr: number, rnd: () => number): { buf: Float32Array; pan: number }[] {
  const v = n.vel;
  const f = hz(n.midi);
  const mk = (secs: number) => new Float32Array(Math.max(1, Math.ceil(secs * sr)));
  const pan = PLACE[n.part].pan;
  switch (n.part) {
    case 'kick': {
      const b = mk(0.5);
      osc(b, sr, { f: 155, to: 46, tau: 0.035, amp: 0.95 * v });
      envelope(b, sr, { a: 0.002, tau: 0.14, d: 0.45, rel: 0.05 });
      const c = mk(0.02);
      noise(c, rnd, 0.25 * v);
      filter(c, sr, 'highpass', 2500);
      envelope(c, sr, { a: 0.0005, tau: 0.004, d: 0.02, rel: 0.001 });
      for (let i = 0; i < c.length; i++) b[i] = b[i]! + c[i]!;
      return [{ buf: b, pan }];
    }
    case 'snare': {
      const b = mk(0.3);
      noise(b, rnd, 1.1 * v);
      filter(b, sr, 'bandpass', 1900, 0.7);
      envelope(b, sr, { a: 0.001, tau: 0.06, d: 0.28, rel: 0.02 });
      const t = mk(0.15);
      osc(t, sr, { wave: 'tri', f: 210, to: 175, tau: 0.03, amp: 0.4 * v });
      envelope(t, sr, { a: 0.001, tau: 0.04, d: 0.14, rel: 0.01 });
      for (let i = 0; i < t.length; i++) b[i] = b[i]! + t[i]!;
      return [{ buf: b, pan }];
    }
    case 'clap': {
      const b = mk(0.35);
      noise(b, rnd, 1.3 * v);
      filter(b, sr, 'bandpass', 1150, 1.4);
      for (let i = 0; i < b.length; i++) {
        const t = i / sr;
        const burst = t < 0.03 ? (t % 0.01 < 0.002 ? 1 : 0.25) : Math.exp(-(t - 0.03) / 0.08);
        b[i] = b[i]! * burst;
      }
      return [{ buf: b, pan }];
    }
    case 'hat':
    case 'openhat': {
      const open = n.part === 'openhat';
      const b = mk(open ? 0.4 : 0.09);
      noise(b, rnd, (open ? 0.5 : 0.6) * v);
      filter(b, sr, 'highpass', open ? 7000 : 7800, 0.8);
      envelope(b, sr, { a: 0.001, tau: open ? 0.09 : 0.018, d: open ? 0.38 : 0.08, rel: 0.01 });
      return [{ buf: b, pan }];
    }
    case 'shaker': {
      const b = mk(0.1);
      noise(b, rnd, 0.7 * v);
      filter(b, sr, 'bandpass', 5800, 1.1);
      envelope(b, sr, { a: 0.012, tau: 0.025, d: 0.09, rel: 0.01 });
      return [{ buf: b, pan }];
    }
    case 'crash': {
      const b = mk(2.2);
      noise(b, rnd, 0.32 * v);
      filter(b, sr, 'highpass', 4200, 0.7);
      envelope(b, sr, { a: 0.002, tau: 0.55, d: 2.1, rel: 0.1 });
      return [{ buf: b, pan }];
    }
    case 'tom': {
      const b = mk(0.6);
      osc(b, sr, { f: f * 1.25, to: f * 0.85, tau: 0.1, amp: 0.7 * v });
      envelope(b, sr, { a: 0.002, tau: 0.16, d: 0.55, rel: 0.05 });
      return [{ buf: b, pan }];
    }
    case 'bass': {
      const b = mk(d + 0.08);
      osc(b, sr, { wave: 'saw', f, amp: 0.34 * v });
      filter(b, sr, 'lowpass', 1300, 2, 320, 0.08);
      osc(b, sr, { f, amp: 0.3 * v });
      envelope(b, sr, { a: 0.006, sustain: 0.85, d, rel: 0.07 });
      return [{ buf: b, pan }];
    }
    case 'sub': {
      const b = mk(d + 0.2);
      osc(b, sr, { f, amp: 0.42 * v });
      osc(b, sr, { wave: 'tri', f: f * 2, amp: 0.05 * v });
      envelope(b, sr, { a: 0.03, sustain: 0.9, d, rel: 0.18 });
      return [{ buf: b, pan }];
    }
    case 'pad':
    case 'strings': {
      const str = n.part === 'strings';
      const out: { buf: Float32Array; pan: number }[] = [];
      const cents = str ? [-11, 0, 11] : [-8, 8];
      for (const c of cents) {
        const b = mk(d + (str ? 0.9 : 0.7));
        osc(b, sr, { wave: 'saw', f: f * 2 ** (c / 1200), amp: (str ? 0.045 : 0.06) * v, vib: str ? { rate: 5.2, depth: 0.003, delay: 0.25 } : undefined });
        filter(b, sr, 'lowpass', str ? 2300 : 1500, 0.6);
        envelope(b, sr, { a: Math.min(str ? 0.6 : 0.45, d * 0.35), sustain: 0.85, d, rel: str ? 0.85 : 0.65 });
        out.push({ buf: b, pan: c / (str ? 22 : 23) });
      }
      return out;
    }
    case 'keys': {
      const b = mk(Math.min(d + 0.25, 4.5));
      osc(b, sr, { f, amp: 0.2 * v });
      const h = mk(Math.min(d + 0.25, 1));
      osc(h, sr, { f: f * 2, amp: 0.06 * v });
      envelope(h, sr, { a: 0.003, tau: 0.15, d, rel: 0.2 });
      envelope(b, sr, { a: 0.004, tau: 1.1, d, rel: 0.2 });
      for (let i = 0; i < Math.min(b.length, h.length); i++) b[i] = b[i]! + h[i]!;
      return [{ buf: b, pan }];
    }
    case 'piano': {
      const tau = Math.max(0.5, 1.8 - (n.midi - 48) * 0.03);
      const b = mk(Math.min(d + 0.3, tau * 4.5));
      osc(b, sr, { wave: 'tri', f, amp: 0.22 * v });
      filter(b, sr, 'lowpass', 4200, 0.707, 1400, tau);
      envelope(b, sr, { a: 0.003, tau, d, rel: 0.25 });
      const h = mk(Math.min(d + 0.3, tau * 2.5));
      osc(h, sr, { f: f * 2, amp: 0.07 * v });
      envelope(h, sr, { a: 0.003, tau: tau / 2, d, rel: 0.25 });
      for (let i = 0; i < Math.min(b.length, h.length); i++) b[i] = b[i]! + h[i]!;
      return [{ buf: b, pan }];
    }
    case 'pluck': {
      const b = mk(Math.min(d + 0.25, 2));
      osc(b, sr, { wave: 'saw', f, amp: 0.16 * v });
      filter(b, sr, 'lowpass', 4200, 1.2, 450, 0.06);
      envelope(b, sr, { a: 0.003, tau: 0.28, d, rel: 0.2 });
      return [{ buf: b, pan }];
    }
    case 'marimba': {
      const b = mk(Math.min(d, 0.6) + 0.15);
      osc(b, sr, { f, amp: 0.32 * v });
      envelope(b, sr, { a: 0.002, tau: 0.22, d: b.length / sr, rel: 0.01 });
      const h = mk(0.15);
      osc(h, sr, { f: f * 4, amp: 0.06 * v });
      envelope(h, sr, { a: 0.001, tau: 0.03, d: 0.15, rel: 0.01 });
      for (let i = 0; i < Math.min(b.length, h.length); i++) b[i] = b[i]! + h[i]!;
      return [{ buf: b, pan }];
    }
    case 'lead': {
      const b = mk(d + 0.15);
      const vib = d > 0.4 ? { rate: 5.5, depth: 0.004, delay: 0.2 } : undefined;
      osc(b, sr, { wave: 'square', f, amp: 0.07 * v, vib });
      osc(b, sr, { wave: 'saw', f: f * 1.004, amp: 0.05 * v, vib });
      filter(b, sr, 'lowpass', 2600, 0.7);
      envelope(b, sr, { a: 0.02, sustain: 0.85, d, rel: 0.12 });
      return [{ buf: b, pan }];
    }
    case 'bell': {
      const b = mk(Math.min(d + 1.2, 3.2));
      osc(b, sr, { f, amp: 0.16 * v });
      envelope(b, sr, { a: 0.002, tau: 0.6, d: b.length / sr, rel: 0.01 });
      const h = mk(0.8);
      osc(h, sr, { f: f * 2.76, amp: 0.05 * v });
      envelope(h, sr, { a: 0.002, tau: 0.2, d: 0.8, rel: 0.01 });
      for (let i = 0; i < Math.min(b.length, h.length); i++) b[i] = b[i]! + h[i]!;
      return [{ buf: b, pan }];
    }
  }
}

/** A small stereo room (eight combs and four all-passes a side), run over the reverb send. */
function reverb(inL: Float32Array, inR: Float32Array, sr: number, outL: Float32Array, outR: Float32Array, wet: number): void {
  const k = sr / 44100;
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
  const alls = [556, 441, 341, 225];
  const side = (inp: Float32Array, out: Float32Array, spread: number) => {
    const cb = combs.map((c) => new Float32Array(Math.round((c + spread) * k)));
    const cp = combs.map(() => 0);
    const cs = combs.map(() => 0);
    const ab = alls.map((a) => new Float32Array(Math.round((a + spread) * k)));
    const ap = alls.map(() => 0);
    const fb = 0.84;
    const damp = 0.25;
    for (let i = 0; i < inp.length; i++) {
      const x = inp[i]! * 0.015;
      let y = 0;
      for (let c = 0; c < cb.length; c++) {
        const buf = cb[c]!;
        const p = cp[c]!;
        const o = buf[p]!;
        cs[c] = o * (1 - damp) + cs[c]! * damp;
        buf[p] = x + cs[c]! * fb;
        cp[c] = p + 1 === buf.length ? 0 : p + 1;
        y += o;
      }
      for (let a = 0; a < ab.length; a++) {
        const buf = ab[a]!;
        const p = ap[a]!;
        const o = buf[p]!;
        buf[p] = y + o * 0.5;
        ap[a] = p + 1 === buf.length ? 0 : p + 1;
        y = o - y;
      }
      out[i] = out[i]! + y * wet;
    }
  };
  side(inL, outL, 0);
  side(inR, outR, 23);
}

/** Gentle compression on the mix (both sides share one gain), then every track set to the same loudness, never past -1 dB. */
function master(L: Float32Array, R: Float32Array, sr: number): void {
  let peak = 0;
  for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]!), Math.abs(R[i]!));
  const pre = peak > 0 ? 1 / peak : 1;
  const thr = -14, ratio = 2.5, knee = 10;
  const att = Math.exp(-1 / (0.01 * sr));
  const rel = Math.exp(-1 / (0.2 * sr));
  let env = 0;
  peak = 0;
  for (let i = 0; i < L.length; i++) {
    const l = L[i]! * pre, r = R[i]! * pre;
    const x = Math.max(Math.abs(l), Math.abs(r));
    env = x > env ? att * env + (1 - att) * x : rel * env + (1 - rel) * x;
    const dB = env > 1e-6 ? 20 * Math.log10(env) : -120;
    const over = dB - thr;
    const red = over <= -knee / 2 ? 0 : over >= knee / 2 ? -(1 - 1 / ratio) * over : (-(1 - 1 / ratio) * (over + knee / 2) ** 2) / (2 * knee);
    const g = Math.pow(10, red / 20);
    L[i] = l * g;
    R[i] = r * g;
    peak = Math.max(peak, Math.abs(L[i]!), Math.abs(R[i]!));
  }
  // Aim every track at the same average level; a few hard drum hits that would then go past -1 dB are turned down
  // on their own by a limiter that sees them coming, so they never clip and the rest keeps its level.
  let sum = 0;
  for (let i = 0; i < L.length; i++) sum += L[i]! * L[i]! + R[i]! * R[i]!;
  const rms = Math.sqrt(sum / (2 * L.length));
  const k = Math.min(peak > 0 ? 3.5 / peak : 1, rms > 0 ? MUSIC_RMS / rms : 1);
  const ceil = 0.89;
  const g = new Float32Array(L.length);
  for (let i = 0; i < L.length; i++) {
    const x = Math.max(Math.abs(L[i]!), Math.abs(R[i]!)) * k;
    g[i] = x > ceil ? ceil / x : 1;
  }
  const down = 1 / Math.max(1, Math.round(0.004 * sr));
  for (let i = L.length - 2; i >= 0; i--) g[i] = Math.min(g[i]!, g[i + 1]! + down);
  const up = 1 / Math.max(1, Math.round(0.12 * sr));
  for (let i = 1; i < L.length; i++) g[i] = Math.min(g[i]!, g[i - 1]! + up);
  const fade = Math.min(L.length, Math.floor(sr * 0.5));
  for (let i = 0; i < L.length; i++) {
    const f = i >= L.length - fade ? (L.length - 1 - i) / fade : 1;
    L[i] = Math.max(-ceil, Math.min(ceil, L[i]! * k * g[i]!)) * f;
    R[i] = Math.max(-ceil, Math.min(ceil, R[i]! * k * g[i]!)) * f;
  }
}

/**
 * Renders a track step by step: yields now and then (so a page can stay responsive) and returns the samples at the
 * end. Use `renderMusicSamples` to run it in one go.
 */
export function* renderMusicSteps(def: MusicDef, sr: number): Generator<number, MusicSamples> {
  const n = Math.ceil(musicLength(def) * sr);
  // Parts are mixed at the rate they were made at (full, half or a quarter) and stretched up once at the end.
  const bus = new Map<number, { L: Float32Array; R: Float32Array; sL: Float32Array; sR: Float32Array }>();
  const busFor = (div: number) => {
    let b = bus.get(div);
    if (!b) {
      const m = Math.ceil(n / div) + 1;
      b = { L: new Float32Array(m), R: new Float32Array(m), sL: new Float32Array(m), sR: new Float32Array(m) };
      bus.set(div, b);
    }
    return b;
  };
  const rnd = noiseGen(def.seed * 7919);
  const spb = beatSecs(def);
  const notes = composeMusic(def);
  for (let k = 0; k < notes.length; k++) {
    const note = notes[k]!;
    const rev = PLACE[note.part].rev;
    for (const { buf, pan, div } of makeNote(note, note.len * spb, sr, rnd)) {
      const B = busFor(div);
      const start = Math.round((note.at * spb * sr) / div);
      const gl = Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
      const gr = Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
      const end = Math.min(B.L.length, start + buf.length);
      const { L: bl, R: br, sL: bsl, sR: bsr } = B;
      for (let i = start; i < end; i++) {
        const x = buf[i - start]!;
        bl[i] = bl[i]! + x * gl;
        br[i] = br[i]! + x * gr;
      }
      if (rev) {
        const rl = gl * rev, rr = gr * rev;
        for (let i = start; i < end; i++) {
          const x = buf[i - start]!;
          bsl[i] = bsl[i]! + x * rl;
          bsr[i] = bsr[i]! + x * rr;
        }
      }
    }
    if (k % 40 === 39) yield (k + 1) / notes.length;
  }
  const L = new Float32Array(n), R = new Float32Array(n);
  // The room is worked out at half the rate (its sound is soft and dark) and stretched back.
  const hn = Math.ceil(n / 2);
  const hl = new Float32Array(hn), hr = new Float32Array(hn);
  for (const [div, B] of bus) {
    if (div === 1) {
      L.set(B.L.subarray(0, n));
      R.set(B.R.subarray(0, n));
      for (let i = 0; i < hn; i++) {
        hl[i] = hl[i]! + (B.sL[2 * i]! + (B.sL[2 * i + 1] ?? 0)) / 2;
        hr[i] = hr[i]! + (B.sR[2 * i]! + (B.sR[2 * i + 1] ?? 0)) / 2;
      }
    } else {
      upsampleInto(B.L, div, L);
      upsampleInto(B.R, div, R);
      if (div === 2) {
        for (let i = 0; i < hn; i++) {
          hl[i] = hl[i]! + B.sL[i]!;
          hr[i] = hr[i]! + B.sR[i]!;
        }
      } else {
        upsampleInto(B.sL, div / 2, hl);
        upsampleInto(B.sR, div / 2, hr);
      }
    }
  }
  const wl = new Float32Array(hn), wr = new Float32Array(hn);
  reverb(hl, hr, sr / 2, wl, wr, 1);
  for (let i = 0; i < n; i++) {
    const j = i >> 1;
    const a = i & 1 ? 0.5 : 1;
    L[i] = L[i]! + wl[j]! * a + (wl[j + 1] ?? 0) * (1 - a);
    R[i] = R[i]! + wr[j]! * a + (wr[j + 1] ?? 0) * (1 - a);
  }
  yield 1;
  master(L, R, sr);
  return { left: L, right: R, sampleRate: sr };
}

export function renderMusicSamples(def: MusicDef, sr: number): MusicSamples {
  const g = renderMusicSteps(def, sr);
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}
