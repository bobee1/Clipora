/**
 * The music library: Clipora's own tracks, written here as notes and played by instruments made in code, so nothing
 * is downloaded and every track is free to use in anything people make. This file is the composer: it turns a short
 * description of a track (tempo, key, chords, groove, instruments) into the notes of a whole piece with an intro,
 * two sections, a return and an ending. The web app plays the notes. Everything is seeded, so a track is the same
 * every time and its beats are known exactly.
 */

export const MUSIC_MOODS = ['Upbeat', 'Chill', 'Electronic', 'Cinematic', 'Calm', 'Hip hop'] as const;
export type MusicMood = (typeof MUSIC_MOODS)[number];

export type DrumPart = 'kick' | 'snare' | 'clap' | 'hat' | 'openhat' | 'shaker' | 'tom' | 'crash';
export type TonePart = 'bass' | 'sub' | 'pad' | 'strings' | 'keys' | 'piano' | 'pluck' | 'marimba' | 'lead' | 'bell';
export type MusicPart = DrumPart | TonePart;

export const DRUM_PARTS: readonly DrumPart[] = ['kick', 'snare', 'clap', 'hat', 'openhat', 'shaker', 'tom', 'crash'];

export interface MusicNote {
  /** Start, in beats from the top. */
  at: number;
  /** Length in beats. */
  len: number;
  part: MusicPart;
  /** MIDI note number (drums use it for tuning only). */
  midi: number;
  /** Loudness, 0 to 1. */
  vel: number;
}

export type DrumStyle = 'pop' | 'four' | 'lofi' | 'boombap' | 'cinema' | 'pulse' | 'tropical' | 'none';
export type BassStyle = 'roots' | 'octaves' | 'pulse8' | 'sub' | 'walk' | 'boombap' | 'none';
export type CompStyle = 'block' | 'arp' | 'stab' | 'broken' | 'offbeat' | 'hold';

export interface MusicDef {
  id: string;
  name: string;
  mood: MusicMood;
  /** Extra words for search. */
  tags: string;
  bpm: number;
  /** MIDI note of the key's home note, in the bass octave (for example 36 = C2). */
  root: number;
  scale: 'major' | 'minor';
  /** Chords for the A sections, one a bar, as scale steps from the home note (0 = I, 4 = V, 5 = vi). */
  chords: number[];
  /** Chords for the B section; the A chords when absent. */
  chordsB?: number[];
  /** Adds the seventh to every chord. */
  sevenths?: boolean;
  drums: DrumStyle;
  bass: BassStyle;
  comp: { part: TonePart; style: CompStyle };
  pad?: TonePart;
  lead?: TonePart;
  /** How far the off-beat eighths are pushed late, 0 (straight) to 0.33 (full swing). */
  swing?: number;
  seed: number;
}

export const BEATS_PER_BAR = 4;

/** The form every track follows, in bars. */
export const MUSIC_FORM = [
  { name: 'intro', bars: 4 },
  { name: 'A', bars: 8 },
  { name: 'B', bars: 8 },
  { name: 'A2', bars: 8 },
  { name: 'outro', bars: 4 },
] as const;
export type SectionName = (typeof MUSIC_FORM)[number]['name'];
export const MUSIC_BARS = MUSIC_FORM.reduce((s, x) => s + x.bars, 0);
/** Seconds of ring-out kept after the last bar. */
export const MUSIC_TAIL = 2;

const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };

