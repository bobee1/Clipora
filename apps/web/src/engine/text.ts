import { applyTextCase, hasSpans, lineRuns, type TextSpan, bubbleBox, bubbleDef, bubblePath, extrudeSteps, gradientLine, rgba, WORD_IN, wordEntrance, wordIndexAt, type TextBubble, type TextStyle, type WordAnim, type WordSpan } from '@clipora/core';

/** One letter placed on a curve, relative to the text's centre. */
export interface Glyph {
  ch: string;
  x: number;
  y: number;
  rot: number;
}

export interface TextLayout {
  lines: string[];
  widths: number[];
  lineHeight: number;
  /** Size of the whole block, box padding included. */
  width: number;
  height: number;
  font: string;
  padX: number;
  padY: number;
  /** Set when the text is curved: each letter's place and turn. */
  glyphs?: Glyph[];
  /** Set when the text has a bubble: the body's size and the tail below it, in output pixels. */
  bubble?: { bw: number; bh: number; tail: number };
  /**
   * Set when parts of the text have their own style: each line's runs (their font, size and place from the line's
   * start), and each line's baseline, as lines can differ in height.
   */
  rich?: { runs: RichRun[][]; baselines: number[] };
}

export interface RichRun {
  text: string;
  font: string;
  px: number;
  /** From the start of the line, letter spacing included. */
  x: number;
  w: number;
  look: Partial<TextSpan>;
}

/** Lays out a text whose parts have their own size or weight: line by line, run by run. */
function richLayout(ctx: Ctx2D, s: TextStyle, k: number, lines: string[], px: number, spacing: number, padX: number, padY: number): TextLayout {
  const raw = lineRuns(lines, s.spans);
  const widths: number[] = [];
  const heights: number[] = [];
  const tallest: number[] = [];
  setSpacing(ctx, spacing);
  const runs = raw.map((line) => {
    let x = 0;
    let big = 0;
    const out = line.map((r) => {
      const rpx = px * (r.look.scale ?? 1);
      const font = fontString({ ...s, bold: r.look.bold ?? s.bold, italic: r.look.italic ?? s.italic }, rpx);
      ctx.font = font;
      const w = r.text ? ctx.measureText(r.text).width : 0;
      const run: RichRun = { text: r.text, font, px: rpx, x, w, look: r.look };
      x += w;
      big = Math.max(big, r.text ? rpx : 0);
      return run;
    });
    // An empty line, or one with only plain letters, is as tall as the text's own size.
    big = Math.max(big || px, out.some((r) => r.text) ? 0 : px);
    widths.push(Math.max(x, line.every((r) => !r.text) ? (ctx.font = fontString(s, px), ctx.measureText(' ').width) : 0));
    heights.push(big * s.lineHeight);
    tallest.push(big);
    return out;
  });
  setSpacing(ctx, 0);
  ctx.font = fontString(s, px);
  const inner = heights.reduce((a, b) => a + b, 0);
  const height = inner + padY * 2;
  const baselines: number[] = [];
  let y = -height / 2 + padY;
  heights.forEach((h, i) => {
    // The letters' middle at the line's middle: the baseline sits about a third of the letter size below it.
    baselines.push(y + h / 2 + tallest[i]! * 0.35);
    y += h;
  });
  return {
    lines,
    widths,
    lineHeight: px * s.lineHeight,
    width: Math.max(1, ...widths) + padX * 2,
    height,
    font: fontString(s, px),
    padX,
    padY,
    rich: { runs, baselines },
  };
}

