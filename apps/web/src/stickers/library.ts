/**
 * Clipora's own sticker set. Every sticker is drawn here with canvas paths, in a box 100 units tall,
 * so it stays sharp at any size and exports exactly as it previews. Nothing here is copied from another app.
 */
import { at, C, CLOUD, circle, clamp01, cyc, drawOn, ease, ellipse, fill, HEART, INK, label, P, penShare, rrect, shade, starD, stroke, type Ctx2D } from './draw';

export type Motion = 'none' | 'bounce' | 'pulse' | 'pop' | 'spin' | 'wiggle' | 'swing' | 'float' | 'shake' | 'nudge' | 'drop';

export type StickerCat = 'emoji' | 'love' | 'celebrate' | 'labels' | 'speech' | 'arrows' | 'shapes' | 'nature' | 'doodles';

export interface StickerDef {
  id: string;
  name: string;
  cat: StickerCat;
  /** Extra words that find it in search. */
  tags: string;
  /** Width over height (1 when unset). */
  aspect?: number;
  /** The movement the whole sticker makes while its motion is on. */
  motion: Motion;
  /** True when the drawing itself changes over time (blinks, falling confetti, a pen stroke). */
  animated?: boolean;
  /** The colour a recolourable sticker starts with. */
  tint?: string;
  draw: (g: Ctx2D, t: number, color: string) => void;
}

export const CATEGORIES: { id: StickerCat; label: string }[] = [
  { id: 'emoji', label: 'Faces' },
  { id: 'love', label: 'Love' },
  { id: 'celebrate', label: 'Party' },
  { id: 'labels', label: 'Labels' },
  { id: 'speech', label: 'Bubbles' },
  { id: 'arrows', label: 'Arrows' },
  { id: 'shapes', label: 'Shapes' },
  { id: 'nature', label: 'Weather' },
  { id: 'doodles', label: 'Doodles' },
];

// ---------------------------------------------------------------- faces

type Eyes = 'dot' | 'happy' | 'wink' | 'heart' | 'shades' | 'closed' | 'wide' | 'blink';
type Mouth = 'smile' | 'grin' | 'open' | 'frown' | 'flat' | 'tongue' | 'small';

function face(g: Ctx2D, t: number, eyes: Eyes, mouth: Mouth, o: { color?: string; blush?: boolean; brows?: 'angry' | 'sad' | 'up' } = {}): void {
  const base = o.color ?? C.yellow;
  circle(g, 50, 52, 41, base, 4.5);
  // A soft highlight and a shade so the face reads as round.
  g.save();
  g.globalAlpha = 0.35;
  stroke(g, 'M24 36 Q30 22 44 17', C.white, 5);
  g.restore();
  if (o.blush) {
    ellipse(g, 27, 62, 7, 4.5, 'rgba(255,110,140,0.55)');
    ellipse(g, 73, 62, 7, 4.5, 'rgba(255,110,140,0.55)');
  }
  if (o.brows === 'angry') {
    stroke(g, 'M27 33 L43 39', INK, 4.5);
    stroke(g, 'M73 33 L57 39', INK, 4.5);
  } else if (o.brows === 'sad') {
    stroke(g, 'M28 37 L42 32', INK, 4);
    stroke(g, 'M72 37 L58 32', INK, 4);
  } else if (o.brows === 'up') {
    stroke(g, 'M28 30 Q35 25 42 29', INK, 4);
    stroke(g, 'M58 29 Q65 25 72 30', INK, 4);
  }
  const blinkNow = eyes === 'blink' && cyc(t, 2.8) > 0.94;
  const eye = (x: number, kind: Eyes) => {
    if (kind === 'dot' || (kind === 'blink' && !blinkNow)) ellipse(g, x, 45, 4.6, 7, INK);
    else if (kind === 'blink' || kind === 'closed') stroke(g, `M${x - 7} 46 Q${x} 51 ${x + 7} 46`, INK, 4.5);
    else if (kind === 'happy') stroke(g, `M${x - 8} 48 Q${x} 37 ${x + 8} 48`, INK, 4.5);
    else if (kind === 'heart') {
      const s = 0.2 + 0.03 * Math.sin(t * Math.PI * 4);
      at(g, x, 45, s, 0, () => fill(g, HEART, C.red, 10));
    } else if (kind === 'wide') {
      circle(g, x, 44, 10, C.white, 3.5);
      const look = Math.sin(t * 2.2) * 3.5;
      circle(g, x + look, 45, 4.6, INK, 0);
    }
  };
  if (eyes === 'shades') {
    fill(g, 'M18 36 H82 L80 42 Q78 56 64 56 Q54 56 52 44 H48 Q46 56 36 56 Q22 56 20 42 Z', INK, 3);
    g.save();
    g.globalAlpha = 0.5;
    stroke(g, 'M26 42 L33 39', C.white, 3);
    stroke(g, 'M58 42 L65 39', C.white, 3);
    g.restore();
  } else if (eyes === 'wink') {
    eye(36, 'dot');
    stroke(g, 'M57 47 Q64 40 71 47', INK, 4.5);
  } else {
    eye(36, eyes);
    eye(64, eyes);
  }
  if (mouth === 'smile') stroke(g, 'M33 62 Q50 77 67 62', INK, 4.5);
  else if (mouth === 'small') stroke(g, 'M42 66 Q50 71 58 66', INK, 4);
  else if (mouth === 'flat') stroke(g, 'M39 68 H61', INK, 4.5);
  else if (mouth === 'frown') stroke(g, 'M36 72 Q50 61 64 72', INK, 4.5);
  else if (mouth === 'open') {
    const k = 1 + 0.12 * Math.sin(t * 5);
    ellipse(g, 50, 69, 7.5, 9.5 * k, C.mouth);
    const p = new Path2D();
    p.ellipse(50, 69, 7.5, 9.5 * k, 0, 0, Math.PI * 2);
    stroke(g, p, INK, 3.5);
  } else if (mouth === 'grin') {
    fill(g, 'M28 59 Q50 90 72 59 Z', C.mouth, 4);
    g.save();
    g.clip(P('M28 59 Q50 90 72 59 Z'));
    fill(g, 'M26 57 H74 V65 H26 Z', C.white, 0);
    ellipse(g, 50, 79, 10, 6, '#ff7a8a');
    g.restore();
    stroke(g, 'M28 59 Q50 90 72 59 Z', INK, 4);
  } else if (mouth === 'tongue') {
    stroke(g, 'M33 62 Q50 75 67 62', INK, 4.5);
    fill(g, 'M48 69 Q48 82 56 82 Q63 82 62 67 Z', '#ff7a8a', 3.5);
  }
}

