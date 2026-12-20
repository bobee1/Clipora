import {
  addClip,
  applyLayout,
  createClip,
  createProject,
  projectDuration,
  setAnimation,
  setFilter,
  setTransition,
  type Clip,
  type MediaAsset,
  type Project,
  type Ratio,
  type TextStyle, wholeFrames } from '@clipora/core';

/**
 * Clipora's built-in templates. Each one is built on the device: numbered stand-in pictures fill the slots, and the
 * user replaces them with their own clips. Text, stickers, music, filters, transitions and animations stay.
 */

export interface TemplateDef {
  id: string;
  name: string;
  ratio: Ratio;
  /** One line for the card. */
  blurb: string;
  /** Card and stand-in colours. */
  colors: [string, string];
  /** How many clips the user puts in. */
  slots: number;
  music: boolean;
  build(p: Project, slots: MediaAsset[], music: MediaAsset | null): void;
}

type Built = { p: Project; slots: MediaAsset[] };

function photo(b: Built, i: number, at: number, duration: number, opts: { toMain?: boolean } = {}): Clip {
  const a = b.slots[i]!;
  const c = createClip('image', { name: `Clip ${i + 1}`, mediaId: a.id, duration });
  addClip(b.p, c, { at, toMain: opts.toMain ?? true });
  return c;
}

function text(p: Project, content: string, at: number, duration: number, style: Partial<TextStyle>, y = 0, x = 0): Clip {
  const c = createClip('text', { name: content.split('\n')[0]!, text: { content, ...style }, duration });
  c.transform.y = { value: y };
  c.transform.x = { value: x };
  addClip(p, c, { at, toMain: false });
  return c;
}

function sticker(p: Project, id: string, at: number, duration: number, x: number, y: number, scale = 1): Clip {
  const c = createClip('sticker', { name: id, sticker: { id }, duration });
  c.transform.x = { value: x };
  c.transform.y = { value: y };
  c.transform.scale = { value: scale };
  addClip(p, c, { at, toMain: false });
  return c;
}

function music(p: Project, m: MediaAsset | null): void {
  if (!m) return;
  const c = createClip('audio', { name: m.name, mediaId: m.id, duration: wholeFrames(Math.min(m.duration, projectDuration(p)), p.fps) });
  c.volume = { value: 0.6 };
  c.fadeOut = 1.2;
  addClip(p, c, { at: 0 });
}

/** Transitions between every pair of main track clips. */
function joinAll(list: Clip[], id: string, duration: number): void {
  for (const c of list.slice(0, -1)) setTransition(c, { id, duration });
}

const sizeOfSlots = (slots: MediaAsset[]) => (id: string) => {
  const a = slots.find((s) => s.id === id);
  return a ? { w: a.width, h: a.height } : null;
};

