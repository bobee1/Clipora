import type { Clip } from './types';

/**
 * Makeup, in the Retouch tab: lipstick, blush, brows, eye shadow and eyeliner drawn on each face the face finder found,
 * every one with an amount (0 off to 100) and a colour. The colour is laid over the skin's own light and shade, so it
 * reads as makeup rather than paint. Looks set several parts at once.
 */
export const MAKEUP_PARTS = ['lipstick', 'blush', 'brows', 'shadow', 'liner'] as const;
export type MakeupPart = (typeof MAKEUP_PARTS)[number];

export interface MakeupLayer {
  amount: number;
  color: string;
}
export type ClipMakeup = Partial<Record<MakeupPart, MakeupLayer>>;

export interface MakeupItem {
  key: MakeupPart;
  label: string;
  /** The colour a part starts with. */
  color: string;
  /** Ready colours to pick from. */
  colors: string[];
}

export const MAKEUP_ITEMS: readonly MakeupItem[] = [
  { key: 'lipstick', label: 'Lipstick', color: '#c2304a', colors: ['#c2304a', '#e0586b', '#a8233a', '#d9707a', '#8a2440', '#b5563f', '#e2867f', '#6e1f2e'] },
  { key: 'blush', label: 'Blush', color: '#e8798a', colors: ['#e8798a', '#f2a08f', '#d9667a', '#f0b2a4', '#c8705c', '#e58fae'] },
  { key: 'brows', label: 'Brows', color: '#4a3426', colors: ['#4a3426', '#2c211b', '#6b4a33', '#8a6a4c', '#1e1a18', '#a5805d'] },
  { key: 'shadow', label: 'Eye shadow', color: '#9a6a5a', colors: ['#9a6a5a', '#b9846c', '#6e5a7a', '#5a6e8a', '#8a7a5a', '#b07a8a', '#4a4a52'] },
  { key: 'liner', label: 'Eyeliner', color: '#1b1716', colors: ['#1b1716', '#3a2a22', '#1f2a44', '#2f3d2a'] },
];

export interface MakeupLook {
  id: string;
  name: string;
  layers: ClipMakeup;
}

export const MAKEUP_LOOKS: readonly MakeupLook[] = [
  { id: 'fresh', name: 'Fresh', layers: { lipstick: { amount: 30, color: '#e2867f' }, blush: { amount: 30, color: '#f2a08f' }, brows: { amount: 20, color: '#6b4a33' } } },
  { id: 'rosy', name: 'Rosy', layers: { lipstick: { amount: 50, color: '#e0586b' }, blush: { amount: 50, color: '#e8798a' }, shadow: { amount: 25, color: '#b07a8a' } } },
  { id: 'classic', name: 'Classic red', layers: { lipstick: { amount: 75, color: '#a8233a' }, blush: { amount: 25, color: '#d9667a' }, brows: { amount: 40, color: '#4a3426' }, liner: { amount: 55, color: '#1b1716' } } },
  { id: 'smoky', name: 'Smoky', layers: { lipstick: { amount: 35, color: '#b5563f' }, brows: { amount: 45, color: '#2c211b' }, shadow: { amount: 70, color: '#4a4a52' }, liner: { amount: 70, color: '#1b1716' } } },
  { id: 'berry', name: 'Berry', layers: { lipstick: { amount: 70, color: '#8a2440' }, blush: { amount: 35, color: '#e58fae' }, shadow: { amount: 40, color: '#6e5a7a' } } },
];

const HEX = /^#[0-9a-f]{6}$/i;
const itemOf = (k: MakeupPart) => MAKEUP_ITEMS.find((i) => i.key === k)!;

function canMakeup(c: Clip): boolean {
  return c.kind === 'video' || c.kind === 'image';
}

/** Sets a part's amount, starting it with its usual colour; 0 takes it off, and nothing left takes the makeup off. */
export function setMakeup(c: Clip, part: MakeupPart, amount: number): boolean {
  if (!canMakeup(c) || !MAKEUP_PARTS.includes(part) || !Number.isFinite(amount)) return false;
  const v = Math.round(Math.max(0, Math.min(100, amount)));
  const cur = c.makeup?.[part];
  if ((cur?.amount ?? 0) === v) return false;
  const m: ClipMakeup = { ...(c.makeup ?? {}) };
  if (v) m[part] = { amount: v, color: cur?.color ?? itemOf(part).color };
  else delete m[part];
  if (Object.keys(m).length) c.makeup = m;
  else delete c.makeup;
  return true;
}

/** Sets a part's colour (a #rrggbb), turning the part on at half strength if it was off. */
export function setMakeupColor(c: Clip, part: MakeupPart, color: string): boolean {
  if (!canMakeup(c) || !MAKEUP_PARTS.includes(part) || !HEX.test(color)) return false;
  const col = color.toLowerCase();
  const cur = c.makeup?.[part];
  if (cur?.color === col) return false;
  c.makeup = { ...(c.makeup ?? {}), [part]: { amount: cur?.amount || 50, color: col } };
  return true;
}

export function applyMakeupLook(c: Clip, id: string | null): boolean {
  if (!canMakeup(c)) return false;
  if (!id) {
    if (!c.makeup) return false;
    delete c.makeup;
    return true;
  }
  const look = MAKEUP_LOOKS.find((l) => l.id === id);
  if (!look) return false;
  c.makeup = JSON.parse(JSON.stringify(look.layers)) as ClipMakeup;
  return true;
}

export function makeupActive(m: ClipMakeup | undefined): m is ClipMakeup {
  return !!m && MAKEUP_PARTS.some((k) => (m[k]?.amount ?? 0) > 0);
}

/** Which look the makeup matches exactly, if any. */
export function makeupLookOf(m: ClipMakeup | undefined): string | null {
  if (!makeupActive(m)) return null;
  for (const l of MAKEUP_LOOKS) {
    const same = MAKEUP_PARTS.every((k) => {
      const a = l.layers[k], b = m[k];
      return (a?.amount ?? 0) === (b?.amount ?? 0) && (!a || a.color === b?.color);
    });
    if (same) return l.id;
  }
  return null;
}

/** A #rrggbb colour as 0 to 1 channels. */
export function makeupRgb(hex: string): [number, number, number] {
  const h = HEX.test(hex) ? hex : '#000000';
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
}

/**
 * How one pixel takes a makeup colour (0 to 1 channels), the way the shader does it: the colour is lit by the
 * pixel's own brightness, so highlights and shadows on the lips or cheeks stay, with the brightest shine kept a
 * little white, then mixed in by the amount and mask.
 */
export function tintPixel(rgb: [number, number, number], color: [number, number, number], weight: number): [number, number, number] {
  const l = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
  const k = Math.max(0, Math.min(1, weight));
  const e = Math.max(0, Math.min(1, (l - 0.78) / 0.2));
  const shine = e * e * (3 - 2 * e) * 0.35;
  return rgb.map((v, i) => {
    const lit = Math.max(0, Math.min(1, color[i]! * (0.4 + 1.35 * l)));
    const tinted = lit + (1 - lit) * shine;
    return v + (tinted - v) * k;
  }) as [number, number, number];
}
