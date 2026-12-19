import type { Clip, Id, Project } from './types';
import { clipEnd } from './timeline';

/**
 * Audio visualizer: a clip on an overlay track that draws bars, a wave or a ring that move with the project's sound,
 * or with one clip's sound. It is worked out from the sound itself at each moment, with no memory of earlier
 * frames, so the preview and the export draw the same picture for the same time.
 */
export type VisualizerStyle = 'bars' | 'mirror' | 'wave' | 'ring' | 'dots';

export interface ClipVisualizer {
  style: VisualizerStyle;
  /** Main colour, and a second colour the shapes blend to (left to right, or bottom to top for a ring). */
  color: string;
  color2?: string;
  /** 'all' follows everything heard; otherwise the id of the one clip it follows. */
  source: 'all' | Id;
  /** How many bars or dots, 8 to 96. */
  bands: number;
  /** How strongly it reacts, 0.25 to 3 (1 is normal). */
  sensitivity: number;
  /** 0 snaps with every sound, 1 falls back slowly after a peak. */
  smooth: number;
  /** A soft glow around the shapes. On unless turned off. */
  glow?: boolean;
}

export const VISUALIZER_STYLES: { id: VisualizerStyle; name: string; hint: string }[] = [
  { id: 'bars', name: 'Bars', hint: 'Bars that rise from the bottom' },
  { id: 'mirror', name: 'Mirror', hint: 'Bars that grow up and down from the middle' },
  { id: 'wave', name: 'Wave', hint: 'The sound wave as a line' },
  { id: 'ring', name: 'Ring', hint: 'Bars around a circle' },
  { id: 'dots', name: 'Dots', hint: 'Columns of dots, like a level meter' },
];

export const VISUALIZER_COLORS: [string, string][] = [
  ['#5ad1ff', '#b06bff'],
  ['#ffffff', '#ffffff'],
  ['#ff4d8d', '#ffb347'],
  ['#3df5a0', '#2aa7ff'],
  ['#ffd400', '#ff5a1f'],
  ['#c084fc', '#f472b6'],
];

export const BANDS_MIN = 8;
export const BANDS_MAX = 96;
/** Samples read for each moment, at VIS_RATE: about 93 ms, enough to tell low notes apart. */
export const VIS_WINDOW = 4096;
/** The rate the sound is read at, whatever its own rate. */
export const VIS_RATE = 44100;
/** Spacing of the past moments looked at for the fall-back after a peak. */
export const VIS_STEP = 1 / 30;

export function defaultVisualizer(style: VisualizerStyle = 'bars'): ClipVisualizer {
  const [color, color2] = VISUALIZER_COLORS[0]!;
  return { style, color, color2, source: 'all', bands: style === 'ring' ? 48 : style === 'dots' ? 24 : 32, sensitivity: 1, smooth: 0.5, glow: true };
}

/** Puts the settings in range: whole band counts, known style, sensible strengths. */
export function normalizeVisualizer(v: Partial<ClipVisualizer> | undefined): ClipVisualizer {
  const d = defaultVisualizer(v?.style && VISUALIZER_STYLES.some((s) => s.id === v.style) ? v.style : 'bars');
  const num = (x: unknown, lo: number, hi: number, dflt: number) => (typeof x === 'number' && isFinite(x) ? Math.min(hi, Math.max(lo, x)) : dflt);
  const out: ClipVisualizer = {
    style: d.style,
    color: typeof v?.color === 'string' ? v.color : d.color,
    source: typeof v?.source === 'string' && v.source ? v.source : 'all',
    bands: Math.round(num(v?.bands, BANDS_MIN, BANDS_MAX, d.bands)),
    sensitivity: num(v?.sensitivity, 0.25, 3, 1),
    smooth: num(v?.smooth, 0, 1, 0.5),
  };
  // A second colour only when given, or when no colour was given at all (the starting pair).
  const c2 = v?.color2 ?? (typeof v?.color === 'string' ? undefined : d.color2);
  if (typeof c2 === 'string') out.color2 = c2;
  out.glow = typeof v?.glow === 'boolean' ? v.glow : true;
  return out;
}

/** Changes a visualizer clip's settings; other clips are left alone. */
export function setVisualizer(c: Clip, patch: Partial<ClipVisualizer>): void {
  if (c.kind !== 'visualizer') return;
  c.visualizer = normalizeVisualizer({ ...c.visualizer, ...patch });
}

/**
 * The clips whose sound a visualizer can follow: audio clips, and videos whose media has sound, that aren't muted,
 * in timeline order. `hasAudio` says whether a media file has sound (the media list lives outside the project).
 */
export function soundClips(p: Project, hasAudio: (mediaId: Id) => boolean): Clip[] {
  const hasSound = (c: Clip) => {
    if (c.muted) return false;
    if (c.kind === 'audio') return true;
    if (c.kind !== 'video' || !c.mediaId) return false;
    return hasAudio(c.mediaId);
  };
  const muted = new Set(p.tracks.filter((t) => t.muted).map((t) => t.id));
  return p.clips.filter((c) => hasSound(c) && !muted.has(c.trackId)).sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
}

/** The clips a visualizer listens to at time t. */
export function sourcesAt(p: Project, v: ClipVisualizer, t: number, hasAudio: (mediaId: Id) => boolean): Clip[] {
  return soundClips(p, hasAudio).filter((c) => (v.source === 'all' || c.id === v.source) && t >= c.start && t < clipEnd(c));
}

