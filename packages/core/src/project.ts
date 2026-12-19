import type { Background, Clip, ClipEffect, ClipKind, ClipSticker, Project, Ratio, TextStyle, Track, TrackKind, Transform } from './types';
import { normalizeVisualizer, type ClipVisualizer } from './visualizer';
import { constant } from './keyframes';
import { uid } from './time';

export const RATIOS: Record<Ratio, [number, number]> = {
  '16:9': [1920, 1080],
  '9:16': [1080, 1920],
  '1:1': [1080, 1080],
  '4:3': [1440, 1080],
  '3:4': [1080, 1440],
  '4:5': [1080, 1350],
  '21:9': [2520, 1080],
  '2:1': [2160, 1080],
};

export const RATIO_LIST = Object.keys(RATIOS) as Ratio[];

export function defaultBackground(): Background {
  return { kind: 'blur', color: '#000000', blur: 24 };
}

export function newTrack(kind: TrackKind): Track {
  return { id: uid('t'), kind, locked: false, hidden: false, muted: false };
}

export function createProject(name = 'Untitled project', ratio: Ratio = '16:9'): Project {
  const [width, height] = RATIOS[ratio];
  const now = Date.now();
  return {
    schema: 1,
    id: uid('p'),
    name,
    ratio,
    width,
    height,
    fps: 30,
    background: defaultBackground(),
    tracks: [newTrack('main')],
    clips: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function defaultTransform(): Transform {
  return { x: constant(0), y: constant(0), scale: constant(1), rotation: constant(0), opacity: constant(1) };
}

export function defaultText(content = 'Your text'): TextStyle {
  return {
    content,
    font: 'Inter',
    size: 96,
    color: '#ffffff',
    bold: true,
    italic: false,
    underline: false,
    align: 'center',
    letterSpacing: 0,
    lineHeight: 1.2,
    textCase: 'none',
    strokeColor: '#000000',
    strokeWidth: 0,
    background: null,
    bgOpacity: 1,
    bgRadius: 0.25,
    bgPadX: 0.3,
    bgPadY: 0.3,
    shadow: true,
    shadowColor: '#000000',
    shadowOpacity: 0.55,
    shadowBlur: 0.12,
    shadowDistance: 0.04,
    shadowAngle: 90,
    glow: 0,
    glowColor: '#ff4f73',
    curve: 0,
    highlight: null,
  };
}

/** Every text field except the words: what "apply style" copies between text clips. */
export function textAppearance(s: TextStyle): Omit<TextStyle, 'content' | 'spans'> {
  // Styled parts belong to the words they are on, so they stay with the text.
  const { content: _content, spans: _spans, ...rest } = s;
  return rest;
}

/** Fills in fields added since a text style was saved, and turns an old rgba() box colour into colour plus opacity. */
export function normalizeText(raw: Partial<TextStyle>): TextStyle {
  const s: TextStyle = { ...defaultText(), ...raw };
  if (s.background && !s.background.startsWith('#')) {
    const c = parseColor(s.background);
    s.background = c.hex;
    if (raw.bgOpacity === undefined) s.bgOpacity = c.alpha;
  }
  return s;
}

/** Reads #rgb, #rrggbb or rgb()/rgba() into #rrggbb plus alpha. Unknown input becomes black. */
export function parseColor(input: string): { hex: string; alpha: number } {
  const v = input.trim();
  const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  let m = /^#([0-9a-f]{3})$/i.exec(v);
  if (m) return { hex: '#' + m[1]!.split('').map((c) => c + c).join('').toLowerCase(), alpha: 1 };
  m = /^#([0-9a-f]{6})$/i.exec(v);
  if (m) return { hex: '#' + m[1]!.toLowerCase(), alpha: 1 };
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i.exec(v);
  if (m) {
    let a = 1;
    if (m[4] !== undefined) a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { hex: '#' + hex(+m[1]!) + hex(+m[2]!) + hex(+m[3]!), alpha: Math.max(0, Math.min(1, a)) };
  }
  return { hex: '#000000', alpha: 1 };
}

/** #rrggbb plus alpha as an rgba() string for canvas. */
export function rgba(hex: string, alpha: number): string {
  const { hex: h } = parseColor(hex);
  const n = parseInt(h.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, alpha))})`;
}

/** The words as they are shown for a text case. */
export function applyTextCase(content: string, mode: TextStyle['textCase']): string {
  switch (mode) {
    case 'upper':
      return content.toUpperCase();
    case 'lower':
      return content.toLowerCase();
    case 'title':
      return content.toLowerCase().replace(/(^|[\s\-/(\["“])(\p{L})/gu, (_m, pre: string, ch: string) => pre + ch.toUpperCase());
    default:
      return content;
  }
}

const DEFAULT_NAMES: Record<ClipKind, string> = {
  video: 'Clip',
  image: 'Clip',
  audio: 'Clip',
  text: 'Text',
  color: 'Color',
  sticker: 'Sticker',
  effect: 'Effect',
  filter: 'Filter',
  adjust: 'Adjust',
  compound: 'Compound clip',
  visualizer: 'Visualizer',
};

export interface ClipInit {
  name?: string;
  mediaId?: string;
  start?: number;
  duration?: number;
  inPoint?: number;
  text?: Partial<TextStyle>;
  color?: string;
  sticker?: ClipSticker;
  effect?: ClipEffect;
  filter?: { id: string; intensity: number };
  visualizer?: Partial<ClipVisualizer>;
}

export function createClip(kind: ClipKind, init: ClipInit = {}): Clip {
  const clip: Clip = {
    id: uid('c'),
    trackId: '',
    kind,
    name: init.name ?? DEFAULT_NAMES[kind],
    start: init.start ?? 0,
    duration: init.duration ?? (kind === 'video' || kind === 'image' || kind === 'audio' ? 5 : 3),
    inPoint: init.inPoint ?? 0,
    speed: 1,
    transform: defaultTransform(),
    volume: constant(1),
    fadeIn: 0,
    fadeOut: 0,
  };
  if (init.mediaId) clip.mediaId = init.mediaId;
  if (kind === 'text') clip.text = normalizeText(init.text ?? {});
  if (kind === 'color') clip.color = init.color ?? '#000000';
  if (kind === 'visualizer') clip.visualizer = normalizeVisualizer(init.visualizer);
  if (kind === 'sticker') clip.sticker = { ...(init.sticker ?? { id: 'smile' }) };
  if (kind === 'effect') clip.effect = { ...(init.effect ?? { id: 'blur', intensity: 0.5, speed: 0.5 }) };
  if (kind === 'filter') clip.filter = { id: init.filter?.id ?? 'vivid', intensity: { value: init.filter?.intensity ?? 0.8 } };
  return clip;
}

export function setRatio(p: Project, ratio: Ratio): void {
  const [w, h] = RATIOS[ratio];
  p.ratio = ratio;
  p.width = w;
  p.height = h;
}

/** Brings an older saved project up to the current schema. */
export function migrate(raw: unknown): Project {
  const p = raw as Project;
  if (!p || typeof p !== 'object' || !Array.isArray(p.tracks) || !Array.isArray(p.clips)) {
    throw new Error('Not a Clipora project');
  }
  if (!p.tracks.some((t) => t.kind === 'main')) p.tracks.push(newTrack('main'));
  if (!p.background) p.background = defaultBackground();
  if (!p.fps) p.fps = 30;
  for (const c of p.clips) if (c.kind === 'text') c.text = normalizeText(c.text ?? {});
  return p;
}
