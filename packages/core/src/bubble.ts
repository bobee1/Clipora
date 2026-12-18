import type { BubbleId, TextBubble, TextStyle } from './types';

/**
 * Text bubbles: a shape behind the text that grows with it, many with a tail pointing at the speaker. Clipora's own
 * shapes. Sizes are in shares of the text size, so a bubble keeps its look at any size.
 */
export interface BubbleDef {
  id: BubbleId;
  label: string;
  /** Room around the text, across and down, in shares of the text size. */
  pad: [number, number];
  /** How much bigger than the text block the body is, for round shapes that must fit a box inside them. */
  grow: [number, number];
  /** Tail length in shares of the text size; 0 has no tail. */
  tail: number;
  fill: string;
  stroke: string;
  line: number;
  /** The text colour that reads well on this fill. */
  ink: string;
  dash?: boolean;
}

export const BUBBLES: BubbleDef[] = [
  { id: 'speech', label: 'Speech', pad: [0.55, 0.4], grow: [1, 1], tail: 0.7, fill: '#ffffff', stroke: '#141414', line: 3, ink: '#141414' },
  { id: 'round', label: 'Round', pad: [0.35, 0.3], grow: [1.3, 1.35], tail: 0.7, fill: '#ffffff', stroke: '#141414', line: 3, ink: '#141414' },
  { id: 'thought', label: 'Thought', pad: [0.45, 0.45], grow: [1.25, 1.35], tail: 0.95, fill: '#ffffff', stroke: '#141414', line: 3, ink: '#141414' },
  { id: 'shout', label: 'Shout', pad: [0.5, 0.55], grow: [1.45, 1.7], tail: 0.6, fill: '#ffd23f', stroke: '#141414', line: 3, ink: '#141414' },
  { id: 'box', label: 'Box', pad: [0.5, 0.35], grow: [1, 1], tail: 0.6, fill: '#ffffff', stroke: '#141414', line: 3, ink: '#141414' },
  { id: 'chat', label: 'Chat', pad: [0.6, 0.38], grow: [1, 1], tail: 0.45, fill: '#2f6fe0', stroke: '#141414', line: 0, ink: '#ffffff' },
  { id: 'callout', label: 'Callout', pad: [0.5, 0.35], grow: [1, 1], tail: 0.55, fill: '#141414', stroke: '#ffffff', line: 0, ink: '#ffffff' },
  { id: 'whisper', label: 'Whisper', pad: [0.35, 0.3], grow: [1.3, 1.35], tail: 0.6, fill: '#ffffff', stroke: '#141414', line: 2.5, ink: '#141414', dash: true },
  { id: 'pill', label: 'Pill', pad: [0.7, 0.3], grow: [1, 1], tail: 0, fill: '#e8365d', stroke: '#141414', line: 0, ink: '#ffffff' },
  { id: 'tag', label: 'Tag', pad: [1, 0.3], grow: [1, 1], tail: 0, fill: '#141414', stroke: '#ffffff', line: 0, ink: '#ffffff' },
  { id: 'note', label: 'Note', pad: [0.6, 0.5], grow: [1, 1], tail: 0, fill: '#fff3a8', stroke: '#8a7a1c', line: 0, ink: '#3a2f00' },
];

export function bubbleDef(id: BubbleId | undefined | null): BubbleDef | undefined {
  return id ? BUBBLES.find((b) => b.id === id) : undefined;
}

/** A bubble with its shape's own colours. */
export function newBubble(id: BubbleId, flip = false): TextBubble {
  const d = bubbleDef(id)!;
  return { id, fill: d.fill, stroke: d.stroke, line: d.line, ...(flip ? { flip } : {}) };
}