export function fontString(s: TextStyle, px: number): string {
  return `${s.italic ? 'italic ' : ''}${s.bold ? 700 : 400} ${px}px "${s.font}", Inter, sans-serif`;
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function setSpacing(ctx: Ctx2D, px: number): void {
  const c = ctx as Ctx2D & { letterSpacing?: string };
  if ('letterSpacing' in c) c.letterSpacing = `${px}px`;
}

/** Largest arc the widest line can bend through at curve 100. */
const MAX_ARC = Math.PI * 1.5;

/** Lays letters out along concentric arcs and returns them centred on (0,0), with the size they cover. */
function curveGlyphs(ctx: Ctx2D, lines: string[], s: TextStyle, spacing: number, lh: number) {
  setSpacing(ctx, 0);
  const adv = lines.map((l) => [...l].map((ch) => ctx.measureText(ch).width + spacing));
  const widths = adv.map((a) => a.reduce((x, y) => x + y, 0) - (a.length ? spacing : 0));
  const wMax = Math.max(1, ...widths);
  const up = s.curve > 0;
  const arc = (Math.abs(s.curve) / 100) * MAX_ARC;
  const R0 = wMax / arc;
  const n = lines.length;
  // Lines sit at yLine(i) before bending; the circle's centre is below the block for an arch, above it for a dip.
  const yLine = (i: number) => (i - (n - 1) / 2) * lh;
  const cy = up ? yLine(n - 1) + R0 : yLine(0) - R0;
  const glyphs: Glyph[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  lines.forEach((line, i) => {
    const R = Math.abs(cy - yLine(i));
    const chars = [...line];
    let pos = -widths[i]! / 2;
    chars.forEach((ch, j) => {
      const w = adv[i]![j]! - spacing;
      const a = (pos + w / 2) / R;
      pos += adv[i]![j]!;
      const x = R * Math.sin(a);
      const y = up ? cy - R * Math.cos(a) : cy + R * Math.cos(a);
      const rot = up ? a : -a;
      glyphs.push({ ch, x, y, rot });
      // Treat each letter as a box of its width by the line height, turned with the letter.
      const hw = w / 2;
      const hh = lh / 2;
      const cs = Math.abs(Math.cos(rot));
      const sn = Math.abs(Math.sin(rot));
      const ex = hw * cs + hh * sn;
      const ey = hw * sn + hh * cs;
      minX = Math.min(minX, x - ex);
      maxX = Math.max(maxX, x + ex);
      minY = Math.min(minY, y - ey);
      maxY = Math.max(maxY, y + ey);
    });
  });
  if (!glyphs.length) return { glyphs, widths, w: 1, h: lh };
  const ox = (minX + maxX) / 2;
  const oy = (minY + maxY) / 2;
  for (const g of glyphs) {
    g.x -= ox;
    g.y -= oy;
  }
  return { glyphs, widths, w: maxX - minX, h: maxY - minY };
}

/** Measures text in output pixels. `k` converts project pixels to output pixels. */
export function layoutText(ctx: Ctx2D, s: TextStyle, k: number): TextLayout {
  const px = s.size * k;
  if (s.bubble && bubbleDef(s.bubble.id)) {
    // The bubble's body sits round the text, with its tail below; the block is the whole bubble.
    const base = layoutText(ctx, { ...s, bubble: null, background: null }, k);
    const g = bubbleBox(s.bubble.id, base.width, base.height, px);
    return { ...base, width: g.bw, height: g.bh + g.tail, padX: (g.bw - base.width) / 2, padY: (g.bh - base.height) / 2, bubble: g };
  }
  const font = fontString(s, px);
  ctx.font = font;
  const spacing = s.letterSpacing * k;
  const lines = (applyTextCase(s.content, s.textCase) || ' ').split('\n');
  const lineHeight = px * s.lineHeight;
  const padX = s.background ? px * s.bgPadX : 0;
  const padY = s.background ? px * s.bgPadY : 0;
  if (s.curve !== 0 && lines.some((l) => l.trim().length > 0)) {
    const c = curveGlyphs(ctx, lines, s, spacing, lineHeight);
    return { lines, widths: c.widths, lineHeight, width: c.w + padX * 2, height: c.h + padY * 2, font, padX, padY, glyphs: c.glyphs };
  }
  if (hasSpans(s)) return richLayout(ctx, s, k, lines, px, spacing, padX, padY);
  setSpacing(ctx, spacing);
  const widths = lines.map((l) => ctx.measureText(l || ' ').width);
  setSpacing(ctx, 0);
  return {
    lines,
    widths,
    lineHeight,
    width: Math.max(1, ...widths) + padX * 2,
    height: lineHeight * lines.length + padY * 2,
    font,
    padX,
    padY,
  };
}

/**
 * Draws text centred on (0,0). `reveal` (0 to 1) draws only the first share of the letters, for typing animations;
 * the layout stays that of the whole text so nothing shifts as letters appear.
 */
export function drawText(
  ctx: Ctx2D,
  s: TextStyle,
  k: number,
  L: TextLayout = layoutText(ctx, s, k),
  reveal = 1,
  mark: [number, number] | { from: number; to: number; frac: number } | null = null,
  keys: [number, number][] | null = null,
  /** Only the letters in [start, end) of the typed content (line breaks counted), for word-by-word captions. */
  win: [number, number] | null = null,
): void {
  if (!L.bubble || !s.bubble) return drawLetters(ctx, s, k, L, reveal, mark, keys, win);
  drawBubble(ctx, s.bubble, L.bubble, k);
  ctx.save();
  ctx.translate(0, -L.bubble.tail / 2);
  drawLetters(ctx, { ...s, background: null }, k, { ...L, height: L.bubble.bh }, reveal, mark, keys, win);
  ctx.restore();
}

/** A colour made darker, for the turned-down corner of a note. */
function shade(hex: string, by = 0.8): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * by));
  return `rgb(${c.join(',')})`;
}

