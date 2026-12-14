import type { Background, Clip, ClipKind, Project, Ratio, TextStyle, Track, TrackKind, Transform } from './types';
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
    strokeColor: '#000000',
    strokeWidth: 0,
    background: null,
    shadow: true,
  };
}

export interface ClipInit {
  name?: string;
  mediaId?: string;
  start?: number;
  duration?: number;
  inPoint?: number;
  text?: Partial<TextStyle>;
  color?: string;
}

export function createClip(kind: ClipKind, init: ClipInit = {}): Clip {
  const clip: Clip = {
    id: uid('c'),
    trackId: '',
    kind,
    name: init.name ?? (kind === 'text' ? 'Text' : kind === 'color' ? 'Color' : 'Clip'),
    start: init.start ?? 0,
    duration: init.duration ?? (kind === 'text' ? 3 : 5),
    inPoint: init.inPoint ?? 0,
    speed: 1,
    transform: defaultTransform(),
    volume: constant(1),
    fadeIn: 0,
    fadeOut: 0,
  };
  if (init.mediaId) clip.mediaId = init.mediaId;
  if (kind === 'text') clip.text = { ...defaultText(), ...init.text };
  if (kind === 'color') clip.color = init.color ?? '#000000';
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
  return p;
}
