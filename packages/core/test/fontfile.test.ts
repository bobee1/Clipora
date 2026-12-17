import { describe, expect, it } from 'vitest';
import { cleanName, familyFromFileName, fontFormat, fontNames, freeFamily, readNameTable, weightOf, woffNameEntry } from '../src/fontfile';

/** A name table with the given records (Windows Unicode, English). */
function nameTable(recs: [number, string][]): Uint8Array {
  const strs = recs.map(([, s]) => s);
  const head = 6 + recs.length * 12;
  const bytes: number[] = [];
  const push16 = (v: number) => bytes.push((v >> 8) & 255, v & 255);
  push16(0);
  push16(recs.length);
  push16(head);
  let off = 0;
  recs.forEach(([id, s]) => {
    push16(3); push16(1); push16(0x409); push16(id); push16(s.length * 2); push16(off);
    off += s.length * 2;
  });
  for (const s of strs) for (const ch of s) push16(ch.charCodeAt(0));
  return Uint8Array.from(bytes);
}

/** A tiny TrueType file holding only a name table. */
function sfnt(name: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + 16 + name.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x00010000);
  dv.setUint16(4, 1);
  out.set([110, 97, 109, 101], 12); // 'name'
  dv.setUint32(12 + 8, 28);
  dv.setUint32(12 + 12, name.length);
  out.set(name, 28);
  return out;
}

describe('font files', () => {
  it('tells the formats apart', () => {
    expect(fontFormat(sfnt(nameTable([[1, 'A']])))).toBe('truetype');
    expect(fontFormat(Uint8Array.from([0x4f, 0x54, 0x54, 0x4f, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('opentype');
    expect(fontFormat(Uint8Array.from([0x77, 0x4f, 0x46, 0x46, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('woff');
    expect(fontFormat(Uint8Array.from([0x77, 0x4f, 0x46, 0x32, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('woff2');
    expect(fontFormat(new TextEncoder().encode('<html>not a font'))).toBe(null);
  });
  it('reads the family and style, preferring the typographic names', () => {
    const f = fontNames(sfnt(nameTable([[1, 'Brisa Bold'], [2, 'Regular'], [4, 'Brisa Bold'], [16, 'Brisa'], [17, 'Bold']])));
    expect(f).toEqual({ family: 'Brisa', style: 'Bold', full: 'Brisa Bold' });
    const g = fontNames(sfnt(nameTable([[1, 'Kettle Sans'], [2, 'Italic']])));
    expect(g).toEqual({ family: 'Kettle Sans', style: 'Italic', full: 'Kettle Sans' });
  });
  it('gives null for a file with no family name, or a broken table', () => {
    expect(fontNames(sfnt(nameTable([[2, 'Regular']])))).toBe(null);
    expect(readNameTable(Uint8Array.from([0, 0, 0, 9, 0, 6]))).toBe(null);
  });
  it('finds no name entry in a file that is not WOFF', () => {
    expect(woffNameEntry(sfnt(nameTable([[1, 'A']])))).toBe(null);
  });
  it('makes a family from a file name', () => {
    expect(familyFromFileName('My_Font-Bold.ttf')).toBe('My Font');
    expect(familyFromFileName('GreatVibes-Regular.otf')).toBe('Great Vibes');
    expect(familyFromFileName('.woff2')).toBe('My font');
    expect(cleanName(' A\u0000  B ')).toBe('A B');
  });
  it('maps styles to weights', () => {
    expect(weightOf('Bold Italic')).toBe(700);
    expect(weightOf('SemiBold')).toBe(600);
    expect(weightOf('ExtraBold')).toBe(800);
    expect(weightOf('Light')).toBe(300);
    expect(weightOf('Regular')).toBe(400);
  });
  it('picks a family name that does not clash', () => {
    expect(freeFamily('Inter', ['Inter', 'inter 2'])).toBe('Inter 3');
    expect(freeFamily('Brisa', ['Inter'])).toBe('Brisa');
  });
});