/** Draws a bubble centred on (0,0): body and tail filled, then outlined; a flipped bubble is mirrored. */
function drawBubble(ctx: Ctx2D, b: TextBubble, g: { bw: number; bh: number; tail: number }, k: number): void {
  const def = bubbleDef(b.id);
  if (!def) return;
  const p = bubblePath(b.id, g.bw, g.bh, g.tail);
  ctx.save();
  ctx.translate(-g.bw / 2, -(g.bh + g.tail) / 2);
  if (b.flip) {
    ctx.translate(g.bw, 0);
    ctx.scale(-1, 1);
  }
  const body = new Path2D(p.body);
  const extra = p.extra ? new Path2D(p.extra) : null;
  ctx.fillStyle = b.fill;
  ctx.fill(body);
  if (extra) {
    ctx.fillStyle = b.id === 'note' ? shade(b.fill) : b.fill;
    ctx.fill(extra);
  }
  if (b.line > 0) {
    ctx.lineWidth = b.line * k;
    ctx.strokeStyle = b.stroke;
    ctx.lineJoin = 'round';
    if (def.dash) ctx.setLineDash([b.line * k * 2.4, b.line * k * 1.8]);
    ctx.stroke(body);
    if (extra) ctx.stroke(extra);
  }
  ctx.restore();
}

