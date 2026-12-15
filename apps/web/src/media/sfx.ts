/**
 * The sound effects library. Every sound is made here in code with the browser's own audio nodes, rendered
 * offline, so nothing is downloaded and there is no licence to track.
 */
import { SAMPLE_RATE } from './library';

export const SFX_CATEGORIES = ['Transitions', 'Interface', 'Comedy', 'Magic', 'Nature', 'Moments'] as const;
export type SfxCategory = (typeof SFX_CATEGORIES)[number];

export interface SfxDef {
  id: string;
  name: string;
  category: SfxCategory;
  tags: string;
  /** Length in seconds. */
  duration: number;
  build: (s: Synth) => void;
}

type Pts = [number, number][];

/** A small helper around an OfflineAudioContext, with a master bus and a shared reverb. */
export class Synth {
  readonly ac: OfflineAudioContext;
  readonly out: GainNode;
  readonly rev: ConvolverNode;
  private white: AudioBuffer;
  private seed: number;

  constructor(ac: OfflineAudioContext, seed: number) {
    this.ac = ac;
    this.seed = seed || 1;
    this.out = ac.createGain();
    this.out.connect(ac.destination);
    this.rev = ac.createConvolver();
    this.rev.buffer = this.impulse(1.8);
    const wet = ac.createGain();
    wet.gain.value = 0.7;
    this.rev.connect(wet).connect(this.out);
    this.white = ac.createBuffer(2, SAMPLE_RATE * 2, SAMPLE_RATE);
    for (let ch = 0; ch < 2; ch++) {
      const d = this.white.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = this.rnd() * 2 - 1;
    }
  }

  /** A seeded random number in [0, 1), so a sound is the same every time. */
  rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }

  range(a: number, b: number): number {
    return a + (b - a) * this.rnd();
  }

  private impulse(secs: number): AudioBuffer {
    const n = Math.floor(secs * SAMPLE_RATE);
    const b = this.ac.createBuffer(2, n, SAMPLE_RATE);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < n; i++) d[i] = (this.rnd() * 2 - 1) * Math.pow(1 - i / n, 3) * 0.5;
    }
    return b;
  }

  /** Sets a parameter along points: linear ramps, or exponential ones for frequencies. */
  curve(p: AudioParam, pts: Pts, exp = false): void {
    p.setValueAtTime(pts[0]![1], pts[0]![0]);
    for (const [t, v] of pts.slice(1)) {
      if (exp) p.exponentialRampToValueAtTime(Math.max(1e-4, v), t);
      else p.linearRampToValueAtTime(v, t);
    }
  }

  /** A gain stage with an attack and an exponential fall, or a shape of its own. */
  private amp(o: { t0: number; a?: number; tau?: number; vol?: number; gain?: Pts; pan?: number | Pts; rev?: number; dry?: number }): GainNode {
    const g = this.ac.createGain();
    if (o.gain) this.curve(g.gain, o.gain);
    else {
      const a = o.a ?? 0.005;
      g.gain.setValueAtTime(0, o.t0);
      g.gain.linearRampToValueAtTime(o.vol ?? 0.5, o.t0 + a);
      g.gain.setTargetAtTime(0, o.t0 + a, o.tau ?? 0.1);
    }
    const p = this.ac.createStereoPanner();
    if (typeof o.pan === 'number') p.pan.value = o.pan;
    else if (o.pan) this.curve(p.pan, o.pan);
    g.connect(p);
    const dry = this.ac.createGain();
    dry.gain.value = o.dry ?? 1;
    p.connect(dry).connect(this.out);
    if (o.rev) {
      const send = this.ac.createGain();
      send.gain.value = o.rev;
      p.connect(send).connect(this.rev);
    }
    return g;
  }

  /** An oscillator note. `f` is a frequency or a path of frequencies. */
  tone(o: {
    type?: OscillatorType;
    f: number | Pts;
    t0: number;
    dur: number;
    a?: number;
    tau?: number;
    vol?: number;
    gain?: Pts;
    pan?: number | Pts;
    rev?: number;
    dry?: number;
    vibrato?: { rate: number; depth: number };
    lowpass?: number | Pts;
    q?: number;
  }): void {
    const osc = this.ac.createOscillator();
    osc.type = o.type ?? 'sine';
    if (typeof o.f === 'number') osc.frequency.value = o.f;
    else this.curve(osc.frequency, o.f, true);
    if (o.vibrato) {
      const lfo = this.ac.createOscillator();
      lfo.frequency.value = o.vibrato.rate;
      const depth = this.ac.createGain();
      depth.gain.value = o.vibrato.depth;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(o.t0);
      lfo.stop(o.t0 + o.dur);
    }
    const g = this.amp(o);
    if (o.lowpass !== undefined) {
      const f = this.ac.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = o.q ?? 1;
      if (typeof o.lowpass === 'number') f.frequency.value = o.lowpass;
      else this.curve(f.frequency, o.lowpass, true);
      osc.connect(f).connect(g);
    } else osc.connect(g);
    osc.start(o.t0);
    osc.stop(o.t0 + o.dur);
  }

  /** Filtered noise. `f` is the filter's frequency, fixed or along a path. */
  noise(o: {
    t0: number;
    dur: number;
    filter?: BiquadFilterType;
    f?: number | Pts;
    q?: number;
    a?: number;
    tau?: number;
    vol?: number;
    gain?: Pts;
    pan?: number | Pts;
    rev?: number;
    dry?: number;
    rate?: number;
  }): void {
    const src = this.ac.createBufferSource();
    src.buffer = this.white;
    src.loop = true;
    src.playbackRate.value = o.rate ?? 1;
    const g = this.amp(o);
    if (o.filter) {
      const f = this.ac.createBiquadFilter();
      f.type = o.filter;
      f.Q.value = o.q ?? 1;
      if (typeof o.f === 'number') f.frequency.value = o.f;
      else if (o.f) this.curve(f.frequency, o.f, true);
      src.connect(f).connect(g);
    } else src.connect(g);
    src.start(o.t0, this.range(0, 1.5));
    src.stop(o.t0 + o.dur);
  }

  /** A slow random wave of `n` points between lo and hi over [t0, t1], for gusts and swells. */
  wander(t0: number, t1: number, n: number, lo: number, hi: number): Pts {
    const pts: Pts = [];
    for (let i = 0; i <= n; i++) pts.push([t0 + ((t1 - t0) * i) / n, this.range(lo, hi)]);
    return pts;
  }
}