const faces: StickerDef[] = [
  { id: 'smile', name: 'Smile', cat: 'emoji', tags: 'happy face emoji', motion: 'bounce', animated: true, draw: (g, t) => face(g, t, 'blink', 'smile', { blush: true }) },
  {
    id: 'laugh',
    name: 'Laugh',
    cat: 'emoji',
    tags: 'lol haha joy tears face',
    motion: 'shake',
    draw: (g, t) => {
      face(g, t, 'happy', 'grin');
      const d = cyc(t, 1.1);
      g.save();
      g.globalAlpha = 1 - d;
      fill(g, `M${20 - d * 6} ${50 + d * 14} q-5 8 0 10 q5 -2 0 -10 Z`, C.sky, 2.5);
      fill(g, `M${80 + d * 6} ${50 + d * 14} q-5 8 0 10 q5 -2 0 -10 Z`, C.sky, 2.5);
      g.restore();
    },
    animated: true,
  },
  { id: 'wink', name: 'Wink', cat: 'emoji', tags: 'cheeky tongue face', motion: 'wiggle', draw: (g, t) => face(g, t, 'wink', 'tongue', { blush: true }) },
  { id: 'in-love', name: 'In love', cat: 'emoji', tags: 'heart eyes crush face', motion: 'pop', animated: true, draw: (g, t) => face(g, t, 'heart', 'smile', { blush: true }) },
  { id: 'cool', name: 'Cool', cat: 'emoji', tags: 'sunglasses chill face', motion: 'swing', draw: (g, t) => face(g, t, 'shades', 'smile') },
  { id: 'wow', name: 'Wow', cat: 'emoji', tags: 'surprised shocked omg face', motion: 'pop', animated: true, draw: (g, t) => face(g, t, 'wide', 'open', { brows: 'up' }) },
  {
    id: 'sad',
    name: 'Sad',
    cat: 'emoji',
    tags: 'cry tear unhappy face',
    motion: 'none',
    animated: true,
    draw: (g, t) => {
      face(g, t, 'dot', 'frown', { brows: 'sad' });
      const d = cyc(t, 1.6);
      g.save();
      g.globalAlpha = clamp01(1.4 - d * 1.4);
      fill(g, `M66 ${53 + d * 26} q-6 9 0 12 q6 -3 0 -12 Z`, C.sky, 2.5);
      g.restore();
    },
  },
  { id: 'angry', name: 'Angry', cat: 'emoji', tags: 'mad cross rage face', motion: 'shake', draw: (g, t) => face(g, t, 'dot', 'frown', { color: '#ff7a4d', brows: 'angry' }) },
  {
    id: 'sleepy',
    name: 'Sleepy',
    cat: 'emoji',
    tags: 'tired zzz sleep bored face',
    motion: 'float',
    animated: true,
    draw: (g, t) => {
      face(g, t, 'closed', 'small');
      for (let i = 0; i < 3; i++) {
        const d = cyc(t + i * 0.6, 1.8);
        g.save();
        g.globalAlpha = Math.sin(d * Math.PI);
        label(g, 'z', 78 + d * 12 + i * 2, 26 - d * 22, 12 + i * 3, C.sky, { line: 2.5 });
        g.restore();
      }
    },
  },
  {
    id: 'party-face',
    name: 'Party',
    cat: 'emoji',
    tags: 'celebrate birthday hat face',
    motion: 'bounce',
    draw: (g, t) => {
      face(g, t, 'happy', 'grin', { blush: true });
      fill(g, 'M30 19 L46 -6 L58 15 Z', C.purple, 3.5);
      stroke(g, 'M36 12 L52 6 M33 16 L50 9', C.yellow, 3);
      circle(g, 46, -6, 4.5, C.pink, 3);
    },
  },
  { id: 'shy', name: 'Shy', cat: 'emoji', tags: 'blush cute smile face', motion: 'wiggle', draw: (g, t) => face(g, t, 'happy', 'small', { blush: true }) },
  { id: 'meh', name: 'Meh', cat: 'emoji', tags: 'neutral bored whatever face', motion: 'none', animated: true, draw: (g, t) => face(g, t, 'blink', 'flat') },
];

// ---------------------------------------------------------------- love

const love: StickerDef[] = [
  { id: 'heart', name: 'Heart', cat: 'love', tags: 'like love red', motion: 'pop', tint: C.red, draw: (g, _t, c) => { fill(g, HEART, c, 4.5); g.save(); g.globalAlpha = 0.45; stroke(g, 'M24 30 Q26 22 34 21', C.white, 5); g.restore(); } },
  { id: 'heart-outline', name: 'Heart line', cat: 'love', tags: 'outline love', motion: 'pulse', tint: C.pink, draw: (g, _t, c) => { stroke(g, HEART, INK, 13); stroke(g, HEART, c, 7); } },
  {
    id: 'hearts',
    name: 'Two hearts',
    cat: 'love',
    tags: 'couple love pair',
    motion: 'float',
    animated: true,
    draw: (g, t) => {
      at(g, 40, 56, 0.62, -12 + Math.sin(t * 3) * 4, () => fill(g, HEART, C.red, 7));
      at(g, 68, 38, 0.44, 14 - Math.sin(t * 3) * 4, () => fill(g, HEART, C.pink, 8));
    },
  },
  {
    id: 'heart-rise',
    name: 'Floating hearts',
    cat: 'love',
    tags: 'hearts rising like stream',
    motion: 'none',
    animated: true,
    draw: (g, t) => {
      const cols = [C.red, C.pink, C.coral, C.purple, C.red];
      for (let i = 0; i < 5; i++) {
        const d = cyc(t + i * 0.37, 1.85);
        const x = 50 + Math.sin(d * 6 + i * 2) * (8 + i * 3) + (i - 2) * 7;
        g.save();
        g.globalAlpha = Math.sin(d * Math.PI);
        at(g, x, 92 - d * 84, 0.2 + 0.12 * Math.sin(d * Math.PI), Math.sin(d * 8 + i) * 15, () => fill(g, HEART, cols[i]!, 12));
        g.restore();
      }
    },
  },
  {
    id: 'love-letter',
    name: 'Love letter',
    cat: 'love',
    tags: 'envelope mail note valentine',
    motion: 'wiggle',
    aspect: 1.2,
    draw: (g) => {
      fill(g, 'M10 30 H110 V84 H10 Z', C.cream, 4.5);
      stroke(g, 'M10 30 L60 62 L110 30', INK, 4);
      stroke(g, 'M10 84 L48 55 M110 84 L72 55', INK, 3);
      at(g, 60, 58, 0.3, 0, () => fill(g, HEART, C.red, 12));
    },
  },
  {
    id: 'heart-arrow',
    name: 'Cupid heart',
    cat: 'love',
    tags: 'arrow crush cupid',
    motion: 'swing',
    draw: (g) => {
      stroke(g, 'M8 78 L92 22', INK, 5);
      fill(g, 'M92 22 L80 22 L86 32 Z', C.yellow, 3);
      at(g, 50, 52, 0.7, 0, () => fill(g, HEART, C.red, 6));
      stroke(g, 'M8 78 L16 72', INK, 5);
      fill(g, 'M4 72 L12 70 L14 80 L6 84 Z', C.pink, 2.5);
    },
  },
];