function drawLetters(
  ctx: Ctx2D,
  s: TextStyle,
  k: number,
  L: TextLayout = layoutText(ctx, s, k),
  reveal = 1,
  /**
   * Part of the text, [start, end) in the typed content, to draw again in the highlight colour; or a karaoke fill:
   * every letter before `from` and the share `frac` of the letters from `from` to `to`.
   */
  mark: [number, number] | { from: number; to: number; frac: number } | null = null,
  /** The key words of a caption, as ranges like the mark's, drawn in the key word colour. */
  keys: [number, number][] | null = null,
  win: [number, number] | null = null,
): void {
  const total = L.glyphs ? L.glyphs.length : L.lines.reduce((n, l) => n + [...l].length, 0);
  let shown = reveal >= 1 ? total : Math.floor(total * Math.max(0, reveal) + 1e-9);
  // A window of the typed content, as letters (line breaks aren't letters).
  let lo = 0;
  if (win) {
    const toLetter = (ci: number) => ci - (L.lines.join('\n').slice(0, Math.max(0, ci)).match(/\n/g)?.length ?? 0);
    lo = Math.max(0, toLetter(win[0]));
    shown = Math.min(shown, toLetter(win[1]));
    const clip = (r: [number, number]): [number, number] | null => {
      const a = Math.max(r[0], win[0]), b = Math.min(r[1], win[1]);
      return b > a ? [a, b] : null;
    };
    keys = keys ? (keys.map(clip).filter(Boolean) as [number, number][]) : null;
    if (mark && Array.isArray(mark)) mark = clip(mark);
  }
  const empty = shown <= lo;
  if (empty && !win) return;
  const px = s.size * k;
  const spacing = s.letterSpacing * k;
  ctx.font = L.font;
  ctx.textBaseline = 'middle';

  if (s.background && s.bgOpacity > 0) {
    ctx.fillStyle = rgba(s.background, s.bgOpacity);
    const r = Math.min(px * s.bgRadius, L.height / 2, L.width / 2);
    ctx.beginPath();
    (ctx as CanvasRenderingContext2D).roundRect(-L.width / 2, -L.height / 2, L.width, L.height, Math.max(0, r));
    ctx.fill();
  }
  // A window with no letters yet still has the box behind the line.
  if (empty) return;

  const left = -L.width / 2 + L.padX;
  const right = L.width / 2 - L.padX;
  const xFor = s.align === 'left' ? left : s.align === 'right' ? right : 0;
  const top = -L.height / 2 + L.padY + L.lineHeight / 2;

  /** Draws every letter once, either filled or outlined; `own` gives styled parts their own colour. */
  const pass = (mode: 'fill' | 'stroke', own = false) => {
    if (L.rich) {
      const base = ctx.fillStyle;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      setSpacing(ctx, spacing);
      let g0 = 0;
      L.rich.runs.forEach((line, i) => {
        const ink = L.widths[i]! - spacing;
        const x0 = s.align === 'left' ? left : s.align === 'right' ? right - ink : -ink / 2;
        for (const r of line) {
          const chars = [...r.text];
          const a = Math.max(lo, g0) - g0;
          const b = Math.min(shown, g0 + chars.length) - g0;
          g0 += chars.length;
          if (b <= a) continue;
          ctx.font = r.font;
          if (mode === 'fill' && own) ctx.fillStyle = r.look.color ?? base;
          const before = a > 0 ? ctx.measureText(chars.slice(0, a).join('')).width : 0;
          const text = chars.slice(a, b).join('');
          if (mode === 'fill') ctx.fillText(text, x0 + r.x + before, L.rich!.baselines[i]!);
          else ctx.strokeText(text, x0 + r.x + before, L.rich!.baselines[i]!);
        }
      });
      if (own) ctx.fillStyle = base;
      ctx.font = L.font;
      ctx.textBaseline = 'middle';
      return;
    }
    if (L.glyphs) {
      ctx.textAlign = 'center';
      setSpacing(ctx, 0);
      for (const g of L.glyphs.slice(lo, shown)) {
        ctx.save();
        ctx.translate(g.x, g.y);
        ctx.rotate(g.rot);
        if (mode === 'fill') ctx.fillText(g.ch, 0, 0);
        else ctx.strokeText(g.ch, 0, 0);
        ctx.restore();
      }
      return;
    }
    ctx.textAlign = s.align;
    setSpacing(ctx, spacing);
    // Canvas adds the spacing after every letter, the last one too; move centred and right-aligned lines back by it.
    const shift = spacing === 0 ? 0 : s.align === 'center' ? spacing / 2 : s.align === 'right' ? spacing : 0;
    let g0 = 0;
    L.lines.forEach((line, i) => {
      const chars = [...line];
      const a = Math.max(lo, g0) - g0;
      const b = Math.min(shown, g0 + chars.length) - g0;
      g0 += chars.length;
      if (b <= a) return;
      const y = top + i * L.lineHeight;
      if (a === 0 && b === chars.length) {
        if (mode === 'fill') ctx.fillText(line, xFor + shift, y);
        else ctx.strokeText(line, xFor + shift, y);
        return;
      }
      // Part of a line: draw from where that letter sits in the whole line.
      const ink = L.widths[i]! - spacing;
      const x0 = s.align === 'left' ? left : s.align === 'right' ? right - ink : -ink / 2;
      const before = a > 0 ? ctx.measureText(chars.slice(0, a).join('')).width : 0;
      ctx.textAlign = 'left';
      if (mode === 'fill') ctx.fillText(chars.slice(a, b).join(''), x0 + before, y);
      else ctx.strokeText(chars.slice(a, b).join(''), x0 + before, y);
      ctx.textAlign = s.align;
    });
  };

  // Canvas shadows are measured on the screen, outside the current scale and turn, so map ours through them.
  const T = ctx.getTransform();
  const m = Math.hypot(T.a, T.b) || 1;
  const toScreen = (vx: number, vy: number) => ({ x: T.a * vx + T.c * vy, y: T.b * vx + T.d * vy });

  /** The letters' fill: the text colour, or a gradient across the text's own box. */
  let paint: string | CanvasGradient = s.color;
  if (s.fill && s.fill.stops.length >= 2) {
    const g = gradientLine(s.fill.angle, Math.max(1, L.width - L.padX * 2), Math.max(1, L.height - L.padY * 2));
    const cg = ctx.createLinearGradient(g.x0, g.y0, g.x1, g.y1);
    s.fill.stops.forEach((c, i) => cg.addColorStop(i / (s.fill!.stops.length - 1), c));
    paint = cg;
  }

  const hasStroke = s.strokeWidth > 0;
  if (hasStroke) {
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = s.strokeWidth * k * 2;
    ctx.strokeStyle = s.strokeColor;
  }

  if (s.glow > 0) {
    ctx.save();
    ctx.shadowColor = s.glowColor;
    ctx.shadowBlur = s.glow * px * m;
    ctx.fillStyle = s.glowColor;
    ctx.strokeStyle = s.glowColor;
    for (let i = 0; i < 2; i++) pass(hasStroke ? 'stroke' : 'fill');
    ctx.restore();
  }

  ctx.save();
  let shadowLive = false;
  if (s.shadow && s.shadowOpacity > 0) {
    const a = (s.shadowAngle * Math.PI) / 180;
    ctx.shadowColor = rgba(s.shadowColor, s.shadowOpacity);
    const off = toScreen(Math.cos(a) * s.shadowDistance * px, Math.sin(a) * s.shadowDistance * px);
    ctx.shadowBlur = s.shadowBlur * px * m;
    ctx.shadowOffsetX = off.x;
    ctx.shadowOffsetY = off.y;
    shadowLive = true;
  }
  // The shadow falls once, from the lowest layer drawn.
  const shadowDone = () => {
    if (shadowLive) ctx.shadowColor = 'transparent';
    shadowLive = false;
  };
  const o2 = s.outline2 && s.outline2.width > 0 ? s.outline2 : null;
  const outerWidth = (s.strokeWidth + (o2?.width ?? 0)) * k * 2;
  if (s.extrude && s.extrude.depth > 0) {
    // The 3D side: copies of the letters and their outlines, stepped out one pixel at a time, deepest first.
    ctx.fillStyle = s.extrude.color;
    ctx.strokeStyle = s.extrude.color;
    ctx.lineJoin = 'round';
    ctx.lineWidth = outerWidth;
    for (const o of extrudeSteps(s.extrude, px)) {
      ctx.save();
      ctx.translate(o.x, o.y);
      if (outerWidth > 0) pass('stroke');
      pass('fill');
      ctx.restore();
      shadowDone();
    }
  }
  if (o2) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = outerWidth;
    ctx.strokeStyle = o2.color;
    pass('stroke');
    shadowDone();
  }
  if (hasStroke) {
    ctx.lineWidth = s.strokeWidth * k * 2;
    ctx.strokeStyle = s.strokeColor;
    pass('stroke');
    shadowDone();
  }
  ctx.fillStyle = paint;
  pass('fill', true);
  ctx.restore();

  // Styled parts have their own colours, which the caption highlights leave alone.
  if (L.rich) {
    mark = null;
    keys = null;
  }
  if (mark && !Array.isArray(mark) && s.highlight && reveal >= 1) {
    karaokeFill(ctx, s, L, mark, spacing, left, right, top);
    mark = null;
  }
  // Key words first, then the spoken word over them.
  if (keys?.length && s.keyColor && reveal >= 1) paintRanges(ctx, s, L, keys, s.keyColor, spacing, left, right, top);
  if (mark && Array.isArray(mark) && s.highlight && reveal >= 1) paintRanges(ctx, s, L, [mark], s.highlight, spacing, left, right, top);

  if (L.rich) {
    // Each run underlined on its own, in its own colour and at its own size.
    setSpacing(ctx, spacing);
    let g0 = 0;
    L.rich.runs.forEach((line, i) => {
      const ink = L.widths[i]! - spacing;
      const x0 = s.align === 'left' ? left : s.align === 'right' ? right - ink : -ink / 2;
      for (const r of line) {
        const chars = [...r.text];
        const b = Math.min(shown, g0 + chars.length) - g0;
        const a = Math.max(lo, g0) - g0;
        g0 += chars.length;
        if (!(r.look.underline ?? s.underline) || b <= a || !r.text.trim()) continue;
        ctx.font = r.font;
        const x1 = a > 0 ? ctx.measureText(chars.slice(0, a).join('')).width : 0;
        const x2 = ctx.measureText(chars.slice(0, b).join('')).width - (b === chars.length ? spacing : 0);
        ctx.fillStyle = r.look.color ?? paint;
        ctx.fillRect(x0 + r.x + x1, L.rich!.baselines[i]! + r.px * 0.08, Math.max(0, x2 - x1), Math.max(1, r.px * 0.06));
      }
    });
    ctx.font = L.font;
  } else if (s.underline && !L.glyphs) {
    ctx.fillStyle = paint;
    let left3 = shown;
    L.lines.forEach((line, i) => {
      if (left3 <= 0) return;
      const chars = [...line];
      const y = top + i * L.lineHeight;
      const full = Math.max(0, L.widths[i]! - spacing);
      let w = full;
      if (chars.length > left3) {
        setSpacing(ctx, spacing);
        w = Math.max(0, ctx.measureText(chars.slice(0, left3).join('')).width - spacing);
        const x0 = s.align === 'left' ? left : s.align === 'right' ? right - full : -full / 2;
        ctx.fillRect(x0, y + px * 0.42, w, Math.max(1, px * 0.06));
        left3 = 0;
        return;
      }
      left3 -= chars.length;
      const x0 = s.align === 'left' ? left : s.align === 'right' ? right - w : -w / 2;
      ctx.fillRect(x0, y + px * 0.42, w, Math.max(1, px * 0.06));
    });
  }
  setSpacing(ctx, 0);
}