const note = (semi: number) => 440 * 2 ** (semi / 12);

// ---------- the sounds ----------

const snare = (s: Synth, t: number, vol = 0.5) => {
  s.noise({ t0: t, dur: 0.25, filter: 'bandpass', f: 2400, q: 0.7, vol, tau: 0.05 });
  s.tone({ type: 'triangle', f: [[t, 240], [t + 0.05, 170]], t0: t, dur: 0.15, vol: vol * 0.8, tau: 0.03 });
};

/** One hand clap: three quick bursts in a single noise voice. */
const clap = (s: Synth, t: number, vol: number, pan: number) => {
  const v = vol;
  s.noise({
    t0: t,
    dur: 0.09,
    filter: 'bandpass',
    f: s.range(900, 2200),
    q: 1.4,
    pan,
    gain: [[t, 0], [t + 0.001, v * 0.6], [t + 0.007, v * 0.05], [t + 0.009, v * 0.6], [t + 0.015, v * 0.05], [t + 0.017, v], [t + 0.04, v * 0.25], [t + 0.088, 0]],
  });
};

const bell = (s: Synth, t: number, f: number, vol: number, tau = 0.8, rev = 0.25) => {
  s.tone({ f, t0: t, dur: tau * 5, vol, tau, rev });
  s.tone({ f: f * 2.76, t0: t, dur: tau * 3, vol: vol * 0.3, tau: tau * 0.4, rev });
  s.tone({ f: f * 5.4, t0: t, dur: tau * 2, vol: vol * 0.12, tau: tau * 0.2, rev });
};