export const MUSIC: MusicDef[] = [
  { id: 'sunday-drive', name: 'Sunday Drive', mood: 'Upbeat', tags: 'pop happy bright vlog travel road', bpm: 112, root: 36, scale: 'major', chords: [0, 4, 5, 3], chordsB: [3, 4, 0, 5], drums: 'pop', bass: 'roots', comp: { part: 'keys', style: 'offbeat' }, pad: 'pad', lead: 'pluck', seed: 11 },
  { id: 'paper-planes', name: 'Paper Planes', mood: 'Upbeat', tags: 'playful fun kids light bouncy', bpm: 120, root: 41, scale: 'major', chords: [0, 3, 4, 0], chordsB: [5, 3, 1, 4], drums: 'pop', bass: 'octaves', comp: { part: 'marimba', style: 'stab' }, lead: 'bell', seed: 23 },
  { id: 'spark', name: 'Spark', mood: 'Upbeat', tags: 'corporate inspiring business presentation hopeful', bpm: 110, root: 39, scale: 'major', chords: [0, 5, 3, 4], chordsB: [5, 3, 0, 4], drums: 'pulse', bass: 'pulse8', comp: { part: 'piano', style: 'arp' }, pad: 'strings', lead: 'pluck', seed: 37 },
  { id: 'summer-bounce', name: 'Summer Bounce', mood: 'Upbeat', tags: 'tropical beach summer dance holiday', bpm: 104, root: 45, scale: 'major', chords: [0, 4, 5, 3], drums: 'tropical', bass: 'roots', comp: { part: 'marimba', style: 'stab' }, pad: 'pad', lead: 'pluck', seed: 41 },
  { id: 'night-bus', name: 'Night Bus', mood: 'Chill', tags: 'lofi study relax beats rain city', bpm: 82, root: 45, scale: 'minor', chords: [0, 5, 2, 6], chordsB: [3, 6, 2, 5], sevenths: true, drums: 'lofi', bass: 'walk', comp: { part: 'keys', style: 'block' }, pad: 'pad', lead: 'bell', swing: 0.22, seed: 53 },
  { id: 'golden-hour', name: 'Golden Hour', mood: 'Chill', tags: 'acoustic warm sunset lifestyle food', bpm: 96, root: 43, scale: 'major', chords: [0, 2, 3, 4], chordsB: [5, 3, 0, 4], sevenths: true, drums: 'lofi', bass: 'roots', comp: { part: 'pluck', style: 'broken' }, pad: 'pad', lead: 'marimba', swing: 0.12, seed: 61 },
  { id: 'neon-run', name: 'Neon Run', mood: 'Electronic', tags: 'edm dance club energetic sport gym workout', bpm: 126, root: 41, scale: 'minor', chords: [0, 5, 2, 6], chordsB: [5, 6, 0, 4], drums: 'four', bass: 'octaves', comp: { part: 'pluck', style: 'arp' }, pad: 'pad', lead: 'lead', seed: 71 },
  { id: 'pulse-city', name: 'Pulse City', mood: 'Electronic', tags: 'synthwave retro night drive tech gaming', bpm: 118, root: 40, scale: 'minor', chords: [0, 5, 3, 6], drums: 'four', bass: 'pulse8', comp: { part: 'keys', style: 'stab' }, pad: 'strings', lead: 'lead', seed: 79 },
  { id: 'rise-up', name: 'Rise Up', mood: 'Cinematic', tags: 'epic trailer dramatic movie heroic', bpm: 90, root: 38, scale: 'minor', chords: [0, 5, 2, 6], chordsB: [5, 2, 6, 4], drums: 'cinema', bass: 'sub', comp: { part: 'piano', style: 'arp' }, pad: 'strings', lead: 'bell', seed: 83 },
  { id: 'tick-tock', name: 'Tick Tock', mood: 'Cinematic', tags: 'suspense tension mystery thriller dark', bpm: 100, root: 35, scale: 'minor', chords: [0, 0, 5, 4], chordsB: [3, 5, 0, 4], drums: 'pulse', bass: 'pulse8', comp: { part: 'pluck', style: 'arp' }, pad: 'strings', seed: 97 },
  { id: 'deep-focus', name: 'Deep Focus', mood: 'Calm', tags: 'ambient meditation background soft peaceful', bpm: 70, root: 40, scale: 'minor', chords: [0, 5, 3, 4], sevenths: true, drums: 'none', bass: 'sub', comp: { part: 'bell', style: 'arp' }, pad: 'pad', seed: 101 },
  { id: 'moonlight', name: 'Moonlight', mood: 'Calm', tags: 'piano gentle emotional wedding memories', bpm: 72, root: 44, scale: 'major', chords: [0, 5, 3, 4], chordsB: [5, 2, 3, 4], drums: 'none', bass: 'sub', comp: { part: 'piano', style: 'broken' }, pad: 'strings', lead: 'piano', seed: 107 },
  { id: 'street-corner', name: 'Street Corner', mood: 'Hip hop', tags: 'boom bap rap urban beat', bpm: 90, root: 36, scale: 'minor', chords: [0, 0, 5, 4], chordsB: [3, 3, 5, 4], sevenths: true, drums: 'boombap', bass: 'boombap', comp: { part: 'keys', style: 'block' }, lead: 'bell', swing: 0.18, seed: 113 },
  { id: 'late-checkout', name: 'Late Checkout', mood: 'Hip hop', tags: 'chill hop smooth jazzy cafe', bpm: 86, root: 41, scale: 'major', chords: [1, 4, 0, 5], sevenths: true, drums: 'boombap', bass: 'walk', comp: { part: 'keys', style: 'block' }, pad: 'pad', lead: 'marimba', swing: 0.2, seed: 127 },
];