/** Draws parts of the text again in a colour: each range is [start, end) in the typed content, line breaks counted. */
function paintRanges(ctx: Ctx2D, s: TextStyle, L: TextLayout, ranges: [number, number][], color: string, spacing: number, left: number, right: number, top: number): void {
  ctx.save();
  ctx.fillStyle = color;
  // Glyph and line positions count letters without the line breaks; the mark counts them.
  let off = 0;
  if (L.glyphs) {
    ctx.textAlign = 'center';
    setSpacing(ctx, 0);
    let g = 0;
    L.lines.forEach((line, i) => {
      const chars = [...line];
      chars.forEach((_, j) => {
        const at = off + j;
        const gl = L.glyphs![g++];
        if (gl && ranges.some((r) => at >= r[0] && at < r[1])) {
          ctx.save();
          ctx.translate(gl.x, gl.y);
          ctx.rotate(gl.rot);
          ctx.fillText(gl.ch, 0, 0);
          ctx.restore();
        }
      });
      off += chars.length + (i < L.lines.length - 1 ? 1 : 0);
    });
  } else {
    ctx.textAlign = 'left';
    setSpacing(ctx, spacing);
    L.lines.forEach((line, i) => {
      const chars = [...line];
      for (const r of ranges) {
        const a = Math.max(r[0] - off, 0);
        const b = Math.min(r[1] - off, chars.length);
        if (b <= a) continue;
        const ink = L.widths[i]! - spacing;
        const x0 = s.align === 'left' ? left : s.align === 'right' ? right - ink : -ink / 2;
        const before = a > 0 ? ctx.measureText(chars.slice(0, a).join('')).width : 0;
        ctx.fillText(chars.slice(a, b).join(''), x0 + before, top + i * L.lineHeight);
      }
      off += chars.length + 1;
    });
  }
  ctx.restore();
}