/** The body size and tail length, in pixels, for a text block tw by th at text size px. */
export function bubbleBox(id: BubbleId, tw: number, th: number, px: number): { bw: number; bh: number; tail: number } {
  const d = bubbleDef(id)!;
  const bw = tw * d.grow[0] + 2 * px * d.pad[0];
  const bh = th * d.grow[1] + 2 * px * d.pad[1];
  return { bw: Math.max(bw, bh * 0.6), bh, tail: px * d.tail };
}

const f = (v: number) => +v.toFixed(2);
const pt = (x: number, y: number) => `${f(x)},${f(y)}`;

/** A rounded box W by H with corner r, and a tail on its bottom edge from x=a back to x=b through the tip. */
function roundBox(W: number, H: number, r: number, tail?: { a: number; b: number; tip: [number, number] }): string {
  r = Math.max(0, Math.min(r, W / 2, H / 2));
  const arc = (x: number, y: number) => (r > 0 ? ` A${f(r)},${f(r)} 0 0 1 ${pt(x, y)}` : ` L${pt(x, y)}`);
  let s = `M${pt(r, 0)} H${f(W - r)}${arc(W, r)} V${f(H - r)}${arc(W - r, H)}`;
  if (tail) s += ` H${f(tail.a)} L${pt(...tail.tip)} L${pt(tail.b, H)}`;
  return s + ` H${f(r)}${arc(0, H - r)} V${f(r)}${arc(r, 0)} Z`;
}

const circle = (x: number, y: number, r: number) => `M${pt(x + r, y)} A${f(r)},${f(r)} 0 1 1 ${pt(x - r, y)} A${f(r)},${f(r)} 0 1 1 ${pt(x + r, y)} Z`;

/**
 * The bubble's outline as SVG path data, in a box from (0,0) to (bw, bh + tail): the body on top, the tail below it
 * pointing down and to the left (a flipped bubble is mirrored when drawn). `extra` is a second part drawn the same way
 * (the small circles of a thought, the turned-down corner of a note).
 */
