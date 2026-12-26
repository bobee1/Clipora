/**
 * Fonts the person adds from their own files (.ttf, .otf, .woff, .woff2). Each file is kept once in this browser's
 * storage, registered with the page under the family name inside the file, and offered for text in every project.
 */
import { familyFromFileName, fontFormat, fontNames, freeFamily, readNameTable, weightOf, woffNameEntry, type FontNames } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, toast } from './editor';
import { BUNDLED_FAMILIES, TEXT_FONTS } from '../fonts';
import { deleteFont, listFonts, putFont, type FontRecord } from '../storage/db';

export interface UserFont {
  id: string;
  family: string;
  style: string;
  weight: number;
  italic: boolean;
  fileName: string;
}

export const myFonts = createStore<{ fonts: UserFont[]; ready: boolean }>({ fonts: [], ready: false });
export const useMyFonts = <T,>(sel: (s: { fonts: UserFont[]; ready: boolean }) => T) => useStore(myFonts, sel);

/** The families in the order they were first added. */
export function myFamilies(fonts: UserFont[]): string[] {
  return [...new Set(fonts.map((f) => f.family))];
}

const MAX_BYTES = 30 * 1024 * 1024;
const faces = new Map<string, FontFace>();
/** Fonts this browser couldn't keep (Safari's private windows), held for the visit so a project file still takes them. */
const visitOnly = new Map<string, FontRecord>();
export function fontsKeptForVisit(): FontRecord[] {
  return [...visitOnly.values()];
}

const info = (r: FontRecord): UserFont => ({ id: r.id, family: r.family, style: r.style, weight: r.weight, italic: r.italic, fileName: r.fileName });

async function register(r: FontRecord, bytes?: ArrayBuffer): Promise<void> {
  const face = new FontFace(r.family, bytes ?? (await r.blob.arrayBuffer()), { weight: String(r.weight), style: r.italic ? 'italic' : 'normal' });
  await face.load();
  document.fonts.add(face);
  faces.set(r.id, face);
}

/** Redraws the preview once a font has arrived, so text measured before it shows in it. */
function redraw(): void {
  editor.set({ mediaVersion: editor.get().mediaVersion + 1 });
}

let loading: Promise<void> | null = null;
/** Registers every font kept in this browser. */
export function loadMyFonts(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    let recs: FontRecord[] = [];
    try {
      recs = await listFonts();
    } catch {
      /* no storage here */
    }
    const ok: UserFont[] = [];
    for (const r of recs) {
      try {
        await register(r);
        ok.push(info(r));
      } catch {
        /* a file that no longer loads is skipped */
      }
    }
    myFonts.set({ fonts: ok, ready: true });
    if (ok.length) redraw();
  })();
  return loading;
}

async function sha256(buf: ArrayBuffer): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(h.subarray(0, 16), (x) => x.toString(16).padStart(2, '0')).join('');
}

/** The names inside the file; for WOFF the name table is unpacked first. Falls back to the file name. */
async function namesOf(bytes: Uint8Array, fileName: string): Promise<FontNames> {
  let n = fontNames(bytes);
  if (!n && fontFormat(bytes) === 'woff') {
    const e = woffNameEntry(bytes);
    if (e) {
      try {
        let t = bytes.subarray(e.offset, e.offset + e.compLength);
        if (e.compLength < e.origLength) t = new Uint8Array(await new Response(new Blob([t]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
        n = readNameTable(t);
      } catch {
        n = null;
      }
    }
  }
  if (n) return n;
  const stem = fileName.replace(/\.[^.]+$/, '');
  const style = /bold/i.test(stem) ? (/italic/i.test(stem) ? 'Bold Italic' : 'Bold') : /italic/i.test(stem) ? 'Italic' : 'Regular';
  const family = familyFromFileName(fileName);
  return { family, style, full: family };
}

/** Adds font files. Returns the family of the first one added (or already there), for the text to use. */
export async function importFonts(files: File[]): Promise<string | null> {
  await loadMyFonts();
  let first: string | null = null;
  const added: string[] = [];
  for (const file of files) {
    if (file.size > MAX_BYTES) {
      toast(`${file.name} is too big for a font (over 30 MB).`, 5000);
      continue;
    }
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (!fontFormat(bytes)) {
      toast(`${file.name} isn't a font file Clipora can use. Pick a .ttf, .otf, .woff or .woff2 file.`, 6000);
      continue;
    }
    const id = await sha256(buf);
    const have = myFonts.get().fonts.find((f) => f.id === id);
    if (have) {
      first ??= have.family;
      added.push(have.family);
      continue;
    }
    const names = await namesOf(bytes, file.name);
    const family = freeFamily(names.family, [...new Set([...TEXT_FONTS, ...BUNDLED_FAMILIES])]);
    const style = names.style;
    const rec: FontRecord = { id, family, style, weight: weightOf(style), italic: /italic|oblique/i.test(style), fileName: file.name, blob: new Blob([buf], { type: file.type || 'font/' + fontFormat(bytes) }), addedAt: Date.now() };
    try {
      await register(rec, buf);
    } catch {
      toast(`Clipora couldn't read the font in ${file.name}.`, 6000);
      continue;
    }
    try {
      await putFont(rec);
    } catch {
      visitOnly.set(rec.id, rec);
      toast(`${family} is added for now, but this browser couldn't keep it for next time.`, 6000);
    }
    myFonts.set({ fonts: [...myFonts.get().fonts, info(rec)] });
    first ??= family;
    added.push(family);
  }
  if (added.length) {
    const fams = [...new Set(added)];
    toast(fams.length === 1 ? `Added the font ${fams[0]}` : `Added ${fams.length} fonts`);
    redraw();
  }
  return first;
}

/**
 * Adds fonts that came inside a project file, under the family names the project uses. A file this browser already
 * keeps is skipped.
 */
export async function addFontRecords(recs: FontRecord[]): Promise<void> {
  if (!recs.length) return;
  await loadMyFonts();
  let added = false;
  for (const rec of recs) {
    if (myFonts.get().fonts.some((f) => f.id === rec.id)) continue;
    try {
      await register(rec);
    } catch {
      continue;
    }
    try {
      await putFont(rec);
    } catch {
      visitOnly.set(rec.id, rec);
      /* kept for this visit only */
    }
    myFonts.set({ fonts: [...myFonts.get().fonts, info(rec)] });
    added = true;
  }
  if (added) redraw();
}

/** Removes every file of a family. Text set in it keeps the name and shows in Inter until the font is added again. */
export async function removeFamily(family: string): Promise<void> {
  const gone = myFonts.get().fonts.filter((f) => f.family === family);
  if (!gone.length) return;
  for (const f of gone) {
    const face = faces.get(f.id);
    if (face) document.fonts.delete(face);
    faces.delete(f.id);
    try {
      await deleteFont(f.id);
    } catch {
      /* nothing kept */
    }
  }
  myFonts.set({ fonts: myFonts.get().fonts.filter((f) => f.family !== family) });
  const using = editor.get().project.clips.filter((c) => c.text?.font === family).length;
  toast(using ? `Removed ${family}. ${using === 1 ? 'One text uses' : `${using} texts use`} it and now show${using === 1 ? 's' : ''} in Inter.` : `Removed ${family}`, 5000);
  redraw();
}

/** Sets the font of text clips, for use after an import. */
export function useFontOn(clipIds: string[], family: string): void {
  edit((p) => {
    let n = 0;
    for (const c of p.clips) if (clipIds.includes(c.id) && c.text && c.text.font !== family) ((c.text.font = family), n++);
    return n > 0;
  });
}
