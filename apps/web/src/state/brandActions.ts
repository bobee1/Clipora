/**
 * The brand kit: colours, fonts, logos and saved text looks kept in this browser and offered in every project.
 * Changes to the kit itself aren't part of a project's undo; putting something from it into the project is.
 */
import {
  addBrandColor,
  addClip,
  addTrack,
  applyTextLook,
  BRAND_MAX_COLORS,
  BRAND_MAX_STYLES,
  clampLogoSize,
  emptyBrandKit,
  logoClip,
  nextStyleName,
  normalizeBrandKit,
  projectDuration,
  removeBrandColor,
  textLook,
  uid,
  type BrandKit,
  type Clip,
  type LogoCorner,
  type TextStyle,
} from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, getPlayhead, toast } from './editor';
import { addColor, addText, importFiles } from './actions';
import { allMedia } from '../media/library';
import { deleteBrandLogo, getBrandKit, listBrandLogos, putBrandKit, putBrandLogo, type BrandLogoRecord } from '../storage/db';

export interface BrandLogo {
  id: string;
  name: string;
  url: string;
  width: number;
  height: number;
}

interface BrandState {
  kit: BrandKit;
  logos: BrandLogo[];
  ready: boolean;
}

export const brand = createStore<BrandState>({ kit: emptyBrandKit(), logos: [], ready: false });
export const useBrand = <T,>(sel: (s: BrandState) => T) => useStore(brand, sel);

const blobs = new Map<string, Blob>();
const MAX_LOGO_BYTES = 20 * 1024 * 1024;
const MAX_LOGOS = 12;

let loading: Promise<void> | null = null;
/** Reads the kit kept in this browser. */
export function loadBrand(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    let kit = emptyBrandKit();
    const logos: BrandLogo[] = [];
    try {
      kit = normalizeBrandKit(await getBrandKit());
      for (const r of await listBrandLogos()) {
        blobs.set(r.id, r.blob);
        logos.push({ id: r.id, name: r.name, url: URL.createObjectURL(r.blob), width: r.width, height: r.height });
      }
    } catch {
      /* no storage here: the kit lasts until the page closes */
    }
    brand.set({ kit, logos, ready: true });
  })();
  return loading;
}

let saveFailed = false;
function setKit(fn: (k: BrandKit) => BrandKit): void {
  const kit = fn(structuredClone(brand.get().kit));
  brand.set({ kit });
  putBrandKit(kit).catch(() => {
    if (!saveFailed) toast("Your brand kit is kept for now, but this browser couldn't keep it for next time.", 6000);
    saveFailed = true;
  });
}

// ---------- colours ----------

export function addKitColor(c: string): void {
  const before = brand.get().kit.colors;
  if (before.length >= BRAND_MAX_COLORS) {
    toast(`The brand kit holds ${BRAND_MAX_COLORS} colours. Remove one to add another.`);
    return;
  }
  setKit((k) => ({ ...k, colors: addBrandColor(k.colors, c) }));
}

export function removeKitColor(c: string): void {
  setKit((k) => ({ ...k, colors: removeBrandColor(k.colors, c) }));
}

/** The selected clips a colour can go on: texts take it as their letters' colour, colour clips as their colour. */
function colorTargets(): Clip[] {
  const sel = new Set(editor.get().selection);
  return editor.get().project.clips.filter((c) => sel.has(c.id) && (c.kind === 'text' || c.kind === 'color'));
}

/** What clicking a brand colour does right now, for its label. */
export function colorAction(): 'text' | 'clip' | 'add' {
  const t = colorTargets();
  if (!t.length) return 'add';
  return t.some((c) => c.kind === 'text') ? 'text' : 'clip';
}

/** A brand colour on the selected texts or colour clips; with nothing selected, a colour clip at the playhead. */
export function applyKitColor(c: string): void {
  const ids = colorTargets().map((x) => x.id);
  if (!ids.length) {
    addColor(c);
    return;
  }
  edit((p) => {
    for (const cl of p.clips) {
      if (!ids.includes(cl.id)) continue;
      if (cl.kind === 'color') cl.color = c;
      else if (cl.text) {
        cl.text.color = c;
        // A gradient would hide the new colour, so the letters go back to one colour.
        if (cl.text.fill) cl.text.fill = null;
      }
    }
  });
}