/** Draws the karaoke fill: the letters already sung in the highlight colour, and the word being sung filled to `frac`. */
function karaokeFill(
  ctx: Ctx2D,
  s: TextStyle,
  L: TextLayout,
  m: { from: number; to: number; frac: number },
  spacing: number,
  left: number,
  right: number,
  top: number,
): void {
  if (m.to <= 0 && m.frac <= 0) return;
  ctx.save();
  ctx.fillStyle = s.highlight!;
  let off = 0;
  if (L.glyphs) {
    // Curved text: whole letters, the sung word letter by letter.
    ctx.textAlign = 'center';
    setSpacing(ctx, 0);
    let g = 0;
    const n = Math.max(1, m.to - m.from);
    L.lines.forEach((line, i) => {
      const chars = [...line];
      chars.forEach((_, j) => {
        const at = off + j;
        const gl = L.glyphs![g++];
        const on = at < m.from || (at < m.to && (at - m.from + 0.5) / n <= m.frac);
        if (gl && on) {
          ctx.save();
          ctx.translate(gl.x, gl.y);
          ctx.rotate(gl.rot);
          ctx.fillText(gl.ch, 0, 0);
          ctx.restore();
        }
      });
      off += chars.length + (i < L.lines.length - 1 ? 1 : 0);
    });
  } else {
    ctx.textAlign = 'left';
    setSpacing(ctx, spacing);
    L.lines.forEach((line, i) => {
      const chars = [...line];
      const ink = L.widths[i]! - spacing;
      const x0 = s.align === 'left' ? left : s.align === 'right' ? right - ink : -ink / 2;
      const y = top + i * L.lineHeight;
      // Letters of this line already sung.
      const sung = Math.min(Math.max(m.from - off, 0), chars.length);
      if (sung > 0) ctx.fillText(chars.slice(0, sung).join(''), x0, y);
      // The word being sung, clipped to how far it has got.
      const a = Math.max(m.from - off, 0);
      const b = Math.min(m.to - off, chars.length);
      if (b > a && m.frac > 0) {
        const before = a > 0 ? ctx.measureText(chars.slice(0, a).join('')).width : 0;
        const word = ctx.measureText(chars.slice(a, b).join('')).width - spacing;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x0 + before - 2, y - L.lineHeight, word * m.frac + 2, L.lineHeight * 2);
        ctx.clip();
        ctx.fillText(chars.slice(a, b).join(''), x0 + before, y);
        ctx.restore();
      }
      off += chars.length + 1;
    });
  }
  ctx.restore();
}

