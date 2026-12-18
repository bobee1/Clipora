/**
 * The brand kit: a person's own colours, fonts, logos and saved text styles, kept in their browser and offered in
 * every project. This file holds the rules that don't need a browser: keeping the colour list tidy, taking a text's
 * look without its words, and placing a logo in a corner of the frame.
 */
import { createClip, normalizeText } from './project';
import { constant } from './keyframes';
import type { Clip, TextStyle } from './types';

export type LogoCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export const LOGO_CORNERS: LogoCorner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

/** A text look the person saved: everything about the letters except the words. */
export interface BrandTextStyle {
  id: string;
  name: string;
  style: Partial<TextStyle>;
}

export interface BrandKit {
  /** #rrggbb, in the order they were added. */
  colors: string[];
  /** The font for titles and the font for other text; null uses the editor's own. */
  headingFont: string | null;
  bodyFont: string | null;
  styles: BrandTextStyle[];
  /** Where a logo goes, how big (its longer side as a share of the frame's shorter side) and how see-through. */
  logoCorner: LogoCorner;
  logoSize: number;
  logoOpacity: number;
}

export const BRAND_MAX_COLORS = 16;
export const BRAND_MAX_STYLES = 24;
export const LOGO_SIZE_MIN = 0.06;
export const LOGO_SIZE_MAX = 0.5;
/** The gap between a logo and the frame's edges, as a share of the frame's shorter side. */
export const LOGO_MARGIN = 0.04;

export function emptyBrandKit(): BrandKit {
  return { colors: [], headingFont: null, bodyFont: null, styles: [], logoCorner: 'top-right', logoSize: 0.16, logoOpacity: 1 };
}

/** '#ABC', 'abc', '#aabbcc' all become '#aabbcc'; anything else is null. */
export function brandColor(raw: string): string | null {
  let s = raw.trim().toLowerCase();
  if (!s.startsWith('#')) s = '#' + s;
  if (/^#[0-9a-f]{3}$/.test(s)) s = '#' + s[1]! + s[1]! + s[2]! + s[2]! + s[3]! + s[3]!;
  return /^#[0-9a-f]{6}$/.test(s) ? s : null;
}

/** Adds a colour once; the list is capped, keeping the first ones. Returns the new list. */
export function addBrandColor(colors: string[], raw: string): string[] {
  const c = brandColor(raw);
  if (!c || colors.includes(c) || colors.length >= BRAND_MAX_COLORS) return colors;
  return [...colors, c];
}

export function removeBrandColor(colors: string[], raw: string): string[] {
  const c = brandColor(raw);
  return colors.filter((x) => x !== c);
}

/** Brings a kit read from storage (maybe from an older version, maybe damaged) into shape. */
export function normalizeBrandKit(raw: unknown): BrandKit {
  const k = emptyBrandKit();
  if (!raw || typeof raw !== 'object') return k;
  const r = raw as Partial<BrandKit>;
  if (Array.isArray(r.colors)) for (const c of r.colors) if (typeof c === 'string') k.colors = addBrandColor(k.colors, c);
  if (typeof r.headingFont === 'string' && r.headingFont) k.headingFont = r.headingFont;
  if (typeof r.bodyFont === 'string' && r.bodyFont) k.bodyFont = r.bodyFont;
  if (Array.isArray(r.styles))
    k.styles = r.styles
      .filter((s): s is BrandTextStyle => !!s && typeof s === 'object' && typeof s.id === 'string' && !!s.style && typeof s.style === 'object')
      .slice(0, BRAND_MAX_STYLES)
      .map((s) => ({ id: s.id, name: typeof s.name === 'string' && s.name.trim() ? s.name.trim().slice(0, 40) : 'Style', style: textLook(s.style) }));
  if (r.logoCorner && LOGO_CORNERS.includes(r.logoCorner)) k.logoCorner = r.logoCorner;
  if (typeof r.logoSize === 'number' && Number.isFinite(r.logoSize)) k.logoSize = clampLogoSize(r.logoSize);
  if (typeof r.logoOpacity === 'number' && Number.isFinite(r.logoOpacity)) k.logoOpacity = Math.min(1, Math.max(0.1, r.logoOpacity));
  return k;
}

export function clampLogoSize(v: number): number {
  return Math.round(Math.min(LOGO_SIZE_MAX, Math.max(LOGO_SIZE_MIN, v)) * 1000) / 1000;
}

/**
 * A text's look without its words, so it can go on any other text. Caption-only settings (the word being spoken,
 * karaoke) stay with captions, and a word art style keeps its look but not the memory of what was there before it.
 */
export function textLook(style: Partial<TextStyle>): Partial<TextStyle> {
  const full = normalizeText(style);
  const { content: _content, highlight: _highlight, karaoke: _karaoke, wordArt, ...look } = full;
  const out: Partial<TextStyle> = structuredClone(look);
  if (wordArt) out.wordArt = { id: wordArt.id, was: structuredClone(wordArt.was) };
  return out;
}

/** Puts a saved look on a text, keeping its words (and captions keep their spoken-word colour). */
export function applyTextLook(target: TextStyle, look: Partial<TextStyle>): TextStyle {
  const keep = { content: target.content, highlight: target.highlight, karaoke: target.karaoke };
  const next = normalizeText({ ...target, ...structuredClone(textLook(look)), ...keep });
  if (keep.karaoke === undefined) delete next.karaoke;
  return next;
}

/** A name for a saved style that isn't taken yet: "Style 1", "Style 2"… */
export function nextStyleName(styles: BrandTextStyle[], base = 'Style'): string {
  const taken = new Set(styles.map((s) => s.name));
  for (let i = 1; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`;
}

/**
 * Where a logo of picture size lw×lh sits in a W×H frame: its scale (1 fills the frame as a picture would) and its
 * centre's offset from the frame's centre as shares of the frame's width and height.
 */
export function logoPlacement(W: number, H: number, lw: number, lh: number, corner: LogoCorner, size: number): { x: number; y: number; scale: number } {
  const short = Math.min(W, H);
  const a = lw > 0 && lh > 0 ? lw / lh : 1;
  const want = clampLogoSize(size) * short;
  const tw = a >= 1 ? want : want * a;
  const th = a >= 1 ? want / a : want;
  const fw = Math.min(W, H * a);
  const m = LOGO_MARGIN * short;
  const dx = W / 2 - m - tw / 2;
  const dy = H / 2 - m - th / 2;
  const left = corner.endsWith('left');
  const top = corner.startsWith('top');
  return { x: ((left ? -1 : 1) * dx) / W, y: ((top ? -1 : 1) * dy) / H, scale: tw / fw };
}

/** A logo clip for the whole length given, in its corner, ready for an overlay track. */
export function logoClip(mediaId: string, name: string, W: number, H: number, lw: number, lh: number, kit: Pick<BrandKit, 'logoCorner' | 'logoSize' | 'logoOpacity'>, length: number): Clip {
  const clip = createClip('image', { mediaId, name, duration: Math.max(0.5, length) });
  const at = logoPlacement(W, H, lw, lh, kit.logoCorner, kit.logoSize);
  clip.transform.x = constant(at.x);
  clip.transform.y = constant(at.y);
  clip.transform.scale = constant(at.scale);
  clip.transform.opacity = constant(kit.logoOpacity);
  return clip;
}
