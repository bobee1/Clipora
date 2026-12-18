import type { TextExtrude, TextFill, TextOutline2, TextStyle, WordArtLook } from './types';

export interface WordArtDef {
  id: string;
  label: string;
  look: WordArtLook;
}

const look = (l: Partial<WordArtLook> & { color: string }): WordArtLook => ({
  strokeColor: '#000000',
  strokeWidth: 0,
  glow: 0,
  glowColor: '#ffffff',
  fill: null,
  outline2: null,
  extrude: null,
  ...l,
});
const grad = (angle: number, ...stops: string[]): TextFill => ({ stops, angle });

/** Clipora's own word art styles: gradient fills, double outlines, 3D sides and glows. */
export const WORD_ART: WordArtDef[] = [
  { id: 'sunset', label: 'Sunset', look: look({ color: '#ff6a3d', fill: grad(90, '#ffd34d', '#ff6a3d', '#e8365d'), strokeColor: '#ffffff', strokeWidth: 3 }) },
  { id: 'ocean', label: 'Ocean', look: look({ color: '#2f9be0', fill: grad(90, '#7cf0ff', '#2f6fe0'), strokeColor: '#0b1d4a', strokeWidth: 4 }) },
  { id: 'candy', label: 'Candy', look: look({ color: '#e08cf0', fill: grad(0, '#ff9de2', '#b46bff'), strokeColor: '#ffffff', strokeWidth: 4, outline2: { color: '#5a1f8c', width: 3 } }) },
  { id: 'gold', label: 'Gold', look: look({ color: '#e0a526', fill: grad(90, '#fff1a8', '#e0a526', '#9a6400'), strokeColor: '#3a2400', strokeWidth: 3, extrude: { color: '#3a2400', depth: 0.06, angle: 60 } }) },
  { id: 'neon', label: 'Neon', look: look({ color: '#ffffff', strokeColor: '#39ff88', strokeWidth: 2, glow: 0.35, glowColor: '#39ff88' }) },
  { id: 'comic', label: 'Comic', look: look({ color: '#ffe14d', strokeColor: '#000000', strokeWidth: 5, extrude: { color: '#000000', depth: 0.08, angle: 45 } }) },
  { id: 'retro', label: 'Retro', look: look({ color: '#ff8f67', fill: grad(90, '#ffc371', '#ff5f6d'), strokeColor: '#2b1055', strokeWidth: 3, extrude: { color: '#2b1055', depth: 0.1, angle: 45 } }) },
  { id: 'mint', label: 'Mint', look: look({ color: '#3ddc97', fill: grad(90, '#e2fff1', '#3ddc97'), strokeColor: '#0b3d2c', strokeWidth: 4, outline2: { color: '#ffffff', width: 3 } }) },
  { id: 'fire', label: 'Fire', look: look({ color: '#ff8a00', fill: grad(270, '#d1001f', '#ff8a00', '#fff3b0'), strokeColor: '#3b0008', strokeWidth: 2, glow: 0.25, glowColor: '#ff5a00' }) },
  { id: 'ice', label: 'Ice', look: look({ color: '#a6e3ff', fill: grad(90, '#ffffff', '#a6e3ff', '#4aa8ff'), strokeColor: '#0a2a4a', strokeWidth: 3, glow: 0.2, glowColor: '#a6e3ff' }) },
  { id: 'chrome', label: 'Chrome', look: look({ color: '#b8bcc4', fill: grad(90, '#ffffff', '#7d838d', '#f2f2f2'), strokeColor: '#25282e', strokeWidth: 3 }) },
  { id: 'block', label: 'Block', look: look({ color: '#ffffff', extrude: { color: '#e8365d', depth: 0.12, angle: 45 } }) },
];

export function wordArtDef(id: string | null | undefined): WordArtDef | undefined {
  return id ? WORD_ART.find((d) => d.id === id) : undefined;
}

/** The parts of a text's look that word art sets. */
export function artLookOf(s: TextStyle): WordArtLook {
  return {
    color: s.color,
    strokeColor: s.strokeColor,
    strokeWidth: s.strokeWidth,
    glow: s.glow,
    glowColor: s.glowColor,
    fill: s.fill ? { stops: [...s.fill.stops], angle: s.fill.angle } : null,
    outline2: s.outline2 ? { ...s.outline2 } : null,
    extrude: s.extrude ? { ...s.extrude } : null,
  };
}

function setLook(s: TextStyle, l: WordArtLook): void {
  s.color = l.color;
  s.strokeColor = l.strokeColor;
  s.strokeWidth = l.strokeWidth;
  s.glow = l.glow;
  s.glowColor = l.glowColor;
  s.fill = l.fill ? { stops: [...l.fill.stops], angle: l.fill.angle } : null;
  s.outline2 = l.outline2 ? { ...l.outline2 } : null;
  s.extrude = l.extrude ? { ...l.extrude } : null;
}

/** Puts a word art style on a text, or with null takes it off and brings back the look from before. */
export function applyWordArt(s: TextStyle, id: string | null): void {
  if (!id) {
    if (s.wordArt?.was) setLook(s, s.wordArt.was);
    delete s.wordArt;
    return;
  }
  const def = wordArtDef(id);
  if (!def) return;
  const was = s.wordArt?.was ?? artLookOf(s);
  setLook(s, def.look);
  s.wordArt = { id, was };
}

/** Where a gradient at this angle starts and ends across a box w by h centred on 0, so it spans the box corner to corner. */
export function gradientLine(angle: number, w: number, h: number): { x0: number; y0: number; x1: number; y1: number } {
  const a = (angle * Math.PI) / 180;
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  const half = Math.abs((w / 2) * dx) + Math.abs((h / 2) * dy);
  return { x0: -dx * half, y0: -dy * half, x1: dx * half, y1: dy * half };
}

function rgbOf(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  return [parseInt(f.slice(0, 2), 16), parseInt(f.slice(2, 4), 16), parseInt(f.slice(4, 6), 16)];
}

/** The gradient's colour at t (0 first colour, 1 last), stops evenly spaced. */
export function gradientAt(fill: TextFill, t: number): [number, number, number] {
  const n = fill.stops.length;
  if (n === 1) return rgbOf(fill.stops[0]!);
  const x = Math.min(1, Math.max(0, t)) * (n - 1);
  const i = Math.min(n - 2, Math.floor(x));
  const f = x - i;
  const a = rgbOf(fill.stops[i]!);
  const b = rgbOf(fill.stops[i + 1]!);
  return [0, 1, 2].map((j) => Math.round(a[j]! + (b[j]! - a[j]!) * f)) as [number, number, number];
}

/** Offsets for the copies that build a 3D side, one per pixel of depth, deepest first. */
export function extrudeSteps(e: TextExtrude, px: number): { x: number; y: number }[] {
  const depth = e.depth * px;
  const n = Math.max(0, Math.min(120, Math.round(depth)));
  const a = (e.angle * Math.PI) / 180;
  const out: { x: number; y: number }[] = [];
  for (let i = n; i >= 1; i--) out.push({ x: (Math.cos(a) * depth * i) / n, y: (Math.sin(a) * depth * i) / n });
  return out;
}

export function setFillStops(s: TextStyle, stops: string[]): void {
  if (s.fill) s.fill = { ...s.fill, stops };
}
export type { TextFill, TextOutline2, TextExtrude };