/** Where part of the text sits, [start, end) in the typed content: its middle, in the text's own drawing space. */
function rangeMiddle(ctx: Ctx2D, s: TextStyle, k: number, L: TextLayout, start: number, end: number): { x: number; y: number } {
  const lift = L.bubble ? -L.bubble.tail / 2 : 0;
  const H = L.bubble ? L.bubble.bh : L.height;
  const top = -H / 2 + L.padY + L.lineHeight / 2 + lift;
  if (L.glyphs) {
    const toLetter = (ci: number) => ci - (L.lines.join('\n').slice(0, ci).match(/\n/g)?.length ?? 0);
    const gs = L.glyphs.slice(toLetter(start), toLetter(end));
    if (!gs.length) return { x: 0, y: top };
    return { x: gs.reduce((a, g) => a + g.x, 0) / gs.length, y: gs.reduce((a, g) => a + g.y, 0) / gs.length + lift };
  }
  const spacing = s.letterSpacing * k;
  ctx.font = L.font;
  setSpacing(ctx, spacing);
  let off = 0;
  let out = { x: 0, y: top };
  L.lines.forEach((line, i) => {
    const chars = [...line];
    if (start >= off && start <= off + chars.length) {
      const left = -L.width / 2 + L.padX;
      const right = L.width / 2 - L.padX;
      const ink = L.widths[i]! - spacing;
      const x0 = s.align === 'left' ? left : s.align === 'right' ? right - ink : -ink / 2;
      const a = start - off, b = Math.min(chars.length, end - off);
      const before = a > 0 ? ctx.measureText(chars.slice(0, a).join('')).width : 0;
      const w = ctx.measureText(chars.slice(a, b).join('')).width - spacing;
      out = { x: x0 + before + w / 2, y: top + i * L.lineHeight };
    }
    off += chars.length + 1;
  });
  setSpacing(ctx, 0);
  return out;
}