// ---------------------------------------------------------------- party

const party: StickerDef[] = [
  {
    id: 'confetti',
    name: 'Confetti',
    cat: 'celebrate',
    tags: 'party celebrate falling paper',
    motion: 'none',
    animated: true,
    draw: (g, t) => {
      const cols = [C.yellow, C.pink, C.blue, C.green, C.orange, C.purple, C.teal, C.red];
      for (let i = 0; i < 22; i++) {
        const d = cyc(t + i * 0.137, 2.2);
        const x = (i * 37) % 100;
        const y = -6 + d * 112;
        const sway = Math.sin(d * 9 + i) * 6;
        g.save();
        g.translate(x + sway, y);
        g.rotate(d * 10 + i);
        g.scale(1.7, 1.7 * Math.cos(d * 12 + i));
        fill(g, i % 3 ? 'M-4 -2 H4 V2 H-4 Z' : 'M0 -3.5 L3.5 3 L-3.5 3 Z', cols[i % cols.length]!, 1.2);
        g.restore();
      }
    },
  },
  {
    id: 'popper',
    name: 'Party popper',
    cat: 'celebrate',
    tags: 'party celebrate cone streamers',
    motion: 'pop',
    animated: true,
    draw: (g, t) => {
      const d = ease(cyc(t, 1.6) * 2);
      const bits: [number, number, string][] = [
        [62, 18, C.yellow], [80, 30, C.pink], [86, 52, C.blue], [48, 10, C.green], [72, 8, C.orange], [92, 18, C.purple],
      ];
      for (const [x, y, c] of bits) {
        const px = 34 + (x - 34) * d;
        const py = 66 + (y - 66) * d;
        circle(g, px, py, 3.5, c, 1.5);
      }
      stroke(g, `M36 60 Q${50 + d * 6} ${30 - d * 10} ${66 + d * 10} ${36 - d * 14}`, C.pink, 3.5);
      stroke(g, `M40 64 Q${60 + d * 10} ${54 - d * 6} ${78 + d * 8} ${62 - d * 8}`, C.teal, 3.5);
      fill(g, 'M12 92 L30 50 L52 72 Z', C.purple, 4);
      stroke(g, 'M20 74 L36 82 M25 62 L42 76', C.yellow, 3.5);
    },
  },
  {
    id: 'balloon',
    name: 'Balloon',
    cat: 'celebrate',
    tags: 'party birthday float',
    motion: 'float',
    tint: C.red,
    animated: true,
    draw: (g, t, c) => {
      stroke(g, `M50 70 Q${44 + Math.sin(t * 2) * 6} 82 50 98`, INK, 2.5);
      fill(g, 'M50 70 C24 70 18 44 22 32 C28 8 72 8 78 32 C82 44 76 70 50 70 Z', c, 4.5);
      fill(g, 'M46 70 L54 70 L56 76 L44 76 Z', shade(c, -0.25), 2.5);
      g.save();
      g.globalAlpha = 0.5;
      stroke(g, 'M33 26 Q36 18 44 16', C.white, 5);
      g.restore();
    },
  },
  {
    id: 'gift',
    name: 'Gift',
    cat: 'celebrate',
    tags: 'present birthday box',
    motion: 'bounce',
    draw: (g) => {
      fill(g, 'M16 44 H84 V92 H16 Z', C.teal, 4.5);
      fill(g, 'M10 30 H90 V46 H10 Z', shade(C.teal, 0.25), 4.5);
      fill(g, 'M43 30 H57 V92 H43 Z', C.pink, 3.5);
      fill(g, 'M50 30 C38 10 22 14 30 26 C34 31 44 30 50 30 Z', C.pink, 3.5);
      fill(g, 'M50 30 C62 10 78 14 70 26 C66 31 56 30 50 30 Z', C.pink, 3.5);
    },
  },
  {
    id: 'cake',
    name: 'Birthday cake',
    cat: 'celebrate',
    tags: 'birthday candle bday',
    motion: 'none',
    animated: true,
    draw: (g, t) => {
      fill(g, 'M14 58 H86 V92 H14 Z', '#f5b27a', 4.5);
      fill(g, 'M14 58 H86 V68 Q80 76 74 68 Q68 76 62 68 Q56 76 50 68 Q44 76 38 68 Q32 76 26 68 Q20 76 14 68 Z', C.pink, 0);
      stroke(g, 'M14 58 H86 V92 H14 Z', INK, 4.5);
      fill(g, 'M45 30 H55 V58 H45 Z', C.sky, 3.5);
      stroke(g, 'M45 38 L55 34 M45 47 L55 43', C.white, 2.5);
      const f = 1 + 0.15 * Math.sin(t * 17) + 0.08 * Math.sin(t * 29);
      const sway = Math.sin(t * 7) * 2;
      fill(g, `M50 30 C${43 + sway} ${26 - 2 * f} ${46 + sway} ${16 - 8 * f} ${50 + sway} ${8 - 6 * f} C${54 + sway} ${16 - 8 * f} ${57 + sway} ${26 - 2 * f} 50 30 Z`, C.gold, 2.5);
      for (let i = 0; i < 4; i++) circle(g, 24 + i * 17, 80, 3, [C.yellow, C.teal, C.white, C.purple][i]!, 1.5);
    },
  },
  {
    id: 'trophy',
    name: 'Trophy',
    cat: 'celebrate',
    tags: 'win winner cup first award',
    motion: 'bounce',
    animated: true,
    draw: (g, t) => {
      stroke(g, 'M26 24 Q8 24 12 40 Q16 54 34 52', INK, 9);
      stroke(g, 'M26 24 Q8 24 12 40 Q16 54 34 52', C.gold, 4);
      stroke(g, 'M74 24 Q92 24 88 40 Q84 54 66 52', INK, 9);
      stroke(g, 'M74 24 Q92 24 88 40 Q84 54 66 52', C.gold, 4);
      fill(g, 'M24 14 H76 V30 Q76 64 50 66 Q24 64 24 30 Z', C.gold, 4.5);
      fill(g, 'M44 64 H56 V78 H44 Z', C.gold, 3.5);
      fill(g, 'M28 78 H72 V92 H28 Z', '#8a5a2b', 4);
      label(g, '1', 50, 38, 26, C.white, { line: 4 });
      const d = cyc(t, 1.8);
      if (d < 0.4) {
        g.save();
        g.clip(P('M24 14 H76 V30 Q76 64 50 66 Q24 64 24 30 Z'));
        g.globalAlpha = 0.6;
        stroke(g, `M${10 + d * 200} 8 L${-10 + d * 200} 70`, C.white, 8);
        g.restore();
      }
    },
  },
  {
    id: 'fireworks',
    name: 'Fireworks',
    cat: 'celebrate',
    tags: 'new year burst sparkle night',
    motion: 'none',
    animated: true,
    draw: (g, t) => {
      const bursts: [number, number, string, number][] = [[50, 42, C.yellow, 0], [24, 30, C.pink, 0.55], [76, 64, C.teal, 1.1]];
      for (const [x, y, c, off] of bursts) {
        const d = cyc(t + off, 1.65);
        const r = ease(d * 1.4) * 26;
        g.save();
        g.globalAlpha = clamp01(1.3 - d * 1.4);
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          stroke(g, `M${x + Math.cos(a) * r * 0.55} ${y + Math.sin(a) * r * 0.55} L${x + Math.cos(a) * r} ${y + Math.sin(a) * r}`, c, 3.5);
        }
        circle(g, x, y, 3 * (1 - d), C.white, 0);
        g.restore();
      }
    },
  },
];