export const TEMPLATES: TemplateDef[] = [
  {
    id: 'recap',
    name: 'Weekend recap',
    ratio: '16:9',
    blurb: 'Five quick shots, a bold title and upbeat music.',
    colors: ['#ff7a59', '#ff3d77'],
    slots: 5,
    music: true,
    build(p, slots, m) {
      const b = { p, slots };
      const list = [0, 1, 2, 3, 4].map((i) => photo(b, i, i * 2.2, 2.2));
      joinAll(list, 'push-left', 0.4);
      for (const c of list) setFilter(c, 'vivid', 0.6);
      const t = text(p, 'OUR WEEKEND', 0.2, 2, { font: 'Bebas Neue', size: 180, color: '#ffffff', shadow: true, letterSpacing: 4 }, -0.05);
      setAnimation(t, 'in', { id: 'zoom-in', duration: 0.5 });
      setAnimation(t, 'out', { id: 'fade-out', duration: 0.4 });
      const end = text(p, 'See you next time', projectDuration(p) - 2, 1.8, { font: 'Montserrat', size: 90, bold: true, color: '#ffffff', background: '#ff3d77', bgOpacity: 0.9, bgRadius: 0.3 }, 0.3);
      setAnimation(end, 'in', { id: 'slide-up', duration: 0.4 });
      music(p, m);
    },
  },
  {
    id: 'story',
    name: 'Vertical story',
    ratio: '9:16',
    blurb: 'Four tall shots with zooms, made for Shorts and Reels.',
    colors: ['#7b5cff', '#2ad1c9'],
    slots: 4,
    music: true,
    build(p, slots, m) {
      const b = { p, slots };
      const list = [0, 1, 2, 3].map((i) => photo(b, i, i * 2.5, 2.5));
      joinAll(list, 'zoom-in', 0.4);
      list.forEach((c, i) => setAnimation(c, 'combo', { id: i % 2 ? 'zoom-in-out-combo' : 'ken-burns', duration: 2.5 }));
      const t = text(p, "today's vibe", 0.3, 3, { font: 'Pacifico', size: 120, color: '#ffffff', glow: 0.25, glowColor: '#7b5cff' }, -0.3);
      setAnimation(t, 'in', { id: 'bounce-in', duration: 0.6 });
      setAnimation(t, 'loop', { id: 'float', duration: 1.6 });
      sticker(p, 'heart', 6, 3.5, 0.28, 0.32, 0.9);
      music(p, m);
    },
  },
  {
    id: 'slideshow',
    name: 'Photo slideshow',
    ratio: '16:9',
    blurb: 'Six photos with slow zooms, soft fades and a warm look.',
    colors: ['#f6b26b', '#c27ba0'],
    slots: 6,
    music: true,
    build(p, slots, m) {
      const b = { p, slots };
      const list = [0, 1, 2, 3, 4, 5].map((i) => photo(b, i, i * 3, 3));
      joinAll(list, 'mix', 0.8);
      list.forEach((c, i) => {
        setAnimation(c, 'combo', { id: i % 2 ? 'drift' : 'ken-burns', duration: 3 });
        setFilter(c, 'golden-hour', 0.7);
      });
      const t = text(p, 'Memories', 0.4, 2.6, { font: 'Playfair Display', size: 150, italic: true, color: '#fff7ea', shadow: true }, 0);
      setAnimation(t, 'in', { id: 'fade-in', duration: 0.8 });
      setAnimation(t, 'out', { id: 'fade-out', duration: 0.6 });
      music(p, m);
    },
  },
  {
    id: 'trio',
    name: 'Split screen trio',
    ratio: '16:9',
    blurb: 'Three clips side by side, then one full screen.',
    colors: ['#3d8bff', '#22c08b'],
    slots: 4,
    music: true,
    build(p, slots, m) {
      const b = { p, slots };
      p.background = { kind: 'color', color: '#101114', blur: 0 };
      const a = photo(b, 0, 0, 5);
      const c2 = photo(b, 1, 0, 5, { toMain: false });
      const c3 = photo(b, 2, 0, 5, { toMain: false });
      applyLayout(p, 'cols3', [a.id, c2.id, c3.id], { gap: 0.02, round: 0.06, fit: 'fill' }, sizeOfSlots(slots));
      const d = photo(b, 3, 5, 3.5);
      setTransition(a, { id: 'wipe-left', duration: 0.5 });
      setAnimation(d, 'combo', { id: 'ken-burns', duration: 3.5 });
      const t = text(p, 'THREE WAYS', 0.3, 3, { font: 'Anton', size: 110, color: '#ffffff', strokeColor: '#000000', strokeWidth: 6 }, 0.36);
      setAnimation(t, 'in', { id: 'slide-up', duration: 0.4 });
      music(p, m);
    },
  },
  {
    id: 'birthday',
    name: 'Birthday wishes',
    ratio: '1:1',
    blurb: 'Four square shots with cake, balloons and confetti.',
    colors: ['#ff8fb1', '#ffd36e'],
    slots: 4,
    music: true,
    build(p, slots, m) {
      const b = { p, slots };
      const list = [0, 1, 2, 3].map((i) => photo(b, i, i * 2.5, 2.5));
      joinAll(list, 'circle', 0.5);
      for (const c of list) setFilter(c, 'peach', 0.6);
      const t = text(p, 'Happy Birthday!', 0.2, 4, { font: 'Dancing Script', size: 150, bold: true, color: '#ffffff', shadow: true, shadowColor: '#c2185b' }, -0.3);
      setAnimation(t, 'in', { id: 'drop-in', duration: 0.6 });
      setAnimation(t, 'loop', { id: 'pulse', duration: 1.2 });
      sticker(p, 'cake', 0.4, 3.6, 0, 0.28, 1.1);
      sticker(p, 'balloon', 2, 4, -0.36, -0.2, 0.9);
      sticker(p, 'confetti', 6.5, 3.5, 0.3, -0.25, 1);
      music(p, m);
    },
  },
  {
    id: 'product',
    name: 'Product intro',
    ratio: '4:5',
    blurb: 'Three shots for a feed post: new label, name and call to action.',
    colors: ['#1f2937', '#ff7a59'],
    slots: 3,
    music: true,
    build(p, slots, m) {
      const b = { p, slots };
      const list = [0, 1, 2].map((i) => photo(b, i, i * 3, 3));
      joinAll(list, 'slide-over', 0.4);
      for (const c of list) setFilter(c, 'crisp', 0.5);
      sticker(p, 'new', 0.2, 2.6, -0.3, -0.36, 0.9);
      const name = text(p, 'Your product', 0.4, 2.4, { font: 'Poppins', size: 110, bold: true, color: '#ffffff', background: '#111111', bgOpacity: 0.7, bgRadius: 0.2 }, 0.32);
      setAnimation(name, 'in', { id: 'slide-right', duration: 0.4 });
      const cta = text(p, 'Shop now', 6.3, 2.5, { font: 'Montserrat', size: 100, bold: true, color: '#111111', background: '#ffd36e', bgOpacity: 1, bgRadius: 0.5 }, 0.34);
      setAnimation(cta, 'in', { id: 'bounce-in', duration: 0.5 });
      setAnimation(cta, 'loop', { id: 'heartbeat', duration: 1 });
      music(p, m);
    },
  },
];