/**
 * A caption drawn word by word: the words already spoken, then the word being spoken with its entrance (it pops,
 * rises or fades in); or, with `one`, only the word being spoken, on its own. Nothing shows before the first word.
 */
export function drawWordByWord(
  ctx: Ctx2D,
  s: TextStyle,
  k: number,
  spans: WordSpan[],
  local: number,
  anim: WordAnim,
  mark: [number, number] | { from: number; to: number; frac: number } | null,
  keys: [number, number][] | null,
): void {
  const i = wordIndexAt(spans, local);
  if (i < 0 || !spans.length) return;
  const w = spans[i]!;
  const e = wordEntrance(anim.style, (local - w.t0) / WORD_IN);
  const px = s.size * k;
  if (anim.one) {
    const key = keys?.some((r) => r[0] <= w.start && r[1] >= w.end);
    const one: TextStyle = { ...s, content: s.content.slice(w.start, w.end), color: key && s.keyColor ? s.keyColor : s.color, curve: 0, fill: key ? null : s.fill };
    const spoken = !!mark && s.highlight;
    if (spoken) one.color = s.highlight!;
    ctx.save();
    ctx.translate(0, e.dy * px);
    ctx.scale(e.scale, e.scale);
    ctx.globalAlpha *= e.alpha;
    drawText(ctx, one, k);
    ctx.restore();
    return;
  }
  const L = layoutText(ctx, s, k);
  if (w.start > 0) drawText(ctx, s, k, L, 1, mark, keys, [0, w.start]);
  else if (s.background || s.bubble) drawText(ctx, s, k, L, 1, null, null, [0, 0]);
  const m = rangeMiddle(ctx, s, k, L, w.start, w.end);
  ctx.save();
  ctx.translate(m.x, m.y + e.dy * px);
  ctx.scale(e.scale, e.scale);
  ctx.translate(-m.x, -m.y);
  ctx.globalAlpha *= e.alpha;
  // The box or bubble is drawn once, with the words before; the word itself goes over it.
  if (L.bubble && s.bubble) {
    ctx.translate(0, -L.bubble.tail / 2);
    drawLetters(ctx, { ...s, background: null }, k, { ...L, height: L.bubble.bh }, 1, mark, keys, [w.start, w.end]);
  } else drawLetters(ctx, { ...s, background: null }, k, L, 1, mark, keys, [w.start, w.end]);
  ctx.restore();
}