// ---------------------------------------------------------------- labels

function pill(g: Ctx2D, w: number, color: string, text: string, size = 30, textColor = C.white, x0 = 6): void {
  fill(g, rrect(x0, 22, w - x0 * 2, 56, 28), color, 4.5);
  label(g, text, w / 2, 51, size, textColor, { maxW: w - x0 * 2 - 24, line: 0 });
}

const labels: StickerDef[] = [
  {
    id: 'new',
    name: 'New',
    cat: 'labels',
    tags: 'badge new burst',
    motion: 'pulse',
    animated: true,
    draw: (g, t) => {
      at(g, 50, 50, 1, t * 25, () => fill(g, starD(50, 50, 46, 38, 16), C.yellow, 4));
      label(g, 'NEW', 50, 51, 26, C.red, { line: 0, maxW: 64 });
    },
  },
  {
    id: 'sale',
    name: 'Sale',
    cat: 'labels',
    tags: 'price tag discount shop',
    motion: 'swing',
    aspect: 1.5,
    draw: (g) => {
      fill(g, 'M40 20 H140 V80 H40 L12 50 Z', C.red, 4.5);
      circle(g, 30, 50, 5, C.white, 3);
      label(g, 'SALE', 92, 51, 32, C.white, { line: 0, maxW: 86 });
    },
  },
  {
    id: 'wow-burst',
    name: 'WOW',
    cat: 'labels',
    tags: 'comic pow amazing',
    motion: 'pop',
    aspect: 1.3,
    draw: (g) => {
      fill(g, starD(65, 50, 48, 34, 14, -90, 1.3), C.yellow, 4.5);
      fill(g, starD(65, 50, 36, 27, 14, -77, 1.3), C.orange, 0);
      label(g, 'WOW!', 65, 52, 30, C.white, { line: 5, maxW: 82 });
    },
  },
  { id: 'omg', name: 'OMG', cat: 'labels', tags: 'shock comic', motion: 'shake', aspect: 1.6, draw: (g) => { fill(g, 'M14 18 L150 10 L146 80 L20 90 Z', C.purple, 4.5); label(g, 'OMG', 80, 50, 40, C.yellow, { line: 6, maxW: 110 }); } },
  { id: 'lol', name: 'LOL', cat: 'labels', tags: 'funny haha laugh', motion: 'wiggle', aspect: 1.5, draw: (g) => { fill(g, rrect(8, 18, 134, 64, 18), C.teal, 4.5); label(g, 'LOL', 75, 51, 40, C.white, { line: 6, maxW: 108 }); } },
  {
    id: 'subscribe',
    name: 'Subscribe',
    cat: 'labels',
    tags: 'channel bell button youtube follow',
    motion: 'pulse',
    aspect: 2.8,
    animated: true,
    draw: (g, t) => {
      fill(g, rrect(6, 20, 268, 60, 16), C.red, 4.5);
      label(g, 'SUBSCRIBE', 152, 51, 30, C.white, { line: 0, maxW: 170 });
      at(g, 40, 50, 0.42, Math.sin(t * 14) * 18 * clamp01(Math.sin(t * 2.2)), () => {
        fill(g, 'M50 12 C28 12 24 34 24 50 L16 66 H84 L76 50 C76 34 72 12 50 12 Z', C.white, 6);
        circle(g, 50, 74, 7, C.white, 5);
      });
    },
  },
  {
    id: 'like',
    name: 'Like',
    cat: 'labels',
    tags: 'thumbs up good approve',
    motion: 'pop',
    draw: (g) => {
      circle(g, 50, 50, 44, C.blue, 4.5);
      fill(g, 'M30 48 H40 V76 H30 Z', C.white, 3.5);
      fill(g, 'M42 48 L52 24 Q60 24 58 36 L56 44 H72 Q78 46 76 54 L72 72 Q70 76 64 76 H42 Z', C.white, 3.5);
    },
  },
  {
    id: 'follow',
    name: 'Follow',
    cat: 'labels',
    tags: 'follow plus button',
    motion: 'pulse',
    aspect: 2.4,
    draw: (g) => {
      fill(g, rrect(6, 22, 228, 56, 28), C.coral, 4.5);
      label(g, '+ FOLLOW', 120, 51, 28, C.white, { line: 0, maxW: 180 });
    },
  },
  {
    id: 'live',
    name: 'Live',
    cat: 'labels',
    tags: 'live stream on air broadcast',
    motion: 'none',
    aspect: 2,
    animated: true,
    draw: (g, t) => {
      fill(g, rrect(6, 24, 188, 52, 12), C.red, 4.5);
      g.save();
      g.globalAlpha = cyc(t, 1) < 0.55 ? 1 : 0.25;
      circle(g, 42, 50, 9, C.white, 0);
      g.restore();
      label(g, 'LIVE', 112, 51, 30, C.white, { line: 0, maxW: 110 });
    },
  },
  {
    id: 'link-below',
    name: 'Link below',
    cat: 'labels',
    tags: 'link in bio description arrow down',
    motion: 'none',
    aspect: 2.4,
    animated: true,
    draw: (g, t) => {
      fill(g, rrect(6, 22, 228, 56, 28), C.white, 4.5);
      label(g, 'LINK BELOW', 104, 51, 26, INK, { line: 0, maxW: 150 });
      const dy = Math.abs(Math.sin(t * 4)) * 6;
      at(g, 200, 48 + dy, 0.3, 90, () => fill(g, 'M10 40 H62 V22 L92 50 L62 78 V60 H10 Z', C.red, 9));
    },
  },
  { id: 'coming-soon', name: 'Coming soon', cat: 'labels', tags: 'soon teaser launch', motion: 'float', aspect: 2.6, draw: (g) => { fill(g, rrect(6, 18, 248, 64, 32), INK, 0); fill(g, rrect(10, 22, 240, 56, 28), C.yellow, 0); label(g, 'COMING SOON', 130, 51, 28, INK, { line: 0, maxW: 200 }); } },
  { id: 'best', name: 'Best ever', cat: 'labels', tags: 'ribbon award top', motion: 'swing', aspect: 1.8, draw: (g) => { fill(g, 'M4 30 H40 V70 H4 L16 50 Z', shade(C.blue, -0.3), 4); fill(g, 'M176 30 H140 V70 H176 L164 50 Z', shade(C.blue, -0.3), 4); fill(g, 'M26 22 H154 V74 H26 Z', C.blue, 4.5); label(g, 'BEST EVER', 90, 49, 26, C.white, { line: 0, maxW: 116 }); } },
];