export const musicById = (id: string): MusicDef | undefined => MUSIC.find((m) => m.id === id);

/** Seconds per beat. */
export const beatSecs = (def: Pick<MusicDef, 'bpm'>): number => 60 / def.bpm;

/** The music's length in seconds, without and with the ring-out. */
export function musicLength(def: Pick<MusicDef, 'bpm'>, withTail = true): number {
  return MUSIC_BARS * BEATS_PER_BAR * beatSecs(def) + (withTail ? MUSIC_TAIL : 0);
}

/** Every beat of the track, in seconds from the top (the last bar's beats included, the ring-out not). */
export function musicBeatTimes(def: Pick<MusicDef, 'bpm'>): number[] {
  const n = MUSIC_BARS * BEATS_PER_BAR;
  const s = beatSecs(def);
  return Array.from({ length: n }, (_, i) => +(i * s).toFixed(6));
}

/** Seconds where each section starts. */
export function musicSections(def: Pick<MusicDef, 'bpm'>): { name: SectionName; start: number; bars: number }[] {
  let bar = 0;
  return MUSIC_FORM.map((f) => {
    const out = { name: f.name, start: bar * BEATS_PER_BAR * beatSecs(def), bars: f.bars };
    bar += f.bars;
    return out;
  });
}

/** The pitch classes (0 to 11) of the track's key. */
export function keyPitchClasses(def: Pick<MusicDef, 'root' | 'scale'>): Set<number> {
  return new Set(SCALES[def.scale].map((x) => (def.root + x) % 12));
}

