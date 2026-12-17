/**
 * Relight: a light source added to a clip's picture. The light has a place on the picture, a colour, a brightness
 * and a size; the rest of the picture can be darkened so the light reads as the main one. When the clip has a person
 * matte (from Remove background), the light can fall mainly on the person.
 */
import type { Clip, ClipRelight } from './types';
import { hexToRgb } from './chroma';

export interface RelightPreset {
  id: string;
  name: string;
  x: number;
  y: number;
  color: string;
  strength: number;
  size: number;
  ambient: number;
}

/** Clipora's own light set-ups. */
export const RELIGHT_PRESETS: RelightPreset[] = [
  { id: 'soft', name: 'Soft key', x: 0.3, y: 0.28, color: '#fff1e0', strength: 0.55, size: 0.5, ambient: 0.25 },
  { id: 'window', name: 'Window', x: 0.08, y: 0.35, color: '#e6f0ff', strength: 0.6, size: 0.6, ambient: 0.4 },
  { id: 'golden', name: 'Golden hour', x: 0.88, y: 0.55, color: '#ffae55', strength: 0.7, size: 0.6, ambient: 0.3 },
  { id: 'moon', name: 'Moonlight', x: 0.75, y: 0.18, color: '#8fb3ff', strength: 0.55, size: 0.5, ambient: 0.55 },
  { id: 'spot', name: 'Spotlight', x: 0.5, y: 0.4, color: '#ffffff', strength: 0.8, size: 0.28, ambient: 0.7 },
  { id: 'pink', name: 'Neon pink', x: 0.08, y: 0.5, color: '#ff4fb8', strength: 0.75, size: 0.45, ambient: 0.45 },
  { id: 'cyan', name: 'Neon blue', x: 0.92, y: 0.5, color: '#3fd2ff', strength: 0.75, size: 0.45, ambient: 0.45 },
];

export const relightPresetById = (id: string | undefined) => RELIGHT_PRESETS.find((r) => r.id === id);

export const RELIGHT_SIZE_MIN = 0.1;
export const RELIGHT_SIZE_MAX = 1.2;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, Number.isFinite(v) ? v : a));

/** Puts a light set-up on a clip (keeping whether it lights only the person), or takes the light off. */
export function setRelight(c: Clip, presetId: string | null): boolean {
  if (c.kind !== 'video' && c.kind !== 'image') return false;
  if (!presetId) {
    if (!c.relight) return false;
    delete c.relight;
    return true;
  }
  const pr = relightPresetById(presetId);
  if (!pr) return false;
  const person = c.relight?.person;
  c.relight = { preset: pr.id, x: pr.x, y: pr.y, color: pr.color, strength: pr.strength, size: pr.size, ambient: pr.ambient };
  if (person) c.relight.person = true;
  return true;
}

/** Changes one setting of a clip's light; any change makes it a custom light. */
export function setRelightValue(c: Clip, key: 'x' | 'y' | 'strength' | 'size' | 'ambient', v: number): boolean;
export function setRelightValue(c: Clip, key: 'color', v: string): boolean;
export function setRelightValue(c: Clip, key: 'person', v: boolean): boolean;
export function setRelightValue(c: Clip, key: keyof Omit<ClipRelight, 'preset'>, v: number | string | boolean): boolean {
  const r = c.relight;
  if (!r) return false;
  if (key === 'color') {
    if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) return false;
    r.color = v.toLowerCase();
  } else if (key === 'person') {
    if (v) r.person = true;
    else delete r.person;
    return true;
  } else {
    const n = Number(v);
    r[key] = key === 'size' ? clamp(n, RELIGHT_SIZE_MIN, RELIGHT_SIZE_MAX) : key === 'x' || key === 'y' ? clamp(n, -0.2, 1.2) : clamp(n, 0, 1);
  }
  r.preset = 'custom';
  return true;
}

/** What the grading pass needs to draw a clip's light, or null when it has none. */
export interface GradeLight {
  x: number;
  y: number;
  /** 0 to 1 per channel. */
  color: [number, number, number];
  strength: number;
  size: number;
  ambient: number;
  person: boolean;
}

export function relightOf(c: Clip): GradeLight | null {
  const r = c.relight;
  if (!r || (r.strength <= 1e-3 && r.ambient <= 1e-3)) return null;
  const rgb = hexToRgb(r.color);
  return {
    x: r.x,
    y: r.y,
    color: rgb,
    strength: clamp(r.strength, 0, 1),
    size: clamp(r.size, RELIGHT_SIZE_MIN, RELIGHT_SIZE_MAX),
    ambient: clamp(r.ambient, 0, 1),
    person: !!r.person,
  };
}

/**
 * The light's effect on one colour (0 to 1 per channel) at a place on the picture, the same sum the GPU pass makes.
 * `aspect` is the picture's width over its height; `onPerson` is the person matte there (1 without one).
 */
export function lightPixel(rgb: [number, number, number], u: number, v: number, aspect: number, L: GradeLight, onPerson = 1): [number, number, number] {
  const dx = (u - L.x) * aspect;
  const dy = v - L.y;
  const fall = Math.exp(-(dx * dx + dy * dy) / (L.size * L.size));
  const reach = fall * (L.person ? 0.3 + 0.7 * onPerson : 1);
  const dark = 1 - L.ambient * (1 - reach) * 0.75;
  return rgb.map((c, i) => {
    const lit = c * dark;
    return Math.max(0, Math.min(1, lit + lit * L.color[i]! * L.strength * reach * 1.4 + L.color[i]! * L.strength * reach * 0.06));
  }) as [number, number, number];
}