// ---------------------------------------------------------------- bubbles

const bubbles: StickerDef[] = [
  {
    id: 'bubble-hi',
    name: 'Hi!',
    cat: 'speech',
    tags: 'speech bubble hello talk',
    motion: 'pop',
    aspect: 1.2,
    draw: (g) => {
      fill(g, 'M20 12 H100 Q114 12 114 26 V62 Q114 76 100 76 H48 L26 94 L32 76 H20 Q6 76 6 62 V26 Q6 12 20 12 Z', C.white, 4.5);
      label(g, 'Hi!', 60, 45, 34, INK, { line: 0 });
    },
  },
  {
    id: 'thought',
    name: 'Thinking',
    cat: 'speech',
    tags: 'thought cloud idea hmm',
    motion: 'float',
    aspect: 1.2,
    animated: true,
    draw: (g, t) => {
      at(g, 66, 40, 1.05, 0, () => fill(g, CLOUD, C.white, 4.5));
      circle(g, 26, 82, 6, C.white, 3.5);
      circle(g, 14, 94, 3.5, C.white, 3);
      for (let i = 0; i < 3; i++) circle(g, 54 + i * 12, 46, 3.8, cyc(t * 1.4 - i * 0.25, 1) < 0.5 ? INK : C.grey, 0);
    },
  },
  {
    id: 'shout',
    name: 'Shout',
    cat: 'speech',
    tags: 'yell loud burst comic',
    motion: 'shake',
    aspect: 1.2,
    draw: (g) => {
      fill(g, 'M6 30 L30 24 L28 6 L50 20 L70 4 L76 22 L104 10 L96 32 L118 42 L96 54 L110 76 L80 66 L74 92 L58 70 L34 86 L36 64 L8 64 L24 46 Z', C.yellow, 4.5);
      label(g, 'HEY!', 62, 46, 26, C.red, { line: 4, maxW: 60 });
    },
  },
  {
    id: 'typing',
    name: 'Typing',
    cat: 'speech',
    tags: 'dots chat message writing',
    motion: 'none',
    aspect: 1.6,
    animated: true,
    draw: (g, t) => {
      fill(g, rrect(8, 20, 144, 60, 30), '#e9ebf2', 4.5);
      fill(g, 'M20 70 Q10 90 2 92 Q22 92 36 76 Z', '#e9ebf2', 0);
      for (let i = 0; i < 3; i++) {
        const d = Math.max(0, Math.sin((t * 2 - i * 0.18) * Math.PI * 2));
        circle(g, 54 + i * 26, 50 - d * 7, 8, d > 0.2 ? '#6b7080' : '#a8adbb', 0);
      }
    },
  },
  { id: 'exclaim', name: 'Alert', cat: 'speech', tags: 'exclamation warning important', motion: 'shake', draw: (g) => { circle(g, 50, 50, 44, C.red, 4.5); fill(g, 'M44 20 H56 L54 60 H46 Z', C.white, 3); circle(g, 50, 74, 6.5, C.white, 3); } },
  { id: 'question', name: 'Question', cat: 'speech', tags: 'what why ask', motion: 'swing', draw: (g) => { circle(g, 50, 50, 44, C.purple, 4.5); label(g, '?', 50, 54, 66, C.white, { line: 0 }); } },
];

// ---------------------------------------------------------------- arrows