/** In-place radix-2 FFT; re and im have the same power-of-two length. */
export function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b]! * cr - im[b]! * ci;
        const xi = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - xr;
        im[b] = im[a]! - xi;
        re[a] = re[a]! + xr;
        im[a] = im[a]! + xi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** Lowest and highest pitch shown, in hertz. */
export const VIS_LOW = 40;
export const VIS_HIGH = 14000;
/** Quietest level that still shows, in dB below full scale. */
export const VIS_FLOOR = 72;

/** Edges of `bands` bands spaced evenly on a pitch scale from VIS_LOW to VIS_HIGH, as FFT bin numbers. */
export function bandEdges(bands: number, n: number, rate: number): number[] {
  const edges: number[] = [];
  const binHz = rate / n;
  for (let b = 0; b <= bands; b++) {
    const hz = VIS_LOW * Math.pow(VIS_HIGH / VIS_LOW, b / bands);
    edges.push(hz / binHz);
  }
  return edges;
}

/**
 * Level of each band, 0 to 1, from a window of samples: a Hann-windowed FFT, the strongest bin in each band
 * (bands narrower than a bin read the nearest bin), in decibels from -VIS_FLOOR to 0 dB, tilted up 3 dB per octave
 * so music doesn't all sit in the low bars.
 */
export function spectrumLevels(samples: Float32Array, bands: number, rate = VIS_RATE, sensitivity = 1): Float32Array {
  const n = samples.length;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  for (let i = 0; i < n; i++) re[i] = samples[i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  fft(re, im);
  const edges = bandEdges(bands, n, rate);
  const out = new Float32Array(bands);
  // A full-scale sine reads 0 dB: the Hann window halves its amplitude, and the FFT spreads it over n/2.
  const norm = 4 / n;
  for (let b = 0; b < bands; b++) {
    const lo = Math.max(1, Math.floor(edges[b]!));
    const hi = Math.min(n / 2 - 1, Math.max(lo, Math.ceil(edges[b + 1]!) - 1));
    let m = 0;
    for (let k = lo; k <= hi; k++) m = Math.max(m, Math.hypot(re[k]!, im[k]!));
    const centreHz = Math.sqrt(edges[b]! * edges[b + 1]!) * (rate / n);
    const tilt = 3 * Math.log2(Math.max(1, centreHz / 1000));
    const db = 20 * Math.log10(m * norm + 1e-9) + tilt + 20 * Math.log10(Math.max(1e-3, sensitivity));
    out[b] = Math.min(1, Math.max(0, (db + VIS_FLOOR) / VIS_FLOOR));
  }
  return out;
}

/** The wave over the window, `points` values from -1 to 1 (each the sample of largest size in its stretch). */
export function waveShape(samples: Float32Array, points: number, sensitivity = 1): Float32Array {
  const out = new Float32Array(points);
  const per = samples.length / points;
  for (let i = 0; i < points; i++) {
    let best = 0;
    const a = Math.floor(i * per);
    const b = Math.max(a + 1, Math.floor((i + 1) * per));
    for (let k = a; k < b && k < samples.length; k++) if (Math.abs(samples[k]!) > Math.abs(best)) best = samples[k]!;
    out[i] = Math.max(-1, Math.min(1, best * 1.6 * sensitivity));
  }
  return out;
}

/** How many past moments the fall-back looks at, and how fast they fade, for a smooth setting. */
export function fallback(smooth: number): { count: number; decay: number } {
  const count = Math.round(Math.max(0, Math.min(1, smooth)) * 6);
  return { count, decay: count ? 1 / (count + 1) : 1 };
}

/**
 * Levels with the fall-back: each band is the highest of now and the last few moments, each older moment
 * counted for less. `past[0]` is now, `past[j]` is j steps of VIS_STEP earlier.
 */
export function holdLevels(past: Float32Array[], smooth: number): Float32Array {
  const { count, decay } = fallback(smooth);
  const now = past[0]!;
  const out = new Float32Array(now);
  for (let j = 1; j <= count && j < past.length; j++) {
    const w = 1 - j * decay;
    const p = past[j]!;
    for (let b = 0; b < out.length; b++) out[b] = Math.max(out[b]!, p[b]! * w);
  }
  return out;
}

export interface VisRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where each bar goes for bars, mirror and dots, in a box w by h; a quiet band still shows a sliver. */
export function barRects(levels: Float32Array, style: VisualizerStyle, w: number, h: number): VisRect[] {
  const n = levels.length;
  const slot = w / n;
  const bw = Math.max(1, slot * 0.68);
  const min = Math.max(1.5, h * 0.02);
  return Array.from(levels, (l, i) => {
    const x = i * slot + (slot - bw) / 2;
    if (style === 'mirror') {
      const bh = Math.max(min, l * h);
      return { x, y: (h - bh) / 2, w: bw, h: bh };
    }
    const bh = Math.max(min, l * h);
    return { x, y: h - bh, w: bw, h: bh };
  });
}

/** For dots: how many dots light in a column of `rows` for a level. */
export function litDots(level: number, rows: number): number {
  return Math.max(1, Math.min(rows, Math.round(level * rows)));
}

/** For a ring: inner radius and the length of each spoke, in a box w by h. */
export function ringSpokes(levels: Float32Array, w: number, h: number): { r: number; len: number[] } {
  const side = Math.min(w, h);
  const r = side * 0.24;
  const max = side / 2 - r;
  return { r, len: Array.from(levels, (l) => Math.max(side * 0.012, l * max)) };
}