export const SFX: SfxDef[] = [
  // Transitions
  {
    id: 'whoosh',
    name: 'Whoosh',
    category: 'Transitions',
    tags: 'swish air pass fast move transition',
    duration: 1.1,
    build: (s) => {
      s.noise({ t0: 0, dur: 1.1, filter: 'bandpass', f: [[0, 250], [0.45, 2600], [1.05, 500]], q: 1.6, gain: [[0, 0], [0.42, 0.9], [1.05, 0]], pan: [[0, -0.7], [1.05, 0.7]] });
      s.noise({ t0: 0, dur: 1.1, filter: 'lowpass', f: [[0, 200], [0.45, 900], [1.05, 200]], gain: [[0, 0], [0.45, 0.35], [1.05, 0]] });
    },
  },
  {
    id: 'swoosh',
    name: 'Swoosh',
    category: 'Transitions',
    tags: 'swish quick short whip pan transition',
    duration: 0.45,
    build: (s) => {
      s.noise({ t0: 0, dur: 0.45, filter: 'bandpass', f: [[0, 900], [0.16, 5200], [0.42, 1500]], q: 1.2, gain: [[0, 0], [0.15, 1], [0.42, 0]], pan: [[0, 0.6], [0.42, -0.6]] });
    },
  },
  {
    id: 'riser',
    name: 'Riser',
    category: 'Transitions',
    tags: 'build up tension rise sweep intro drop',
    duration: 3,
    build: (s) => {
      s.noise({ t0: 0, dur: 3, filter: 'bandpass', f: [[0, 300], [2.95, 9000]], q: 2, gain: [[0, 0], [2.9, 0.7], [3, 0]], rev: 0.3 });
      for (const d of [0, 7, 12]) s.tone({ type: 'sawtooth', f: [[0, 110 * 2 ** (d / 12)], [2.95, 880 * 2 ** (d / 12)]], t0: 0, dur: 3, gain: [[0, 0], [2.9, 0.12], [3, 0]], lowpass: [[0, 400], [2.95, 6000]], rev: 0.3 });
    },
  },
  {
    id: 'downlifter',
    name: 'Downlifter',
    category: 'Transitions',
    tags: 'fall down sweep after drop release',
    duration: 2.5,
    build: (s) => {
      s.noise({ t0: 0, dur: 2.5, filter: 'bandpass', f: [[0, 7000], [2.4, 250]], q: 2, gain: [[0, 0.7], [2.45, 0]], rev: 0.4 });
      s.tone({ type: 'sawtooth', f: [[0, 700], [2.4, 70]], t0: 0, dur: 2.5, gain: [[0, 0.14], [2.45, 0]], lowpass: [[0, 5000], [2.4, 300]], rev: 0.3 });
    },
  },
  {
    id: 'impact',
    name: 'Impact',
    category: 'Transitions',
    tags: 'hit punch slam cut beat trailer',
    duration: 1.8,
    build: (s) => {
      s.tone({ f: [[0, 120], [0.25, 42]], t0: 0, dur: 1.8, vol: 0.9, tau: 0.35 });
      s.noise({ t0: 0, dur: 0.4, filter: 'lowpass', f: [[0, 6000], [0.3, 400]], vol: 0.8, tau: 0.06, rev: 0.6 });
      s.noise({ t0: 0, dur: 1.8, filter: 'lowpass', f: 300, vol: 0.4, tau: 0.4, rev: 0.4 });
    },
  },
  {
    id: 'boom',
    name: 'Boom',
    category: 'Transitions',
    tags: 'explosion deep bass drop cinematic',
    duration: 3.2,
    build: (s) => {
      s.tone({ f: [[0, 80], [1.2, 30]], t0: 0, dur: 3.2, vol: 1, tau: 0.9 });
      s.noise({ t0: 0, dur: 3.2, filter: 'lowpass', f: [[0, 2500], [2, 120]], vol: 0.9, tau: 0.6, rev: 0.5 });
      s.noise({ t0: 0, dur: 0.15, filter: 'highpass', f: 2000, vol: 0.4, tau: 0.03 });
    },
  },
  {
    id: 'reverse',
    name: 'Reverse swell',
    category: 'Transitions',
    tags: 'reverse suck backwards swell reveal',
    duration: 1.6,
    build: (s) => {
      for (const d of [0, 4, 7, 12]) s.tone({ type: 'triangle', f: note(-9 + d), t0: 0, dur: 1.6, gain: [[0, 0], [1.2, 0.05], [1.5, 0.2], [1.56, 0]] });
      s.noise({ t0: 0, dur: 1.6, filter: 'highpass', f: 3000, gain: [[0, 0], [1.4, 0.12], [1.56, 0]] });
    },
  },
  {
    id: 'glitch',
    name: 'Glitch',
    category: 'Transitions',
    tags: 'digital error stutter tech cyber',
    duration: 0.9,
    build: (s) => {
      let t = 0;
      while (t < 0.82) {
        const len = s.range(0.02, 0.07);
        if (s.rnd() < 0.55) s.tone({ type: 'square', f: s.range(200, 2400), t0: t, dur: len, gain: [[t, 0.16], [t + len - 0.002, 0.16], [t + len, 0]], pan: s.range(-0.6, 0.6) });
        else s.noise({ t0: t, dur: len, filter: 'bandpass', f: s.range(500, 6000), q: 3, gain: [[t, 0.6], [t + len - 0.002, 0.6], [t + len, 0]], pan: s.range(-0.6, 0.6) });
        t += len + (s.rnd() < 0.3 ? 0.03 : 0);
      }
    },
  },
  // Interface
  {
    id: 'click',
    name: 'Click',
    category: 'Interface',
    tags: 'tap button mouse press ui',
    duration: 0.15,
    build: (s) => {
      s.noise({ t0: 0, dur: 0.05, filter: 'bandpass', f: 4000, q: 2, vol: 0.9, tau: 0.004 });
      s.tone({ f: 1800, t0: 0, dur: 0.06, vol: 0.3, tau: 0.008 });
    },
  },
  {
    id: 'pop',
    name: 'Pop',
    category: 'Interface',
    tags: 'appear bubble mouth cork show',
    duration: 0.25,
    build: (s) => {
      s.tone({ f: [[0, 900], [0.04, 220]], t0: 0, dur: 0.25, vol: 0.9, a: 0.002, tau: 0.03 });
      s.noise({ t0: 0, dur: 0.02, filter: 'highpass', f: 2000, vol: 0.3, tau: 0.004 });
    },
  },
  {
    id: 'bubble',
    name: 'Bubbles',
    category: 'Interface',
    tags: 'blub water pop bloop cute',
    duration: 0.8,
    build: (s) => {
      [0, 0.17, 0.29, 0.46].forEach((t, i) => s.tone({ f: [[t, 300 + i * 80], [t + 0.07, 1100 + i * 120]], t0: t, dur: 0.12, vol: 0.5, a: 0.004, tau: 0.03, pan: (i % 2 ? 0.3 : -0.3) }));
    },
  },
  {
    id: 'ding',
    name: 'Ding',
    category: 'Interface',
    tags: 'bell correct idea answer chime',
    duration: 2.2,
    build: (s) => bell(s, 0, 1318, 0.5, 0.45),
  },
  {
    id: 'notify',
    name: 'Notification',
    category: 'Interface',
    tags: 'message alert phone ping new',
    duration: 0.9,
    build: (s) => {
      s.tone({ type: 'triangle', f: 988, t0: 0, dur: 0.5, vol: 0.45, tau: 0.12, rev: 0.15 });
      s.tone({ type: 'triangle', f: 1480, t0: 0.11, dur: 0.7, vol: 0.45, tau: 0.18, rev: 0.15 });
    },
  },
  {
    id: 'typing',
    name: 'Typing',
    category: 'Interface',
    tags: 'keyboard keys type write computer text',
    duration: 1.8,
    build: (s) => {
      let t = 0.02;
      while (t < 1.7) {
        const f = s.range(1800, 3800);
        s.noise({ t0: t, dur: 0.04, filter: 'bandpass', f, q: 3, vol: s.range(0.5, 0.9), tau: 0.006, pan: s.range(-0.3, 0.3) });
        s.tone({ f: s.range(140, 220), t0: t, dur: 0.04, vol: 0.2, tau: 0.008 });
        t += s.rnd() < 0.15 ? s.range(0.18, 0.28) : s.range(0.07, 0.13);
      }
    },
  },
  {
    id: 'shutter',
    name: 'Camera shutter',
    category: 'Interface',
    tags: 'photo snap picture screenshot capture',
    duration: 0.4,
    build: (s) => {
      for (const t of [0, 0.085]) {
        s.noise({ t0: t, dur: 0.07, filter: 'bandpass', f: t ? 2600 : 3600, q: 1, vol: 0.9, tau: 0.012 });
        s.noise({ t0: t, dur: 0.06, filter: 'lowpass', f: 600, vol: 0.5, tau: 0.015 });
      }
    },
  },
  {
    id: 'coin',
    name: 'Coin',
    category: 'Interface',
    tags: 'money point collect reward score cash',
    duration: 0.7,
    build: (s) => {
      s.tone({ type: 'square', f: 1047, t0: 0, dur: 0.07, gain: [[0, 0.12], [0.068, 0.12], [0.07, 0]] });
      s.tone({ type: 'square', f: 1568, t0: 0.07, dur: 0.6, vol: 0.12, a: 0.002, tau: 0.15 });
    },
  },
  {
    id: 'success',
    name: 'Success',
    category: 'Interface',
    tags: 'done complete win correct yes achievement',
    duration: 1.4,
    build: (s) => {
      [0, 4, 7, 12].forEach((d, i) => s.tone({ type: 'triangle', f: note(3 + d), t0: i * 0.09, dur: 1, vol: 0.35, tau: i === 3 ? 0.35 : 0.15, rev: 0.25 }));
    },
  },
  {
    id: 'error',
    name: 'Error',
    category: 'Interface',
    tags: 'wrong fail no buzzer denied mistake',
    duration: 0.6,
    build: (s) => {
      for (const t of [0, 0.22]) s.tone({ type: 'square', f: 155, t0: t, dur: 0.18, gain: [[t, 0.2], [t + 0.17, 0.2], [t + 0.18, 0]], lowpass: 1600 });
    },
  },
  {
    id: 'levelup',
    name: 'Level up',
    category: 'Interface',
    tags: 'game power up unlock bonus arcade',
    duration: 1,
    build: (s) => {
      [0, 4, 7, 12, 16, 19, 24].forEach((d, i) => s.tone({ type: 'square', f: note(-9 + d), t0: i * 0.06, dur: i === 6 ? 0.5 : 0.06, gain: i === 6 ? [[0.36, 0.1], [0.85, 0]] : [[i * 0.06, 0.1], [i * 0.06 + 0.058, 0.1], [i * 0.06 + 0.06, 0]], pan: -0.4 + i * 0.13 }));
    },
  },
  // Comedy
  {
    id: 'boing',
    name: 'Boing',
    category: 'Comedy',
    tags: 'spring bounce jump cartoon funny',
    duration: 1,
    build: (s) => {
      s.tone({ type: 'triangle', f: [[0, 140], [0.08, 260], [0.9, 180]], t0: 0, dur: 1, vol: 0.7, tau: 0.25, vibrato: { rate: 14, depth: 45 } });
    },
  },
  {
    id: 'slide-up',
    name: 'Slide whistle up',
    category: 'Comedy',
    tags: 'whistle rise cartoon funny up',
    duration: 0.9,
    build: (s) => s.tone({ f: [[0, 500], [0.8, 2100]], t0: 0, dur: 0.9, gain: [[0, 0], [0.05, 0.4], [0.75, 0.4], [0.88, 0]], vibrato: { rate: 6, depth: 25 } }),
  },
  {
    id: 'slide-down',
    name: 'Slide whistle down',
    category: 'Comedy',
    tags: 'whistle fall cartoon funny down drop',
    duration: 0.9,
    build: (s) => s.tone({ f: [[0, 2100], [0.8, 450]], t0: 0, dur: 0.9, gain: [[0, 0], [0.05, 0.4], [0.75, 0.4], [0.88, 0]], vibrato: { rate: 6, depth: 25 } }),
  },
  {
    id: 'rimshot',
    name: 'Rimshot',
    category: 'Comedy',
    tags: 'joke drum punchline ba dum tss',
    duration: 1.8,
    build: (s) => {
      snare(s, 0, 0.45);
      s.tone({ f: [[0.18, 110], [0.3, 70]], t0: 0.18, dur: 0.3, vol: 0.7, tau: 0.08 });
      snare(s, 0.18, 0.2);
      s.noise({ t0: 0.38, dur: 1.4, filter: 'highpass', f: 5000, vol: 0.45, tau: 0.35, rev: 0.2 });
      for (const f of [3150, 4300, 5870]) s.tone({ type: 'square', f, t0: 0.38, dur: 1.2, vol: 0.02, tau: 0.25, lowpass: 9000 });
    },
  },
  {
    id: 'scratch',
    name: 'Record scratch',
    category: 'Comedy',
    tags: 'stop vinyl dj freeze awkward',
    duration: 0.7,
    build: (s) => {
      s.noise({ t0: 0, dur: 0.6, filter: 'bandpass', f: [[0, 800], [0.12, 3500], [0.25, 600], [0.42, 2800], [0.58, 400]], q: 4, gain: [[0, 0], [0.03, 0.9], [0.24, 0.3], [0.3, 0.9], [0.58, 0]] });
      s.tone({ type: 'sawtooth', f: [[0, 220], [0.12, 700], [0.25, 160], [0.42, 600], [0.58, 120]], t0: 0, dur: 0.6, gain: [[0, 0], [0.03, 0.1], [0.58, 0]], lowpass: 2500 });
    },
  },
  {
    id: 'trombone',
    name: 'Sad trombone',
    category: 'Comedy',
    tags: 'fail lose wah sad sorry oops',
    duration: 2.6,
    build: (s) => {
      const notes = [-1, -2, -3, -4];
      notes.forEach((d, i) => {
        const t = i * 0.5;
        const len = i === 3 ? 1.4 : 0.42;
        s.tone({
          type: 'sawtooth',
          f: note(d - 12),
          t0: t,
          dur: len,
          gain: [[t, 0], [t + 0.05, 0.22], [t + len - 0.08, 0.2], [t + len, 0]],
          lowpass: [[t, 500], [t + 0.15, 1800], [t + len, 700]],
          q: 3,
          vibrato: i === 3 ? { rate: 5, depth: 6 } : undefined,
        });
      });
    },
  },
  {
    id: 'tick',
    name: 'Clock ticking',
    category: 'Comedy',
    tags: 'clock tick tock wait time suspense',
    duration: 4,
    build: (s) => {
      for (let i = 0; i < 8; i++) {
        const t = 0.02 + i * 0.5;
        s.noise({ t0: t, dur: 0.04, filter: 'bandpass', f: i % 2 ? 2200 : 3200, q: 5, vol: 0.9, tau: 0.006, rev: 0.15 });
        s.tone({ f: i % 2 ? 1700 : 2400, t0: t, dur: 0.05, vol: 0.12, tau: 0.01 });
      }
    },
  },
  // Magic
  {
    id: 'sparkle',
    name: 'Sparkle',
    category: 'Magic',
    tags: 'glitter shine shimmer twinkle magic clean new',
    duration: 2,
    build: (s) => {
      for (let i = 0; i < 26; i++) {
        const t = s.range(0, 1.1);
        s.tone({ f: s.range(2400, 7000), t0: t, dur: 0.6, vol: s.range(0.05, 0.14), tau: 0.08, pan: s.range(-0.8, 0.8), rev: 0.5 });
      }
    },
  },
  {
    id: 'wand',
    name: 'Magic wand',
    category: 'Magic',
    tags: 'spell fairy appear transform harp',
    duration: 2.2,
    build: (s) => {
      const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26];
      scale.forEach((d, i) => {
        const t = i * 0.055;
        s.tone({ type: 'triangle', f: note(3 + d), t0: t, dur: 1.4, vol: 0.13, tau: 0.3, pan: -0.6 + i * 0.11, rev: 0.45 });
      });
      s.noise({ t0: 0, dur: 1.2, filter: 'highpass', f: [[0, 4000], [1, 9000]], gain: [[0, 0], [0.5, 0.06], [1.2, 0]], rev: 0.5 });
    },
  },
  {
    id: 'twinkle',
    name: 'Twinkle',
    category: 'Magic',
    tags: 'star cute chime small bell',
    duration: 1.8,
    build: (s) => {
      [0, 7, 12, 16].forEach((d, i) => bell(s, i * 0.12, note(15 + d), 0.16, 0.3, 0.4));
    },
  },
  // Nature
  {
    id: 'rain',
    name: 'Rain',
    category: 'Nature',
    tags: 'storm weather drops water calm ambience',
    duration: 8,
    build: (s) => {
      s.noise({ t0: 0, dur: 8, filter: 'bandpass', f: 2500, q: 0.4, gain: [[0, 0], [0.8, 0.14], [7.2, 0.14], [8, 0]] });
      s.noise({ t0: 0, dur: 8, filter: 'lowpass', f: 700, gain: [[0, 0], [0.8, 0.3], [7.2, 0.3], [8, 0]] });
      for (let i = 0; i < 420; i++) {
        const t = s.range(0.1, 7.8);
        const fade = Math.min(1, t / 0.8, (8 - t) / 0.8);
        s.noise({ t0: t, dur: 0.03, filter: 'bandpass', f: s.range(2000, 7000), q: 4, vol: s.range(0.05, 0.3) * fade, tau: 0.004, pan: s.range(-0.9, 0.9) });
      }
    },
  },
  {
    id: 'wind',
    name: 'Wind',
    category: 'Nature',
    tags: 'breeze gust air outside cold ambience',
    duration: 8,
    build: (s) => {
      const g = s.wander(0.6, 7.2, 10, 0.25, 0.8);
      s.noise({ t0: 0, dur: 8, filter: 'bandpass', f: s.wander(0, 8, 10, 280, 900), q: 3, gain: [[0, 0], ...g, [8, 0]], pan: s.wander(0, 8, 6, -0.5, 0.5) });
      s.noise({ t0: 0, dur: 8, filter: 'lowpass', f: 250, gain: [[0, 0], [1, 0.35], [7, 0.35], [8, 0]] });
    },
  },
  {
    id: 'thunder',
    name: 'Thunder',
    category: 'Nature',
    tags: 'storm lightning rumble weather dramatic',
    duration: 5,
    build: (s) => {
      s.noise({ t0: 0, dur: 0.5, filter: 'highpass', f: 900, vol: 0.6, tau: 0.08, rev: 0.6 });
      s.noise({ t0: 0.05, dur: 4.9, filter: 'lowpass', f: [[0, 1200], [4.8, 90]], gain: [[0.05, 0], [0.2, 0.9], [0.9, 0.5], [1.4, 0.8], [2.6, 0.35], [4.9, 0]], rev: 0.5 });
      s.tone({ f: [[0, 60], [4, 32]], t0: 0, dur: 5, gain: [[0, 0], [0.3, 0.4], [4.9, 0]] });
    },
  },
  {
    id: 'waves',
    name: 'Ocean waves',
    category: 'Nature',
    tags: 'sea beach surf shore water calm ambience',
    duration: 9,
    build: (s) => {
      for (const t of [0, 3, 6]) {
        s.noise({ t0: t, dur: 3.2, filter: 'lowpass', f: [[t, 300], [t + 1.4, 2400], [t + 3.1, 350]], gain: [[t, 0.05], [t + 1.3, 0.75], [t + 3.1, 0.05]], pan: [[t, -0.4], [t + 3.1, 0.4]] });
        s.noise({ t0: t + 1.1, dur: 1.9, filter: 'highpass', f: 3500, gain: [[t + 1.1, 0], [t + 1.5, 0.12], [t + 2.9, 0]] });
      }
    },
  },
  {
    id: 'fire',
    name: 'Fire crackle',
    category: 'Nature',
    tags: 'campfire fireplace burn wood cozy ambience',
    duration: 8,
    build: (s) => {
      s.noise({ t0: 0, dur: 8, filter: 'lowpass', f: 380, gain: [[0, 0], [0.6, 0.5], [7.4, 0.5], [8, 0]] });
      for (let i = 0; i < 140; i++) {
        const t = s.range(0.2, 7.7);
        const big = s.rnd() < 0.2;
        s.noise({ t0: t, dur: 0.05, filter: big ? 'bandpass' : 'highpass', f: big ? s.range(800, 2000) : 3000, q: 1.5, vol: big ? s.range(0.4, 0.8) : s.range(0.1, 0.3), tau: big ? 0.012 : 0.003, pan: s.range(-0.6, 0.6) });
      }
    },
  },
  {
    id: 'heartbeat',
    name: 'Heartbeat',
    category: 'Nature',
    tags: 'heart pulse beat tense nervous love body',
    duration: 3.4,
    build: (s) => {
      for (let i = 0; i < 4; i++) {
        const t = i * 0.85;
        s.tone({ f: [[t, 75], [t + 0.08, 45]], t0: t, dur: 0.3, vol: 0.9, tau: 0.06, lowpass: 200 });
        s.tone({ f: [[t + 0.24, 65], [t + 0.32, 40]], t0: t + 0.24, dur: 0.3, vol: 0.6, tau: 0.06, lowpass: 200 });
      }
    },
  },
  // Moments
  {
    id: 'applause',
    name: 'Applause',
    category: 'Moments',
    tags: 'clap crowd cheer audience bravo well done',
    duration: 4,
    build: (s) => {
      for (let i = 0; i < 520; i++) {
        const t = s.range(0, 3.7);
        const env = Math.min(1, t / 0.4) * Math.min(1, (3.9 - t) / 1.4);
        clap(s, t, s.range(0.08, 0.22) * env, s.range(-0.9, 0.9));
      }
      s.noise({ t0: 0, dur: 4, filter: 'bandpass', f: 1500, q: 0.5, gain: [[0, 0], [0.4, 0.06], [2.5, 0.06], [3.9, 0]] });
    },
  },
  {
    id: 'drumroll',
    name: 'Drumroll',
    category: 'Moments',
    tags: 'drum suspense reveal announce winner',
    duration: 3.4,
    build: (s) => {
      for (let t = 0; t < 2.4; t += 0.045) snare(s, t, 0.16 + 0.3 * (t / 2.4) + s.range(-0.03, 0.03));
      snare(s, 2.45, 0.5);
      s.tone({ f: [[2.45, 90], [2.6, 50]], t0: 2.45, dur: 0.5, vol: 0.8, tau: 0.12 });
      s.noise({ t0: 2.45, dur: 0.95, filter: 'highpass', f: 4500, vol: 0.5, tau: 0.3, rev: 0.3 });
    },
  },
  {
    id: 'countdown',
    name: 'Countdown',
    category: 'Moments',
    tags: 'timer beep start race three two one go',
    duration: 3.8,
    build: (s) => {
      for (const t of [0, 1, 2]) s.tone({ f: 880, t0: t, dur: 0.18, gain: [[t, 0.3], [t + 0.17, 0.3], [t + 0.18, 0]] });
      s.tone({ f: 1760, t0: 3, dur: 0.75, gain: [[3, 0.32], [3.6, 0.32], [3.75, 0]] });
    },
  },
  {
    id: 'cheer',
    name: 'Party horn',
    category: 'Moments',
    tags: 'celebrate birthday party new year blow',
    duration: 1.3,
    build: (s) => {
      s.tone({ type: 'sawtooth', f: [[0, 330], [0.1, 520], [1.1, 500]], t0: 0, dur: 1.2, gain: [[0, 0], [0.08, 0.2], [1, 0.18], [1.18, 0]], lowpass: 2400, q: 4, vibrato: { rate: 9, depth: 12 } });
      s.noise({ t0: 0, dur: 1.2, filter: 'bandpass', f: 1800, q: 2, gain: [[0, 0], [0.1, 0.08], [1.18, 0]] });
    },
  },
];

