/**
 * Reading a font file's own names, so an imported font shows under the name its maker gave it.
 * Handles plain TrueType and OpenType files (and a decompressed WOFF table set, see fromWoffTables).
 */

export type FontFormat = 'truetype' | 'opentype' | 'woff' | 'woff2';

export interface FontNames {
  /** The family, from the typographic family name (16) or the family name (1). */
  family: string;
  /** The style, from the typographic subfamily (17) or the subfamily (2), such as Bold Italic. */
  style: string;
  /** The full name (4), when given. */
  full: string;
}

/** What kind of font file the bytes hold, from its first four bytes, or null. */
export function fontFormat(b: Uint8Array): FontFormat | null {
  if (b.length < 12) return null;
  const tag = String.fromCharCode(b[0]!, b[1]!, b[2]!, b[3]!);
  if (tag === 'wOFF') return 'woff';
  if (tag === 'wOF2') return 'woff2';
  if (tag === 'OTTO') return 'opentype';
  if (tag === 'true' || (b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0)) return 'truetype';
  return null;
}

const u16 = (b: Uint8Array, o: number) => (b[o]! << 8) | b[o + 1]!;
const u32 = (b: Uint8Array, o: number) => ((b[o]! << 24) >>> 0) + (b[o + 1]! << 16) + (b[o + 2]! << 8) + b[o + 3]!;

/** Finds a table in a plain sfnt font: its offset and length, or null. */
export function sfntTable(b: Uint8Array, tag: string): { offset: number; length: number } | null {
  if (b.length < 12) return null;
  const n = u16(b, 4);
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16;
    if (r + 16 > b.length) return null;
    const t = String.fromCharCode(b[r]!, b[r + 1]!, b[r + 2]!, b[r + 3]!);
    if (t === tag) {
      const offset = u32(b, r + 8), length = u32(b, r + 12);
      if (offset + length > b.length) return null;
      return { offset, length };
    }
  }
  return null;
}

/** Reads the names out of a 'name' table. */
export function readNameTable(t: Uint8Array): FontNames | null {
  if (t.length < 6) return null;
  const count = u16(t, 2);
  const strings = u16(t, 4);
  // For each name id, the best record found: Windows Unicode English first, then any Unicode, then Mac Roman.
  const best = new Map<number, { score: number; text: string }>();
  for (let i = 0; i < count; i++) {
    const r = 6 + i * 12;
    if (r + 12 > t.length) break;
    const platform = u16(t, r), encoding = u16(t, r + 2), lang = u16(t, r + 4), id = u16(t, r + 6), len = u16(t, r + 8), off = u16(t, r + 10);
    if (![1, 2, 4, 16, 17].includes(id)) continue;
    const s = strings + off;
    if (s + len > t.length) continue;
    let text = '';
    let score = 0;
    if (platform === 3 || platform === 0) {
      for (let k = 0; k + 1 < len; k += 2) text += String.fromCharCode(u16(t, s + k));
      score = platform === 3 && (encoding === 1 || encoding === 10) ? (lang === 0x409 ? 3 : 2) : 1;
    } else if (platform === 1 && encoding === 0) {
      for (let k = 0; k < len; k++) text += String.fromCharCode(t[s + k]!);
      score = lang === 0 ? 1 : 0.5;
    } else continue;
    text = cleanName(text);
    if (!text) continue;
    const had = best.get(id);
    if (!had || score > had.score) best.set(id, { score, text });
  }
  const get = (id: number) => best.get(id)?.text ?? '';
  const family = get(16) || get(1);
  if (!family) return null;
  return { family, style: get(17) || get(2) || 'Regular', full: get(4) || family };
}

/** The names in a plain TrueType or OpenType file, or null. */
export function fontNames(b: Uint8Array): FontNames | null {
  const f = fontFormat(b);
  if (f !== 'truetype' && f !== 'opentype') return null;
  const t = sfntTable(b, 'name');
  return t ? readNameTable(b.subarray(t.offset, t.offset + t.length)) : null;
}

/** Where the name table sits in a WOFF file: its offset, compressed length and full length, or null. */
export function woffNameEntry(b: Uint8Array): { offset: number; compLength: number; origLength: number } | null {
  if (fontFormat(b) !== 'woff' || b.length < 44) return null;
  const n = u16(b, 12);
  for (let i = 0; i < n; i++) {
    const r = 44 + i * 20;
    if (r + 20 > b.length) return null;
    const t = String.fromCharCode(b[r]!, b[r + 1]!, b[r + 2]!, b[r + 3]!);
    if (t === 'name') {
      const offset = u32(b, r + 4), compLength = u32(b, r + 8), origLength = u32(b, r + 12);
      if (offset + compLength > b.length) return null;
      return { offset, compLength, origLength };
    }
  }
  return null;
}

/** Strips control characters and extra spaces from a name. */
export function cleanName(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 64);
}

/** A family name from a file name, when the file has none of its own: "My_Font-Bold.ttf" gives "My Font". */
export function familyFromFileName(name: string): string {
  const stem = name.replace(/\.[^.]+$/, '');
  const base = stem.replace(/[-_ ](regular|bold|italic|light|medium|semibold|black|thin|book|variable|vf|[0-9]{3})+$/i, '');
  return cleanName(base.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')) || 'My font';
}

/** A weight number for a style name, for registering the face. */
export function weightOf(style: string): number {
  const s = style.toLowerCase();
  if (/thin|hairline/.test(s)) return 100;
  if (/extra ?light|ultra ?light/.test(s)) return 200;
  if (/light/.test(s)) return 300;
  if (/medium/.test(s)) return 500;
  if (/semi ?bold|demi ?bold/.test(s)) return 600;
  if (/extra ?bold|ultra ?bold/.test(s)) return 800;
  if (/black|heavy/.test(s)) return 900;
  if (/bold/.test(s)) return 700;
  return 400;
}

/** A family name that doesn't clash with any in `taken` (compared without case): adds " 2", " 3" and so on. */
export function freeFamily(family: string, taken: Iterable<string>): string {
  const set = new Set([...taken].map((x) => x.toLowerCase()));
  if (!set.has(family.toLowerCase())) return family;
  for (let i = 2; ; i++) {
    const f = `${family} ${i}`;
    if (!set.has(f.toLowerCase())) return f;
  }
}