// ---------- fonts ----------

export function setKitFont(which: 'heading' | 'body', font: string | null): void {
  setKit((k) => (which === 'heading' ? { ...k, headingFont: font } : { ...k, bodyFont: font }));
}

/** The kit's fonts, heading first, without repeats. */
export function kitFonts(k: BrandKit): string[] {
  return [...new Set([k.headingFont, k.bodyFont].filter((f): f is string => !!f))];
}

/** Adds a heading or a line of body text in the brand's font and first colour. */
export function addBrandText(which: 'heading' | 'body'): void {
  const k = brand.get().kit;
  const font = (which === 'heading' ? k.headingFont : k.bodyFont) ?? 'Inter';
  const color = k.colors[0] ?? '#ffffff';
  addText(which === 'heading' ? { content: 'Heading', font, color, size: 130, bold: true } : { content: 'Body text', font, color, size: 64 });
}

// ---------- text looks ----------

function selectedTexts(): Clip[] {
  const sel = new Set(editor.get().selection);
  return editor.get().project.clips.filter((c) => sel.has(c.id) && c.kind === 'text' && c.text);
}

export function canSaveStyle(): boolean {
  return selectedTexts().length > 0;
}

/** Saves the first selected text's look. Returns the saved style's id. */
export function saveSelectedStyle(name?: string): string | null {
  const t = selectedTexts()[0];
  if (!t?.text) {
    toast('Select a text on the timeline to save its style.');
    return null;
  }
  const k = brand.get().kit;
  if (k.styles.length >= BRAND_MAX_STYLES) {
    toast(`The brand kit holds ${BRAND_MAX_STYLES} text styles. Remove one to save another.`);
    return null;
  }
  const id = uid('bs');
  const label = (name ?? '').trim().slice(0, 40) || nextStyleName(k.styles);
  setKit((kit) => ({ ...kit, styles: [...kit.styles, { id, name: label, style: textLook(t.text!) }] }));
  toast(`Saved the style as ${label}.`);
  return id;
}

export function renameStyle(id: string, name: string): void {
  const n = name.trim().slice(0, 40);
  if (!n) return;
  setKit((k) => ({ ...k, styles: k.styles.map((s) => (s.id === id ? { ...s, name: n } : s)) }));
}

export function removeStyle(id: string): void {
  setKit((k) => ({ ...k, styles: k.styles.filter((s) => s.id !== id) }));
}

/** A saved look on the selected texts (one undo step), or a new text with it when no text is selected. */
export function applyStyle(id: string): void {
  const s = brand.get().kit.styles.find((x) => x.id === id);
  if (!s) return;
  const ids = selectedTexts().map((c) => c.id);
  if (!ids.length) {
    addText({ ...s.style, content: s.name });
    return;
  }
  edit((p) => {
    for (const c of p.clips) if (ids.includes(c.id) && c.text) c.text = applyTextLook(c.text, s.style) as TextStyle;
  });
}

// ---------- logos ----------

async function hashOf(buf: ArrayBuffer): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(h.subarray(0, 12), (x) => x.toString(16).padStart(2, '0')).join('');
}

