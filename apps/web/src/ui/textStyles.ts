import type { TextStyle } from '@clipora/core';

export interface TextLook {
  name: string;
  look: Partial<TextStyle>;
}

/** Fields a look sets. Anything a look leaves out goes back to plain, so looks never pile up. */
const PLAIN: Partial<TextStyle> = {
  color: '#ffffff',
  strokeWidth: 0,
  strokeColor: '#000000',
  background: null,
  bgOpacity: 1,
  shadow: false,
  glow: 0,
};

const look = (name: string, l: Partial<TextStyle>): TextLook => ({ name, look: { ...PLAIN, ...l } });

/** One-tap colour looks for text. They change colours, outline, box, shadow and glow, and keep the words, font and size. */
export const TEXT_LOOKS: TextLook[] = [
  look('Plain', {}),
  look('Soft shadow', { shadow: true, shadowColor: '#000000', shadowOpacity: 0.55, shadowBlur: 0.12, shadowDistance: 0.04, shadowAngle: 90 }),
  look('Outline', { strokeWidth: 5, strokeColor: '#000000' }),
  look('Black on white', { color: '#111111', background: '#ffffff', bgOpacity: 1 }),
  look('Caption box', { background: '#000000', bgOpacity: 0.6 }),
  look('Yellow outline', { color: '#ffe14d', strokeWidth: 5, strokeColor: '#111111' }),
  look('Pink pop', { color: '#ffffff', strokeWidth: 6, strokeColor: '#ff4f73', shadow: true, shadowColor: '#7a1030', shadowOpacity: 0.9, shadowBlur: 0, shadowDistance: 0.06, shadowAngle: 45 }),
  look('Neon', { color: '#e8fff9', glow: 0.35, glowColor: '#21e6c1' }),
  look('Sunset', { color: '#ffd166', strokeWidth: 3, strokeColor: '#e4572e', shadow: true, shadowColor: '#000000', shadowOpacity: 0.5, shadowBlur: 0.1, shadowDistance: 0.05, shadowAngle: 90 }),
  look('Hard shadow', { shadow: true, shadowColor: '#000000', shadowOpacity: 1, shadowBlur: 0, shadowDistance: 0.07, shadowAngle: 45 }),
  look('Label', { color: '#111111', background: '#ffe14d', bgOpacity: 1 }),
  look('Glass', { color: '#ffffff', background: '#ffffff', bgOpacity: 0.22, shadow: true, shadowColor: '#000000', shadowOpacity: 0.35, shadowBlur: 0.15, shadowDistance: 0.02, shadowAngle: 90 }),
  look('Purple glow', { color: '#ffffff', glow: 0.3, glowColor: '#8b5cf6', strokeWidth: 2, strokeColor: '#3b1d8f' }),
  look('Red box', { color: '#ffffff', background: '#e23b3b', bgOpacity: 1 }),
];

/** CSS that gives a small swatch roughly the same look, for the picker. */
export function lookPreviewCss(l: Partial<TextStyle>): Record<string, string> {
  const css: Record<string, string> = { color: l.color ?? '#ffffff' };
  if (l.background) css.background = hexA(l.background, l.bgOpacity ?? 1);
  if (l.strokeWidth) css.WebkitTextStroke = `${Math.min(1.6, l.strokeWidth / 3)}px ${l.strokeColor}`;
  const shadows: string[] = [];
  if (l.glow) shadows.push(`0 0 6px ${l.glowColor}`, `0 0 10px ${l.glowColor}`);
  if (l.shadow) {
    const a = ((l.shadowAngle ?? 90) * Math.PI) / 180;
    const d = (l.shadowDistance ?? 0.04) * 28;
    shadows.push(`${(Math.cos(a) * d).toFixed(1)}px ${(Math.sin(a) * d).toFixed(1)}px ${((l.shadowBlur ?? 0.1) * 28).toFixed(1)}px ${hexA(l.shadowColor ?? '#000000', l.shadowOpacity ?? 0.5)}`);
  }
  if (shadows.length) css.textShadow = shadows.join(', ');
  return css;
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