export function bubblePath(id: BubbleId, bw: number, bh: number, tail: number): { body: string; extra?: string } {
  const W = bw;
  const H = bh;
  const T = tail;
  const tip: [number, number] = [W * 0.14, H + T];
  switch (id) {
    case 'speech':
    case 'box': {
      const r = id === 'box' ? 0 : Math.min(H * 0.4, W * 0.3);
      const b = Math.max(r, W * 0.18);
      const a = Math.min(W - r, Math.max(b + H * 0.35, W * 0.32));
      return { body: roundBox(W, H, r, { a, b, tip }) };
    }
    case 'chat': {
      const r = Math.min(H * 0.5, W / 2);
      const a = Math.min(W - r, Math.max(r * 0.8, W * 0.16));
      const arc = (x: number, y: number) => ` A${f(r)},${f(r)} 0 0 1 ${pt(x, y)}`;
      return { body: `M${pt(r, 0)} H${f(W - r)}${arc(W, r)} V${f(H - r)}${arc(W - r, H)} H${f(a)} L${pt(0, H + T)} V${f(r)}${arc(r, 0)} Z` };
    }
    case 'callout': {
      const r = Math.min(H * 0.22, W * 0.2);
      const half = Math.min(T * 0.7, W / 2 - r);
      return { body: roundBox(W, H, r, { a: W / 2 + half, b: W / 2 - half, tip: [W / 2, H + T] }) };
    }
    case 'pill':
      return { body: roundBox(W, H, H / 2) };
    case 'round':
    case 'whisper': {
      const cx = W / 2, cy = H / 2, rx = W / 2, ry = H / 2;
      const P = (deg: number) => pt(cx + rx * Math.cos((deg * Math.PI) / 180), cy + ry * Math.sin((deg * Math.PI) / 180));
      return { body: `M${P(128)} A${f(rx)},${f(ry)} 0 1 1 ${P(104)} L${pt(...tip)} Z` };
    }
    case 'thought': {
      const cx = W / 2, cy = H / 2;
      const n = Math.max(9, Math.min(22, Math.round((Math.PI * (W + H)) / 2 / (H * 0.42))));
      const bx = (W / 2) * 0.86, by = (H / 2) * 0.8;
      const c = Math.cos(Math.PI / n);
      const cxr = 2 * (W / 2) - bx * c, cyr = 2 * (H / 2) - by * c;
      let s = '';
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * 2 * Math.PI, m = ((i + 0.5) / n) * 2 * Math.PI, a1 = ((i + 1) / n) * 2 * Math.PI;
        if (i === 0) s += `M${pt(cx + bx * Math.cos(a0), cy + by * Math.sin(a0))}`;
        s += ` Q${pt(cx + cxr * Math.cos(m), cy + cyr * Math.sin(m))} ${pt(cx + bx * Math.cos(a1), cy + by * Math.sin(a1))}`;
      }
      const r1 = T * 0.26, r2 = T * 0.15;
      const extra = circle(Math.max(r1, W * 0.26), H + T * 0.22, r1) + ' ' + circle(Math.max(r2, W * 0.15), H + T * 0.8, r2);
      return { body: s + ' Z', extra };
    }
    case 'shout': {
      const cx = W / 2, cy = H / 2, n = 16;
      const pts: string[] = [];
      let tipDone = false;
      for (let i = 0; i < n * 2; i++) {
        const a = (i / (n * 2)) * 2 * Math.PI - Math.PI / 2;
        const deg = ((a * 180) / Math.PI + 360) % 360;
        if (i % 2 === 0 && !tipDone && deg > 100 && deg < 140) {
          pts.push(pt(...tip));
          tipDone = true;
          continue;
        }
        const k = i % 2 ? 0.76 : i % 6 === 0 ? 1 : 0.92;
        pts.push(pt(cx + (W / 2) * k * Math.cos(a), cy + (H / 2) * k * Math.sin(a)));
      }
      return { body: 'M' + pts.join(' L') + ' Z' };
    }
    case 'tag': {
      const n = Math.min(H * 0.35, W * 0.12);
      return { body: `M0,0 H${f(W)} L${pt(W - n, H / 2)} L${pt(W, H)} H0 L${pt(n, H / 2)} Z` };
    }
    case 'note': {
      const k = Math.min(H, W) * 0.3;
      return { body: `M0,0 H${f(W - k)} L${pt(W, k)} V${f(H)} H0 Z`, extra: `M${pt(W - k, 0)} V${f(k)} H${f(W)} Z` };
    }
  }
}

/** How far apart two colours' brightness is, 0 to 1. */
export function brightnessGap(a: string, b: string): number {
  const lum = (h: string) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
    if (!m) return 0.5;
    const n = parseInt(m[1]!, 16);
    return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  };
  return Math.abs(lum(a) - lum(b));
}

/**
 * Puts a bubble on a text style (null takes it off). A new shape brings its own colours and keeps the tail side; when
 * the text would be hard to read on the new fill, the text takes the shape's own ink colour. The plain box goes, as
 * the bubble takes its place.
 */
export function applyBubble(s: TextStyle, id: BubbleId | null): void {
  const old = s.bubble;
  if (!id) {
    if (old?.was) {
      // Only undo the colour the bubble chose; a colour picked since stays.
      if (old.was.color !== s.color && BUBBLES.some(d => d.ink === s.color)) s.color = old.was.color;
      if (s.background === null) s.background = old.was.background;
    }
    delete s.bubble;
    return;
  }
  const was = old?.was ?? { color: s.color, background: s.background };
  const b = newBubble(id, !!old?.flip);
  b.was = was;
  s.bubble = b;
  s.background = null;
  // A colour the last bubble chose gives way; one picked by hand stays.
  const keep = old && BUBBLES.some(d => d.ink === s.color) ? was.color : s.color;
  s.color = brightnessGap(keep, b.fill) < 0.35 ? bubbleDef(id)!.ink : keep;
}