async function sizeOf(blob: Blob): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { width: img.naturalWidth || 512, height: img.naturalHeight || 512 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Adds logo pictures to the kit. Returns how many were added. */
export async function importLogos(files: File[]): Promise<number> {
  await loadBrand();
  let n = 0;
  for (const f of files) {
    if (!/^image\//.test(f.type) && !/\.(png|jpe?g|webp|svg|gif)$/i.test(f.name)) {
      toast(`${f.name} isn't a picture. Pick a PNG, JPG, WebP or SVG file.`, 5000);
      continue;
    }
    if (f.size > MAX_LOGO_BYTES) {
      toast(`${f.name} is too big for a logo (over 20 MB).`, 5000);
      continue;
    }
    if (brand.get().logos.length >= MAX_LOGOS) {
      toast(`The brand kit holds ${MAX_LOGOS} logos. Remove one to add another.`, 5000);
      break;
    }
    const buf = await f.arrayBuffer();
    const id = 'logo:' + (await hashOf(buf));
    if (brand.get().logos.some((l) => l.id === id)) continue;
    const blob = new Blob([buf], { type: f.type || (/\.svg$/i.test(f.name) ? 'image/svg+xml' : 'image/png') });
    let size: { width: number; height: number };
    try {
      size = await sizeOf(blob);
    } catch {
      toast(`Clipora couldn't read the picture in ${f.name}.`, 5000);
      continue;
    }
    const rec: BrandLogoRecord = { id, name: f.name.replace(/\.[^.]+$/, '') || 'Logo', blob, ...size, addedAt: Date.now() };
    try {
      await putBrandLogo(rec);
    } catch {
      toast(`${rec.name} is in the kit for now, but this browser couldn't keep it for next time.`, 6000);
    }
    blobs.set(id, blob);
    brand.set({ logos: [...brand.get().logos, { id, name: rec.name, url: URL.createObjectURL(blob), ...size }] });
    n++;
  }
  return n;
}

export async function removeLogo(id: string): Promise<void> {
  const l = brand.get().logos.find((x) => x.id === id);
  brand.set({ logos: brand.get().logos.filter((x) => x.id !== id) });
  blobs.delete(id);
  if (l) URL.revokeObjectURL(l.url);
  try {
    await deleteBrandLogo(id);
  } catch {
    /* nothing kept to remove */
  }
}

export function setLogoLook(look: { corner?: LogoCorner; size?: number; opacity?: number }): void {
  setKit((k) => ({
    ...k,
    logoCorner: look.corner ?? k.logoCorner,
    logoSize: look.size === undefined ? k.logoSize : clampLogoSize(look.size),
    logoOpacity: look.opacity === undefined ? k.logoOpacity : Math.min(1, Math.max(0.1, look.opacity)),
  }));
}

/** The project's copy of a logo, made the first time the logo is used in this project. */
async function logoMedia(l: BrandLogo): Promise<string | null> {
  const have = allMedia().find((m) => m.asset.brandLogo === l.id);
  if (have) return have.asset.id;
  const blob = blobs.get(l.id);
  if (!blob) return null;
  const ext = blob.type.includes('svg') ? 'svg' : blob.type.includes('jpeg') ? 'jpg' : blob.type.includes('webp') ? 'webp' : 'png';
  const file = new File([blob], `${l.name}.${ext}`, { type: blob.type || 'image/png' });
  const [a] = await importFiles([file], { quiet: true, busy: 'Adding your logo', tweak: (asset) => (asset.brandLogo = l.id) });
  return a?.id ?? null;
}

/**
 * Puts a logo in its corner on a track of its own above everything, for the whole video (or 5 s from the playhead
 * when the timeline is empty). One undo step. Returns the new clip's id.
 */
export async function placeLogo(id: string): Promise<string | null> {
  const l = brand.get().logos.find((x) => x.id === id);
  if (!l) return null;
  const mediaId = await logoMedia(l);
  if (!mediaId) {
    toast("Clipora couldn't add that logo. Try adding it to the kit again.", 5000);
    return null;
  }
  const p0 = editor.get().project;
  const total = projectDuration(p0);
  const at = total > 0.5 ? 0 : getPlayhead();
  const len = total > 0.5 ? total : 5;
  const k = brand.get().kit;
  const clip = logoClip(mediaId, l.name, p0.width, p0.height, l.width, l.height, k, len);
  edit((p) => {
    const t = addTrack(p, 'overlay');
    addClip(p, clip, { at, trackId: t.id });
  }, [clip.id]);
  toast(`Added ${l.name} over the whole video.`);
  return clip.id;
}

/** For tests. */
export function brandState() {
  const s = brand.get();
  return { kit: structuredClone(s.kit), logos: s.logos.map((l) => ({ id: l.id, name: l.name, width: l.width, height: l.height })), ready: s.ready };
}