export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id);

/** A new project for a template, built around the given stand-in pictures. */
export function buildTemplate(def: TemplateDef, slots: MediaAsset[], musicAsset: MediaAsset | null): Project {
  const p = createProject(def.name, def.ratio);
  def.build(p, slots, musicAsset);
  return p;
}

/** A numbered stand-in picture, the shape of the canvas, in the template's colours. */
export async function placeholderFile(n: number, def: Pick<TemplateDef, 'colors'>, w: number, h: number): Promise<File> {
  const c = document.createElement('canvas');
  // Half size is plenty for a stand-in and keeps it small.
  c.width = Math.round(w / 2);
  c.height = Math.round(h / 2);
  const x = c.getContext('2d')!;
  const W = c.width;
  const H = c.height;
  const S = Math.min(W, H);
  const g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, def.colors[0]);
  g.addColorStop(1, def.colors[1]);
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(0,0,0,.18)';
  x.fillRect(0, 0, W, H);
  // Soft rings, so slow zooms and pans show movement.
  x.strokeStyle = 'rgba(255,255,255,.12)';
  x.lineWidth = S * 0.012;
  for (let r = 1; r <= 6; r++) {
    x.beginPath();
    x.arc(W * 0.5, H * 0.5, S * 0.16 * r, 0, Math.PI * 2);
    x.stroke();
  }
  x.fillStyle = 'rgba(255,255,255,.95)';
  x.beginPath();
  x.arc(W / 2, H / 2 - S * 0.06, S * 0.13, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = def.colors[1];
  x.font = `800 ${Math.round(S * 0.15)}px Montserrat, Inter, sans-serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(String(n), W / 2, H / 2 - S * 0.05);
  x.fillStyle = 'rgba(255,255,255,.95)';
  x.font = `600 ${Math.round(S * 0.05)}px Inter, sans-serif`;
  x.fillText('Replace with your clip', W / 2, H / 2 + S * 0.15);
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not draw'))), 'image/png'));
  return new File([blob], `Template slot ${n}.png`, { type: 'image/png' });
}