const arrows: StickerDef[] = [
  { id: 'arrow', name: 'Arrow', cat: 'arrows', tags: 'right point direction', motion: 'nudge', tint: C.red, aspect: 1.4, draw: (g, _t, c) => fill(g, 'M8 38 H82 V16 L132 50 L82 84 V62 H8 Z', c, 4.5) },
  { id: 'arrow-down', name: 'Down arrow', cat: 'arrows', tags: 'down below look', motion: 'drop', tint: C.yellow, draw: (g, _t, c) => fill(g, 'M38 6 H62 V54 H84 L50 94 L16 54 H38 Z', c, 4.5) },
  {
    id: 'arrow-curve',
    name: 'Curved arrow',
    cat: 'arrows',
    tags: 'curve swoosh point',
    motion: 'none',
    tint: C.white,
    animated: true,
    draw: (g, t, c) => {
      const s = penShare(t, 0.8, 2.4);
      drawOn(g, 'M12 80 C16 34 52 18 82 30', s, 100, INK, 11);
      drawOn(g, 'M12 80 C16 34 52 18 82 30', s, 100, c, 6);
      if (s > 0.95) {
        stroke(g, 'M66 16 L84 30 L66 44', INK, 11);
        stroke(g, 'M66 16 L84 30 L66 44', c, 6);
      }
    },
  },
  {
    id: 'scribble-arrow',
    name: 'Hand-drawn arrow',
    cat: 'arrows',
    tags: 'doodle loop pen arrow',
    motion: 'none',
    animated: true,
    tint: INK,
    draw: (g, t, c) => {
      const s = penShare(t, 1.1, 2.8);
      drawOn(g, 'M8 70 C30 74 40 40 28 38 C14 36 22 62 46 60 C70 58 78 40 90 28', s, 170, c, 5);
      if (s > 0.97) stroke(g, 'M76 26 L90 28 L88 42', c, 5);
    },
  },
  {
    id: 'tap',
    name: 'Tap here',
    cat: 'arrows',
    tags: 'hand finger click press point',
    motion: 'none',
    animated: true,
    draw: (g, t) => {
      const d = cyc(t, 1.2);
      g.save();
      g.globalAlpha = 1 - d;
      const p = new Path2D();
      p.arc(40, 22, 6 + d * 18, 0, Math.PI * 2);
      stroke(g, p, C.sky, 4);
      g.restore();
      const press = d < 0.2 ? 4 : 0;
      g.save();
      g.translate(0, press);
      fill(g, 'M34 24 Q34 14 41 14 Q48 14 48 24 V48 L52 46 Q60 42 64 48 L68 46 Q76 42 80 50 L82 50 Q90 50 90 60 V72 Q90 92 70 94 H54 Q40 94 32 80 L20 60 Q16 52 24 50 Q30 50 34 58 Z', C.cream, 4);
      g.restore();
    },
  },
  {
    id: 'cycle',
    name: 'Refresh',
    cat: 'arrows',
    tags: 'loop repeat circle again',
    motion: 'spin',
    tint: C.teal,
    draw: (g, _t, c) => {
      for (const r of [0, 180]) {
        at(g, 50, 50, 1, r, () => {
          stroke(g, 'M18 50 A32 32 0 0 1 72 26', INK, 14);
          stroke(g, 'M18 50 A32 32 0 0 1 72 26', c, 8);
          fill(g, 'M62 12 L88 22 L70 40 Z', c, 3.5);
        });
      }
    },
  },
];

// ---------------------------------------------------------------- shapes

const shapes: StickerDef[] = [
  { id: 'circle', name: 'Circle', cat: 'shapes', tags: 'round dot', motion: 'pulse', tint: C.yellow, draw: (g, _t, c) => circle(g, 50, 50, 44, c, 4.5) },
  { id: 'square', name: 'Rounded square', cat: 'shapes', tags: 'box rectangle', motion: 'wiggle', tint: C.blue, draw: (g, _t, c) => fill(g, rrect(8, 8, 84, 84, 18), c, 4.5) },
  { id: 'star', name: 'Star', cat: 'shapes', tags: 'star favourite rating', motion: 'spin', tint: C.yellow, draw: (g, _t, c) => fill(g, starD(50, 54, 46, 20, 5), c, 4.5) },
  { id: 'triangle', name: 'Triangle', cat: 'shapes', tags: 'triangle play', motion: 'wiggle', tint: C.teal, draw: (g, _t, c) => fill(g, 'M50 8 L94 88 H6 Z', c, 4.5) },
  { id: 'ring', name: 'Ring', cat: 'shapes', tags: 'circle outline highlight', motion: 'pulse', tint: C.red, draw: (g, _t, c) => { const p = new Path2D(); p.arc(50, 50, 40, 0, Math.PI * 2); stroke(g, p, INK, 15); stroke(g, p, c, 9); } },
  { id: 'blob', name: 'Blob', cat: 'shapes', tags: 'organic squiggle shape', motion: 'float', tint: C.pink, animated: true, draw: (g, t, c) => { let d = ''; for (let i = 0; i <= 64; i++) { const a = (i / 64) * Math.PI * 2; const r = 38 + Math.sin(a * 3 + t * 2) * 5 + Math.cos(a * 2 - t * 1.4) * 4; d += (i ? 'L' : 'M') + (50 + Math.cos(a) * r).toFixed(2) + ' ' + (50 + Math.sin(a) * r).toFixed(2); } fill(g, d + 'Z', c, 4.5); } },
  {
    id: 'circle-scribble',
    name: 'Circle it',
    cat: 'shapes',
    tags: 'highlight mark pen circle draw',
    motion: 'none',
    aspect: 1.6,
    tint: C.red,
    animated: true,
    draw: (g, t, c) => drawOn(g, 'M100 22 C70 8 18 14 12 42 C6 72 70 90 120 80 C156 72 160 34 118 20 C96 13 60 14 40 22', penShare(t, 1, 2.8), 420, c, 6),
  },
  { id: 'check', name: 'Check', cat: 'shapes', tags: 'tick yes done correct', motion: 'none', tint: C.green, animated: true, draw: (g, t, c) => { const s = penShare(t, 0.6, 2.4); drawOn(g, 'M14 54 L40 80 L88 22', s, 110, INK, 20); drawOn(g, 'M14 54 L40 80 L88 22', s, 110, c, 12); } },
  { id: 'cross', name: 'Cross', cat: 'shapes', tags: 'x no wrong', motion: 'shake', tint: C.red, draw: (g, _t, c) => { stroke(g, 'M18 18 L82 82 M82 18 L18 82', INK, 22); stroke(g, 'M18 18 L82 82 M82 18 L18 82', c, 14); } },
  { id: 'underline', name: 'Underline', cat: 'shapes', tags: 'swoosh line brush highlight', motion: 'none', aspect: 3, tint: C.yellow, animated: true, draw: (g, t, c) => { const s = penShare(t, 0.8, 2.6); drawOn(g, 'M10 62 C80 40 180 36 290 48', s, 290, INK, 18); drawOn(g, 'M10 62 C80 40 180 36 290 48', s, 290, c, 11); } },
];