function rng(seed: number): () => number {
  let s = (seed % 2147483646) + 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** MIDI note of scale step `idx` (any integer) above the home note. */
function stepMidi(def: MusicDef, idx: number): number {
  const sc = SCALES[def.scale];
  const o = Math.floor(idx / 7);
  return def.root + 12 * o + sc[((idx % 7) + 7) % 7]!;
}

/** Scale steps of a chord built on `degree`. */
function chordSteps(def: MusicDef, degree: number): number[] {
  const s = [degree, degree + 2, degree + 4];
  if (def.sevenths) s.push(degree + 6);
  return s;
}

/** The chord's notes placed inside [lo, lo + 12), so chords move smoothly from one to the next. */
function voiced(def: MusicDef, degree: number, lo: number): number[] {
  return chordSteps(def, degree)
    .map((st) => {
      let m = stepMidi(def, st);
      while (m < lo) m += 12;
      while (m >= lo + 12) m -= 12;
      return m;
    })
    .sort((a, b) => a - b);
}

const DRUMS: Record<Exclude<DrumStyle, 'none'>, Partial<Record<DrumPart, string>>> = {
  pop: { kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  four: { kick: 'x...x...x...x...', clap: '....x.......x...', hat: 'xxxxxxxxxxxxxxxx', openhat: '..x...x...x...x.' },
  lofi: { kick: 'x......x..x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  boombap: { kick: 'x.....x.x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.xx' },
  cinema: { kick: 'x.......x.......', tom: '..........x..x..' },
  pulse: { kick: 'x...x...x...x...', shaker: 'xxxxxxxxxxxxxxxx', snare: '............x...' },
  tropical: { kick: 'x...x...x...x...', clap: '....x.......x...', shaker: 'x.xxx.xxx.xxx.xx', snare: '...x..x....x..x.' },
};

/** How loud each drum is, before the pattern's own accents. */
const DRUM_VEL: Record<DrumPart, number> = { kick: 1, snare: 0.8, clap: 0.7, hat: 0.35, openhat: 0.35, shaker: 0.28, tom: 0.7, crash: 0.5 };

/** Writes every note of a track. Notes are sorted by start. */
export function composeMusic(def: MusicDef): MusicNote[] {
  const r = rng(def.seed);
  const notes: MusicNote[] = [];
  const swing = def.swing ?? 0;
  /** A beat position with swing: off-beat eighths are pushed late. */
  const sw = (beat: number) => {
    const frac = beat - Math.floor(beat);
    return Math.abs(frac - 0.5) < 1e-6 ? beat + swing * 0.5 : beat;
  };
  const add = (at: number, len: number, part: MusicPart, midi: number, vel: number) => {
    const human = DRUM_PARTS.includes(part as DrumPart) ? 0.9 + 0.1 * r() : 0.92 + 0.08 * r();
    notes.push({ at: +at.toFixed(5), len: +len.toFixed(5), part, midi, vel: +Math.min(1, vel * human).toFixed(3) });
  };

  let bar0 = 0;
  for (const sec of MUSIC_FORM) {
    const prog = sec.name === 'B' ? (def.chordsB ?? def.chords) : def.chords;
    const motif = makeMotif(r);
    for (let b = 0; b < sec.bars; b++) {
      const bar = bar0 + b;
      const at = bar * BEATS_PER_BAR;
      const last = b === sec.bars - 1;
      const outroEnd = sec.name === 'outro' && b >= sec.bars - 2;
      const degree = sec.name === 'outro' && b >= sec.bars - 2 ? 0 : prog[b % prog.length]!;
      const full = sec.name === 'A' || sec.name === 'B' || sec.name === 'A2';
      const soft = sec.name === 'intro' ? 0.7 : sec.name === 'outro' ? 0.75 : sec.name === 'A' ? 0.9 : 1;

      // Pad: the whole chord, held.
      if (def.pad && !(sec.name === 'outro' && b === sec.bars - 1)) {
        const len = outroEnd ? BEATS_PER_BAR * 2 : BEATS_PER_BAR;
        for (const m of voiced(def, degree, def.root + 19)) add(at, len - 0.05, def.pad, m, 0.45 * soft);
      }

      // Chords played on the comping instrument.
      if (outroEnd) {
        if (b === sec.bars - 2) for (const m of voiced(def, 0, def.root + 19)) add(at, BEATS_PER_BAR * 2, def.comp.part, m, 0.6);
      } else comp(def, add, sw, at, degree, soft, r);

      // Bass.
      if (!outroEnd && sec.name !== 'intro') bassBar(def, add, sw, at, degree, prog[(b + 1) % prog.length]!, soft);
      else if (b === sec.bars - 2 && sec.name === 'outro' && def.bass !== 'none') add(at, BEATS_PER_BAR * 2, def.bass === 'sub' ? 'sub' : 'bass', def.root, 0.8);
      else if (sec.name === 'intro' && b >= 2 && def.bass === 'sub') add(at, BEATS_PER_BAR - 0.1, 'sub', stepMidi(def, degree), 0.6);

      // Drums.
      if (def.drums !== 'none') {
        const pat = DRUMS[def.drums];
        const introHats = sec.name === 'intro' && b >= 2;
        for (const part of Object.keys(pat) as DrumPart[]) {
          if (sec.name === 'intro' && !(introHats && (part === 'hat' || part === 'shaker'))) continue;
          if (sec.name === 'outro' && !(b === 0 && part === 'kick')) continue;
          if (sec.name === 'A' && def.drums === 'pulse' && part === 'snare') continue;
          let p = pat[part]!;
          if (part === 'snare' && last && full) p = p.slice(0, 12) + 'xxxx';
          if (part === 'tom' && def.drums === 'cinema' && last) p = '........x.x.xxxx';
          for (let i = 0; i < 16; i++) {
            if (p[i] !== 'x') continue;
            const beat = i / 4;
            const accent = i % 4 === 0 ? 1 : i % 2 === 0 ? 0.85 : 0.7;
            const tune = part === 'tom' ? 45 + (i % 3) * 4 : 0;
            add(at + sw(beat), part === 'openhat' ? 0.4 : 0.25, part, tune, DRUM_VEL[part] * accent * soft);
          }
        }
        if ((sec.name === 'A' || sec.name === 'B' || sec.name === 'A2') && b === 0) add(at, 4, 'crash', 0, DRUM_VEL.crash);
        if (sec.name === 'outro' && b === 0) add(at, 4, 'crash', 0, DRUM_VEL.crash * 0.8);
        if (def.drums === 'cinema' && full) add(at, 1, 'kick', 0, 1);
      }

      // Melody in B and the return.
      if (def.lead && (sec.name === 'B' || sec.name === 'A2')) {
        const ending = b % 4 === 3;
        melodyBar(def, add, sw, at, degree, motif, b % 2, ending && b === sec.bars - 1);
      }
    }
    bar0 += sec.bars;
  }
  // Same order every time: by start, then part.
  return notes.sort((a, b) => a.at - b.at || a.part.localeCompare(b.part) || a.midi - b.midi);
}

type Add = (at: number, len: number, part: MusicPart, midi: number, vel: number) => void;

function comp(def: MusicDef, add: Add, sw: (b: number) => number, at: number, degree: number, soft: number, r: () => number): void {
  const ch = voiced(def, degree, def.root + 24);
  const p = def.comp.part;
  const v = 0.55 * soft;
  switch (def.comp.style) {
    case 'block':
      for (const m of ch) add(at, 1.9, p, m, v);
      for (const m of ch) add(at + sw(2.5), 1.4, p, m, v * 0.8);
      break;
    case 'offbeat':
      for (const beat of [1, 3]) for (const m of ch) add(at + beat, 0.6, p, m, v);
      for (const m of ch) add(at + sw(3.5), 0.4, p, m, v * 0.7);
      break;
    case 'stab':
      for (const beat of [0.5, 1.5, 2.5, 3.5]) for (const m of ch) add(at + sw(beat), 0.3, p, m, v * 0.9);
      break;
    case 'arp': {
      const tones = [...ch, ch[0]! + 12, ch[1]! + 12];
      const up = r() < 0.5;
      for (let i = 0; i < 8; i++) {
        const k = up ? i % tones.length : (tones.length - 1 - (i % tones.length) + tones.length) % tones.length;
        add(at + sw(i / 2), 0.45, p, tones[k]!, v * (i % 2 ? 0.75 : 0.95));
      }
      break;
    }
    case 'broken': {
      const lowRoot = stepMidi(def, degree) + 12;
      const order = [lowRoot, ch[1]!, ch[2]!, ch[0]! + 12, ch[2]!, ch[1]!, ch[0]! + 12, ch[2]!];
      for (let i = 0; i < 8; i++) add(at + sw(i / 2), i === 0 ? 3.5 : 1.2, p, order[i]!, v * (i === 0 ? 1 : 0.7));
      break;
    }
    case 'hold':
      for (const m of ch) add(at, BEATS_PER_BAR - 0.1, p, m, v);
      break;
  }
}

function bassBar(def: MusicDef, add: Add, sw: (b: number) => number, at: number, degree: number, next: number, soft: number): void {
  const root = stepMidi(def, degree);
  const fifth = stepMidi(def, degree + 4) - (stepMidi(def, degree + 4) - root >= 12 ? 12 : 0);
  const v = 0.85 * soft;
  switch (def.bass) {
    case 'none':
      return;
    case 'roots':
      add(at, 1.4, 'bass', root, v);
      add(at + sw(1.5), 0.4, 'bass', root, v * 0.7);
      add(at + 2, 1.4, 'bass', root, v * 0.9);
      add(at + sw(3.5), 0.4, 'bass', fifth, v * 0.7);
      return;
    case 'octaves':
      for (let i = 0; i < 8; i++) add(at + sw(i / 2), 0.4, 'bass', i % 2 ? root + 12 : root, v * (i % 2 ? 0.7 : 0.9));
      return;
    case 'pulse8':
      for (let i = 0; i < 8; i++) add(at + sw(i / 2), 0.42, 'bass', root, v * (i % 2 ? 0.65 : 0.85));
      return;
    case 'sub':
      add(at, BEATS_PER_BAR - 0.1, 'sub', root, v);
      return;
    case 'walk': {
      const target = stepMidi(def, next);
      const third = stepMidi(def, degree + 2);
      add(at, 0.95, 'bass', root, v);
      add(at + 1, 0.95, 'bass', third, v * 0.8);
      add(at + 2, 0.95, 'bass', fifth, v * 0.85);
      // A step into the next chord's root, from the scale note below it.
      const approach = target > root ? stepMidi(def, next - 1) : stepMidi(def, next + 1);
      add(at + 3, 0.95, 'bass', approach === target ? fifth : approach, v * 0.75);
      return;
    }
    case 'boombap':
      add(at, 0.75, 'bass', root, v);
      add(at + sw(1.5) + 0.25, 0.25, 'bass', root, v * 0.7);
      add(at + sw(2.5), 1.2, 'bass', root, v * 0.85);
      return;
  }
}

interface Motif {
  /** Starts (in beats within two bars) and lengths. */
  rhythm: { at: number; len: number }[];
  /** Scale steps from one note to the next. */
  steps: number[];
}

const RHYTHMS: { at: number; len: number }[][] = [
  [{ at: 0, len: 1 }, { at: 1, len: 0.5 }, { at: 1.5, len: 0.5 }, { at: 2, len: 1.5 }, { at: 4, len: 0.5 }, { at: 4.5, len: 0.5 }, { at: 5, len: 1 }, { at: 6, len: 2 }],
  [{ at: 0, len: 1.5 }, { at: 1.5, len: 0.5 }, { at: 2, len: 2 }, { at: 4, len: 1 }, { at: 5, len: 1 }, { at: 6, len: 1.5 }],
  [{ at: 0.5, len: 0.5 }, { at: 1, len: 0.5 }, { at: 1.5, len: 1 }, { at: 2.5, len: 1.5 }, { at: 4.5, len: 0.5 }, { at: 5, len: 0.5 }, { at: 5.5, len: 0.5 }, { at: 6, len: 2 }],
  [{ at: 0, len: 2 }, { at: 2, len: 1 }, { at: 3, len: 1 }, { at: 4, len: 3 }, { at: 7, len: 1 }],
];

function makeMotif(r: () => number): Motif {
  const rhythm = RHYTHMS[Math.floor(r() * RHYTHMS.length)]!;
  const steps = rhythm.map(() => {
    const x = r();
    return x < 0.3 ? 1 : x < 0.6 ? -1 : x < 0.75 ? 2 : x < 0.9 ? -2 : 0;
  });
  return { rhythm, steps };
}

/** One bar of melody: half of the two-bar motif, landing on chord notes on the strong beats. */
function melodyBar(def: MusicDef, add: Add, sw: (b: number) => number, at: number, degree: number, m: Motif, half: number, end: boolean): void {
  const centre = def.root + 36; // two octaves above the bass home note
  const chordPcs = chordSteps(def, degree).map((s) => ((stepMidi(def, s) % 12) + 12) % 12);
  // Work in scale steps so every note is in key.
  const toStep = (midi: number) => {
    let best = 0;
    let bestD = Infinity;
    for (let s = -14; s <= 28; s++) {
      const d = Math.abs(stepMidi(def, s) - midi);
      if (d < bestD) (best = s), (bestD = d);
    }
    return best;
  };
  const nearestChordStep = (s: number) => {
    for (let d = 0; d < 4; d++)
      for (const c of [s - d, s + d]) if (chordPcs.includes(((stepMidi(def, c) % 12) + 12) % 12)) return c;
    return s;
  };
  let step = nearestChordStep(toStep(centre));
  const notes = m.rhythm.filter((n) => Math.floor(n.at / BEATS_PER_BAR) === half);
  notes.forEach((n, i) => {
    const k = m.rhythm.indexOf(n);
    if (i > 0 || half === 1) step += m.steps[k]!;
    // Keep within about an octave of the centre.
    const low = toStep(centre - 7);
    const high = toStep(centre + 9);
    if (step < low) step += 7 * Math.ceil((low - step) / 7);
    if (step > high) step -= 7 * Math.ceil((step - high) / 7);
    const beat = n.at - half * BEATS_PER_BAR;
    if (beat % 2 === 0) step = nearestChordStep(step);
    const isLast = i === notes.length - 1;
    if (end && isLast) step = nearestChordStep(Math.round(step / 7) * 7); // settle on the home note
    add(at + sw(beat), Math.min(n.len, BEATS_PER_BAR - beat) * 0.92, def.lead!, stepMidi(def, step), beat % 2 === 0 ? 0.62 : 0.5);
  });
}
