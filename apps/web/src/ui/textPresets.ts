import type { TextStyle } from '@clipora/core';

export interface TextPreset {
  name: string;
  style: Partial<TextStyle>;
}

/** Starting styles for new text. Every one is fully editable after it is added. */
export const TEXT_PRESETS: TextPreset[] = [
  { name: 'Default', style: { content: 'Your text', font: 'Inter', size: 96, bold: true } },
  { name: 'Headline', style: { content: 'BIG HEADLINE', font: 'Montserrat', size: 130, bold: true, strokeWidth: 6, strokeColor: '#000000' } },
  { name: 'Subtitle', style: { content: 'Subtitle line', font: 'Inter', size: 64, bold: false, shadow: false, background: '#000000', bgOpacity: 0.6 } },
  { name: 'Retro', style: { content: 'RETRO', font: 'Bebas Neue', size: 170, bold: false, color: '#ffcf3f', strokeWidth: 5, strokeColor: '#d93b3b' } },
  { name: 'Elegant', style: { content: 'Elegant', font: 'Playfair Display', size: 110, bold: false, italic: true, color: '#f5e6c8' } },
  { name: 'Marker', style: { content: 'Note this!', font: 'Permanent Marker', size: 100, bold: false, color: '#ff4f73' } },
  { name: 'Handwritten', style: { content: 'hello there', font: 'Caveat', size: 130, bold: true, color: '#ffffff' } },
  { name: 'Cinema', style: { content: 'THE STORY', font: 'Oswald', size: 96, bold: false, letterSpacing: 18, color: '#f0f0f0' } },
  { name: 'Script', style: { content: 'Sweet days', font: 'Pacifico', size: 104, bold: false, color: '#ffffff', strokeWidth: 4, strokeColor: '#ff4f73' } },
  { name: 'Label', style: { content: 'NEW', font: 'Archivo Black', size: 80, bold: false, color: '#111111', background: '#ffe14d', shadow: false } },
  { name: 'Poster', style: { content: 'POSTER', font: 'Anton', size: 160, bold: false, color: '#ffffff', shadow: true } },
  { name: 'Neon', style: { content: 'NEON', font: 'Montserrat', size: 120, bold: true, color: '#e8fff9', shadow: false, glow: 0.35, glowColor: '#21e6c1' } },
  { name: 'Arc', style: { content: 'ON THE ROAD', font: 'Oswald', size: 96, bold: true, color: '#ffffff', letterSpacing: 6, curve: 40 } },
  { name: 'Pill', style: { content: 'Tap to follow', font: 'Poppins', size: 64, bold: true, color: '#111111', background: '#ffffff', bgOpacity: 1, bgRadius: 1, bgPadX: 0.6, bgPadY: 0.35, shadow: false } },
  { name: 'Soft', style: { content: 'soft & simple', font: 'Poppins', size: 84, bold: false, color: '#e9e3ff' } },
];