// ---------------------------------------------------------------- weather and nature

const nature: StickerDef[] = [
  {
    id: 'sun',
    name: 'Sun',
    cat: 'nature',
    tags: 'sunny summer hot day',
    motion: 'none',
    animated: true,
    draw: (g, t) => {
      at(g, 50, 50, 1, t * 30, () => {
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          fill(g, `M${50 + Math.cos(a - 0.14) * 32} ${50 + Math.sin(a - 0.14) * 32} L${50 + Math.cos(a) * 48} ${50 + Math.sin(a) * 48} L${50 + Math.cos(a + 0.14) * 32} ${50 + Math.sin(a + 0.14) * 32} Z`, C.orange, 3);
        }
      });
      circle(g, 50, 50, 28, C.yellow, 4.5);
      stroke(g, 'M40 54 Q50 62 60 54', INK, 3.5);
      ellipse(g, 41, 45, 2.6, 3.8, INK);
      ellipse(g, 59, 45, 2.6, 3.8, INK);
    },
  },
  { id: 'cloud', name: 'Cloud', cat: 'nature', tags: 'sky weather', motion: 'float', tint: C.white, draw: (g, _t, c) => fill(g, CLOUD, c, 4.5) },
  {
    id: 'rain',
    name: 'Rain',
    cat: 'nature',
    tags: 'rainy weather drops storm',
    motion: 'none',
    animated: true,
    draw: (g, t) => {
      for (let i = 0; i < 6; i++) {
        const d = cyc(t + i * 0.29, 0.9);
        g.save();
        g.globalAlpha = 1 - d * 0.6;
        fill(g, `M${22 + i * 11} ${60 + d * 34} q-3 6 0 7 q3 -1 0 -7 Z`, C.blue, 2);
        g.restore();
      }
      at(g, 50, 38, 0.8, 0, () => fill(g, CLOUD, '#dfe6f2', 5.5));
    },
  },
  { id: 'bolt', name: 'Lightning', cat: 'nature', tags: 'thunder flash energy power', motion: 'shake', tint: C.yellow, animated: true, draw: (g, t, c) => { const on = cyc(t, 1.4) > 0.86; fill(g, 'M58 4 L20 56 H46 L36 96 L82 38 H54 Z', on ? C.white : c, 4.5); } },
  { id: 'snowflake', name: 'Snowflake', cat: 'nature', tags: 'snow winter cold christmas', motion: 'spin', tint: C.sky, draw: (g, _t, c) => { for (let i = 0; i < 6; i++) at(g, 50, 50, 1, i * 60, () => { stroke(g, 'M50 50 V8 M50 22 L40 14 M50 22 L60 14 M50 34 L38 26 M50 34 L62 26', INK, 9); stroke(g, 'M50 50 V8 M50 22 L40 14 M50 22 L60 14 M50 34 L38 26 M50 34 L62 26', c, 4.5); }); } },
  {
    id: 'flower',
    name: 'Flower',
    cat: 'nature',
    tags: 'spring bloom garden daisy',
    motion: 'wiggle',
    tint: C.pink,
    draw: (g, _t, c) => {
      for (let i = 0; i < 6; i++) at(g, 50, 50, 1, i * 60, () => fill(g, 'M50 50 C36 36 38 8 50 8 C62 8 64 36 50 50 Z', c, 3.5));
      circle(g, 50, 50, 13, C.yellow, 3.5);
    },
  },
  { id: 'leaf', name: 'Leaf', cat: 'nature', tags: 'plant green autumn eco', motion: 'swing', tint: C.green, draw: (g, _t, c) => { fill(g, 'M20 84 C10 40 40 10 88 12 C90 60 60 90 20 84 Z', c, 4.5); stroke(g, 'M14 92 L80 20 M40 64 L40 44 M52 52 L66 52 M30 76 L22 62', shade(c, -0.35), 3); } },
  {
    id: 'rainbow',
    name: 'Rainbow',
    cat: 'nature',
    tags: 'colours pride sky',
    motion: 'pop',
    aspect: 1.6,
    draw: (g) => {
      const cols = [C.red, C.orange, C.yellow, C.green, C.blue, C.purple];
      for (let i = 0; i < cols.length; i++) {
        const p = new Path2D();
        p.arc(80, 84, 66 - i * 7, Math.PI, 0);
        stroke(g, p, cols[i]!, 7.5);
      }
      at(g, 22, 80, 0.36, 0, () => fill(g, CLOUD, C.white, 11));
      at(g, 138, 80, 0.36, 0, () => fill(g, CLOUD, C.white, 11));
    },
  },
  {
    id: 'moon',
    name: 'Moon and stars',
    cat: 'nature',
    tags: 'night sleep crescent',
    motion: 'float',
    animated: true,
    draw: (g, t) => {
      fill(g, 'M60 10 C30 12 14 40 22 64 C30 88 62 96 84 78 C56 82 36 60 42 36 C46 22 54 14 60 10 Z', C.gold, 4.5);
      for (const [x, y, s, o] of [[74, 26, 0.18, 0], [84, 52, 0.12, 0.5], [62, 46, 0.1, 1]] as const) {
        const k = 0.6 + 0.4 * Math.sin((t + o) * 4);
        at(g, x, y, s * k, 0, () => fill(g, starD(50, 50, 48, 18, 4), C.yellow, 12));
      }
    },
  },
];

// ---------------------------------------------------------------- doodles