export const sfxById = (id: string) => SFX.find((x) => x.id === id);

/** Fades the last few milliseconds and scales the loudest sample to about -1 dB. */
function finish(b: AudioBuffer): void {
  let peak = 0;
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]!));
  }
  const k = peak > 0 ? 0.89 / peak : 1;
  const fade = Math.min(b.length, Math.floor(SAMPLE_RATE * 0.01));
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < d.length; i++) d[i]! *= k;
    for (let i = 0; i < fade; i++) d[d.length - 1 - i]! *= i / fade;
  }
}

const cache = new Map<string, Promise<AudioBuffer>>();

/** Renders a sound effect (once; later calls share the result). */
export function renderSfx(id: string, fresh = false): Promise<AudioBuffer> {
  const def = sfxById(id);
  if (!def) return Promise.reject(new Error('unknown sound effect ' + id));
  let p = fresh ? undefined : cache.get(id);
  if (!p) {
    p = (async () => {
      const ac = new OfflineAudioContext(2, Math.ceil(def.duration * SAMPLE_RATE), SAMPLE_RATE);
      let seed = 0;
      for (const ch of def.id) seed = (seed * 31 + ch.charCodeAt(0)) % 2147483646;
      def.build(new Synth(ac, seed + 1));
      const b = await ac.startRendering();
      finish(b);
      return b;
    })();
    if (fresh) return p;
    cache.set(id, p);
    p.catch(() => cache.delete(id));
  }
  return p;
}