const doodles: StickerDef[] = [
  {
    id: 'sparkles',
    name: 'Sparkles',
    cat: 'doodles',
    tags: 'shine glitter magic stars',
    motion: 'none',
    animated: true,
    draw: (g, t) => {
      const s: [number, number, number, number][] = [[42, 50, 0.7, 0], [76, 24, 0.36, 0.4], [76, 78, 0.28, 0.8]];
      for (const [x, y, k, o] of s) {
        const z = 0.55 + 0.45 * Math.abs(Math.sin((t + o) * 2.6));
        at(g, x, y, k * z, (t + o) * 20, () => fill(g, 'M50 4 C54 40 60 46 96 50 C60 54 54 60 50 96 C46 60 40 54 4 50 C40 46 46 40 50 4 Z', C.yellow, 5));
      }
    },
  },
  { id: 'crown', name: 'Crown', cat: 'doodles', tags: 'king queen royal best', motion: 'bounce', draw: (g) => { fill(g, 'M10 34 L30 56 L50 18 L70 56 L90 34 L82 80 H18 Z', C.gold, 4.5); fill(g, 'M18 80 H82 V90 H18 Z', shade(C.gold, -0.2), 4); circle(g, 50, 62, 6, C.red, 3); circle(g, 30, 68, 4.5, C.blue, 3); circle(g, 70, 68, 4.5, C.green, 3); } },
  {
    id: 'notes',
    name: 'Music notes',
    cat: 'doodles',
    tags: 'music song sing sound',
    motion: 'none',
    animated: true,
    draw: (g, t) => {
      const note = (x: number, y: number, col: string) => {
        const p = new Path2D();
        p.ellipse(x, y, 11, 8.5, -0.35, 0, Math.PI * 2);
        fill(g, p, col, 3.5);
        stroke(g, `M${x + 10} ${y - 2} V${y - 40} Q${x + 24} ${y - 34} ${x + 26} ${y - 20}`, INK, 4.5);
      };
      for (let i = 0; i < 2; i++) {
        const d = cyc(t + i * 0.8, 1.6);
        g.save();
        g.globalAlpha = 0.25 + 0.75 * Math.sin(d * Math.PI);
        note(24 + i * 40 + Math.sin(d * 6) * 5, 90 - d * 26 - i * 8, i ? C.pink : C.blue);
        g.restore();
      }
    },
  },
  {
    id: 'fire',
    name: 'Fire',
    cat: 'doodles',
    tags: 'hot flame lit trending',
    motion: 'none',
    animated: true,
    draw: (g, t) => {
      const f = (k: number) => Math.sin(t * 11 + k) * 3 + Math.sin(t * 17 + k * 2) * 2;
      fill(g, `M50 96 C20 96 12 70 22 50 C28 38 30 30 28 18 C${42 + f(1)} 26 46 36 46 46 C52 34 ${56 + f(2)} 18 ${54 + f(3)} 4 C74 20 90 44 84 70 C80 86 68 96 50 96 Z`, C.orange, 4.5);
      fill(g, `M50 92 C36 92 32 80 36 70 C40 62 42 56 42 48 C50 56 52 64 52 70 C56 62 ${62 + f(4)} 54 ${60 + f(5)} 46 C70 58 72 74 66 84 C62 90 56 92 50 92 Z`, C.yellow, 0);
    },
  },
  { id: '100', name: '100', cat: 'doodles', tags: 'perfect score hundred', motion: 'shake', aspect: 1.3, draw: (g) => { label(g, '100', 64, 44, 50, C.red, { font: 'Permanent Marker', weight: 400, line: 0 }); stroke(g, 'M16 76 Q64 66 112 74', C.red, 5); stroke(g, 'M22 88 Q64 80 106 86', C.red, 5); } },
  {
    id: 'eyes',
    name: 'Eyes',
    cat: 'doodles',
    tags: 'look watch see',
    motion: 'none',
    aspect: 1.3,
    animated: true,
    draw: (g, t) => {
      const lx = Math.sin(t * 1.6) * 8;
      const ly = Math.cos(t * 1.1) * 4;
      for (const x of [38, 92]) {
        ellipse(g, x, 50, 24, 32, C.white, 4.5);
        circle(g, x + lx, 54 + ly, 10, INK, 0);
        circle(g, x + lx + 3, 50 + ly, 3, C.white, 0);
      }
    },
  },
  {
    id: 'idea',
    name: 'Idea',
    cat: 'doodles',
    tags: 'light bulb think smart tip',
    motion: 'none',
    animated: true,
    draw: (g, t) => {
      const glow = 0.5 + 0.5 * Math.sin(t * 4);
      g.save();
      g.globalAlpha = 0.5 * glow;
      circle(g, 50, 40, 44, '#fff3a8', 0);
      g.restore();
      for (let i = 0; i < 5; i++) at(g, 50, 40, 1, -60 + i * 30, () => stroke(g, 'M50 2 V-6', C.gold, 4));
      fill(g, 'M50 8 C28 8 18 30 26 46 C30 54 36 58 36 68 H64 C64 58 70 54 74 46 C82 30 72 8 50 8 Z', glow > 0.5 ? '#ffe45c' : C.yellow, 4.5);
      fill(g, 'M36 68 H64 V84 Q64 92 56 92 H44 Q36 92 36 84 Z', C.grey, 4);
      stroke(g, 'M38 76 H62 M38 84 H62', INK, 3);
      stroke(g, 'M44 50 L50 40 L56 50', shade(C.gold, -0.3), 3);
    },
  },
  { id: 'swirl', name: 'Swirl', cat: 'doodles', tags: 'spiral dizzy hypno', motion: 'spin', tint: C.purple, draw: (g, _t, c) => { let d = ''; for (let i = 0; i <= 120; i++) { const a = (i / 120) * Math.PI * 6; const r = 4 + i * 0.36; d += (i ? 'L' : 'M') + (50 + Math.cos(a) * r).toFixed(2) + ' ' + (50 + Math.sin(a) * r).toFixed(2); } stroke(g, d, INK, 11); stroke(g, d, c, 6); } },
];

export const STICKERS: StickerDef[] = [...faces, ...love, ...party, ...labels, ...bubbles, ...arrows, ...shapes, ...nature, ...doodles];

const byId = new Map(STICKERS.map((s) => [s.id, s]));
export const stickerById = (id: string): StickerDef | undefined => byId.get(id);

/** Stickers whose name, category or tags hold every word of the query. */
export function searchStickers(q: string): StickerDef[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return STICKERS;
  return STICKERS.filter((s) => {
    const hay = `${s.name} ${s.tags} ${CATEGORIES.find((c) => c.id === s.cat)?.label ?? ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
