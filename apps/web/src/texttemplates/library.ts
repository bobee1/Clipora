/**
 * Text templates: animated titles, lower thirds, social calls to action, labels, quotes and endings, drawn by
 * Clipora. Each template draws into its own box (design pixels for a 1080-pixel short side) from the clip's
 * time and length, so the opening plays at the start and the closing at the end however long the clip is.
 */
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type TemplateCategory = 'Titles' | 'Lower thirds' | 'Social' | 'Labels' | 'Quotes' | 'Endings';
export const TEMPLATE_CATEGORIES: TemplateCategory[] = ['Titles', 'Lower thirds', 'Social', 'Labels', 'Quotes', 'Endings'];

export interface TplState {
  ctx: Ctx2D;
  /** Seconds since the clip began, and the clip's length. */
  t: number;
  dur: number;
  texts: string[];
  font: string;
  color: string;
  accent: string;
}

export interface TemplateDef {
  id: string;
  name: string;
  category: TemplateCategory;
  /** Box in design pixels. */
  w: number;
  h: number;
  fields: { label: string; text: string }[];
  accent: string;
  font: string;
  color: string;
  duration: number;
  /** Search words besides the name. */
  tags: string;
  /** Where it goes when added, as the clip's position (shares of the frame from its centre); the middle if unset. */
  place?: { x: number; y: number };
  draw(s: TplState): void;
}

// ---- timing ----
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Progress of a part that starts at a and takes len seconds. */
const p = (t: number, a: number, len: number) => clamp01((t - a) / len);
/** Progress of the closing, which takes len seconds and ends with the clip. */
const out = (s: TplState, len = 0.45) => clamp01((s.t - (s.dur - len)) / len);
const oc = (x: number) => 1 - (1 - x) ** 3;
const ioc = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const ob = (x: number) => {
  const c = 1.70158;
  return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
};
const ic = (x: number) => x * x * x;

// ---- drawing ----
function face(s: TplState, size: number, weight = 700, italic = false, family?: string): string {
  return `${italic ? 'italic ' : ''}${weight} ${size}px "${family ?? s.font}", Inter, sans-serif`;
}

function spacing(ctx: Ctx2D, px: number): void {
  (ctx as unknown as { letterSpacing: string }).letterSpacing = `${px}px`;
}

/** Sets the font, shrinking the size until the text fits maxW; returns the size used. */
function fit(s: TplState, text: string, size: number, maxW: number, weight = 700, track = 0): number {
  const { ctx } = s;
  let z = size;
  for (let i = 0; i < 30; i++) {
    ctx.font = face(s, z, weight);
    spacing(ctx, track * z);
    if (ctx.measureText(text).width <= maxW || z < 8) break;
    z *= 0.92;
  }
  return z;
}

/** Breaks text into lines no wider than maxW at the font set now. */
function wrap(ctx: Ctx2D, text: string, maxW: number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? line + ' ' + word : word;
      if (line && ctx.measureText(next).width > maxW) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

function rr(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

/** Dark or light ink, whichever reads on the given background. */
export function inkOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#111111';
  const n = parseInt(m[1]!, 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111111' : '#ffffff';
}

function shadow(ctx: Ctx2D, on: boolean, blur = 12, alpha = 0.45): void {
  ctx.shadowColor = on ? `rgba(0,0,0,${alpha})` : 'transparent';
  ctx.shadowBlur = on ? blur : 0;
  ctx.shadowOffsetY = on ? blur / 4 : 0;
}

const txt = (s: TplState, i: number) => s.texts[i] ?? '';

// ---- the templates ----
export const TEMPLATES: TemplateDef[] = [
  {
    id: 'rise',
    name: 'Rise up',
    category: 'Titles',
    tags: 'headline bold bar reveal',
    w: 900,
    h: 300,
    fields: [
      { label: 'Title', text: 'BIG NEWS' },
      { label: 'Subtitle', text: 'Something new is here' },
    ],
    accent: '#ff4f73',
    font: 'Anton',
    color: '#ffffff',
    duration: 4,
    draw(s) {
      const { ctx } = s;
      const o = out(s);
      const a = 1 - o;
      // The title rises out of a line in the middle.
      const z = fit(s, txt(s, 0), 150, 860, 400, 0.02);
      const lift = (1 - oc(p(s.t, 0, 0.55))) * 170 + ic(o) * -60;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, 900, 180);
      ctx.clip();
      ctx.font = face(s, z, 400);
      spacing(ctx, 0.02 * z);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = s.color;
      ctx.globalAlpha = a;
      shadow(ctx, true);
      ctx.fillText(txt(s, 0), 450, 168 + lift);
      ctx.restore();
      // The bar grows from the middle.
      const bw = 640 * ioc(p(s.t, 0.2, 0.45)) * (1 - ioc(o));
      ctx.fillStyle = s.accent;
      ctx.globalAlpha = 1;
      ctx.fillRect(450 - bw / 2, 190, bw, 12);
      // The subtitle comes up after.
      const q = oc(p(s.t, 0.4, 0.5));
      ctx.save();
      ctx.globalAlpha = q * a;
      fit(s, txt(s, 1), 46, 820, 400, 0.04);
      ctx.textAlign = 'center';
      ctx.fillStyle = s.color;
      shadow(ctx, true, 8);
      ctx.fillText(txt(s, 1), 450, 268 + (1 - q) * 20);
      ctx.restore();
    },
  },
  {
    id: 'split',
    name: 'Split',
    category: 'Titles',
    tags: 'two lines slide motivational',
    w: 900,
    h: 330,
    fields: [
      { label: 'First line', text: 'MAKE IT' },
      { label: 'Second line', text: 'HAPPEN' },
    ],
    accent: '#ffcc33',
    font: 'Montserrat',
    color: '#ffffff',
    duration: 4,
    draw(s) {
      const { ctx } = s;
      const o = ioc(out(s));
      const l = 700 * ioc(p(s.t, 0, 0.5)) * (1 - o);
      ctx.fillStyle = s.accent;
      ctx.fillRect(450 - l / 2, 161, l, 8);
      ctx.textAlign = 'center';
      ctx.fillStyle = s.color;
      shadow(ctx, true);
      // Each line slides out from behind the bar: the first up, the second down.
      const a = oc(p(s.t, 0.15, 0.55));
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, 900, 158);
      ctx.clip();
      const z1 = fit(s, txt(s, 0), 120, 860, 800, 0.04);
      ctx.font = face(s, z1, 800);
      ctx.fillText(txt(s, 0), 450 - o * 120, 140 + (1 - a) * 140 + o * 140);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 172, 900, 170);
      ctx.clip();
      const z2 = fit(s, txt(s, 1), 120, 860, 800, 0.04);
      ctx.font = face(s, z2, 800);
      ctx.fillStyle = s.accent;
      ctx.fillText(txt(s, 1), 450 + o * 120, 280 - (1 - a) * 140 - o * 140);
      ctx.restore();
    },
  },
  {
    id: 'neon',
    name: 'Neon',
    category: 'Titles',
    tags: 'glow sign night flicker',
    w: 900,
    h: 280,
    fields: [{ label: 'Sign', text: 'OPEN LATE' }],
    accent: '#ff3fd2',
    font: 'Bebas Neue',
    color: '#ffe6fb',
    duration: 4,
    draw(s) {
      const { ctx } = s;
      const o = out(s, 0.35);
      // A frame drawn around, then the sign flickers on.
      const frame = oc(p(s.t, 0, 0.7));
      const per = 2 * (860 + 240);
      ctx.save();
      ctx.lineWidth = 7;
      ctx.strokeStyle = s.accent;
      ctx.shadowColor = s.accent;
      ctx.shadowBlur = 24;
      ctx.globalAlpha = 1 - o;
      ctx.setLineDash([per * frame, per]);
      rr(ctx, 20, 20, 860, 240, 46);
      ctx.stroke();
      ctx.restore();
      const t = s.t;
      const flick = t < 0.45 ? 0 : t < 0.55 ? 1 : t < 0.62 ? 0.15 : t < 0.7 ? 1 : t < 0.76 ? 0.3 : 1;
      const hum = 0.92 + 0.08 * Math.sin(t * 23) * Math.sin(t * 7.3);
      const z = fit(s, txt(s, 0), 170, 760, 400, 0.08);
      ctx.save();
      ctx.font = face(s, z, 400);
      spacing(ctx, 0.08 * z);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = flick * hum * (1 - o);
      ctx.shadowColor = s.accent;
      ctx.shadowBlur = 40;
      ctx.fillStyle = s.accent;
      ctx.fillText(txt(s, 0), 450 + 0.04 * z, 146);
      ctx.shadowBlur = 12;
      ctx.fillStyle = s.color;
      ctx.fillText(txt(s, 0), 450 + 0.04 * z, 146);
      ctx.restore();
    },
  },
  {
    id: 'typewriter',
    name: 'Typewriter',
    category: 'Titles',
    tags: 'typing cursor letters story',
    w: 1000,
    h: 220,
    fields: [{ label: 'Text', text: "Here's what happened next" }],
    accent: '#3ccf91',
    font: 'JetBrains Mono',
    color: '#ffffff',
    duration: 5,
    draw(s) {
      const { ctx } = s;
      const full = txt(s, 0);
      const z = 64;
      ctx.font = face(s, z, 500);
      spacing(ctx, 0);
      const lines = wrap(ctx, full, 940);
      // Types at 18 letters a second; the closing types it away again, faster.
      const typedIn = Math.floor(Math.max(0, s.t - 0.15) * 18);
      const back = Math.floor(out(s, 0.6) * full.length);
      let left = Math.max(0, Math.min(full.length, typedIn) - back);
      const lh = z * 1.25;
      const y0 = 110 - ((lines.length - 1) * lh) / 2;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      shadow(ctx, true, 10);
      ctx.fillStyle = s.color;
      let cx = 30, cy = y0;
      lines.forEach((line, i) => {
        const shown = line.slice(0, Math.max(0, left));
        left -= line.length + 1;
        const y = y0 + i * lh;
        ctx.fillText(shown, 30, y);
        if (shown.length || i === 0) {
          cx = 30 + ctx.measureText(shown).width;
          cy = y;
        }
      });
      // The cursor blinks while waiting, and stays on while typing.
      const typing = typedIn < full.length || back > 0;
      if (typing || Math.floor(s.t * 2.2) % 2 === 0) {
        shadow(ctx, false);
        ctx.fillStyle = s.accent;
        ctx.fillRect(cx + 6, cy - z * 0.45, z * 0.5, z * 0.9);
      }
    },
  },
  {
    id: 'stacked',
    name: 'Stacked',
    category: 'Titles',
    tags: 'boxes three lines steps list',
    w: 720,
    h: 420,
    fields: [
      { label: 'Line 1', text: 'THREE' },
      { label: 'Line 2', text: 'SIMPLE' },
      { label: 'Line 3', text: 'STEPS' },
    ],
    accent: '#3d8bff',
    font: 'Archivo Black',
    color: '#ffffff',
    duration: 4,
    draw(s) {
      const { ctx } = s;
      const o = out(s, 0.5);
      for (let i = 0; i < 3; i++) {
        const q = ob(p(s.t, i * 0.14, 0.45));
        const qo = ioc(p(o, (2 - i) * 0.15, 0.7));
        const sx = Math.max(0, q * (1 - qo));
        if (sx <= 0) continue;
        const bg = i === 1 ? s.color : s.accent;
        const z = fit(s, txt(s, i), 92, 620, 400, 0.02);
        const tw = s.ctx.measureText(txt(s, i)).width;
        const bw = tw + 60, bh = 118;
        const x = 360 - bw / 2 + (i - 1) * 22, y = 14 + i * 134;
        ctx.save();
        ctx.translate(x, y + bh / 2);
        ctx.scale(sx, 1);
        ctx.rotate(-0.035);
        shadow(ctx, true, 14, 0.35);
        ctx.fillStyle = bg;
        ctx.fillRect(0, -bh / 2, bw, bh);
        shadow(ctx, false);
        ctx.font = face(s, z, 400);
        spacing(ctx, 0.02 * z);
        ctx.fillStyle = inkOn(bg);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt(s, i), bw / 2, 6);
        ctx.restore();
      }
    },
  },
  {
    id: 'cinematic',
    name: 'Cinematic',
    category: 'Titles',
    tags: 'film movie trailer elegant',
    w: 1200,
    h: 280,
    fields: [
      { label: 'Title', text: 'THE JOURNEY' },
      { label: 'Credit', text: 'A film by you' },
    ],
    accent: '#d9b56b',
    font: 'Playfair Display',
    color: '#ffffff',
    duration: 5,
    draw(s) {
      const { ctx } = s;
      const o = out(s, 0.8);
      const a = 1 - ioc(o);
      // The letters draw together as the title fades in.
      const k = oc(p(s.t, 0, 1.6));
      const track = 0.5 - 0.32 * k;
      const z = fit(s, txt(s, 0), 110, 1120, 400, track);
      ctx.save();
      ctx.font = face(s, z, 400);
      spacing(ctx, track * z);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = k * a;
      ctx.fillStyle = s.color;
      shadow(ctx, true, 18, 0.5);
      ctx.fillText(txt(s, 0), 600 + (track * z) / 2, 128);
      ctx.restore();
      // Thin lines reach out from the middle.
      const l = 520 * ioc(p(s.t, 0.3, 1.0));
      ctx.globalAlpha = a;
      ctx.fillStyle = s.accent;
      ctx.fillRect(600 - l, 40, l * 2, 2);
      ctx.fillRect(600 - l, 216, l * 2, 2);
      ctx.globalAlpha = oc(p(s.t, 1.0, 0.8)) * a;
      fit(s, txt(s, 1).toUpperCase(), 30, 900, 400, 0.35);
      ctx.textAlign = 'center';
      ctx.fillStyle = s.accent;
      ctx.fillText(txt(s, 1).toUpperCase(), 600, 258);
      ctx.globalAlpha = 1;
    },
  },
  {
    id: 'chapter',
    name: 'Chapter',
    category: 'Titles',
    tags: 'number part section episode',
    w: 820,
    h: 230,
    fields: [
      { label: 'Number', text: '01' },
      { label: 'Title', text: 'Getting started' },
    ],
    accent: '#ff7a59',
    font: 'Poppins',
    color: '#ffffff',
    duration: 4,
    draw(s) {
      const { ctx } = s;
      const o = ioc(out(s));
      const nz = fit(s, txt(s, 0), 180, 300, 700, 0);
      const nw = ctx.measureText(txt(s, 0)).width;
      // The number draws its outline, then fills.
      ctx.save();
      ctx.font = face(s, nz, 700);
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1 - o;
      ctx.lineWidth = 4;
      ctx.strokeStyle = s.accent;
      const draw = oc(p(s.t, 0, 0.6));
      ctx.setLineDash([1400 * draw, 1400]);
      ctx.strokeText(txt(s, 0), 20, 120);
      ctx.globalAlpha = oc(p(s.t, 0.45, 0.4)) * (1 - o);
      ctx.fillStyle = s.accent;
      ctx.fillText(txt(s, 0), 20, 120);
      ctx.restore();
      // A divider, then the title slides out from behind it.
      const x = 20 + nw + 34;
      const dh = 150 * oc(p(s.t, 0.3, 0.4)) * (1 - o);
      ctx.fillStyle = s.color;
      ctx.fillRect(x, 120 - dh / 2, 5, dh);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x + 8, 0, 820, 230);
      ctx.clip();
      const q = oc(p(s.t, 0.5, 0.55));
      const tz = fit(s, txt(s, 1), 72, 800 - x - 40, 600, 0);
      ctx.font = face(s, tz, 600);
      ctx.textBaseline = 'middle';
      ctx.fillStyle = s.color;
      shadow(ctx, true, 10);
      ctx.fillText(txt(s, 1), x + 32 - (1 - q) * 300 - o * 300, 122);
      ctx.restore();
    },
  },
  {
    id: 'nametag',
    place: { x: -0.2, y: 0.3 },
    name: 'Name tag',
    category: 'Lower thirds',
    tags: 'name role interview speaker',
    w: 780,
    h: 200,
    fields: [
      { label: 'Name', text: 'Alex Rivera' },
      { label: 'Role', text: 'Creative director' },
    ],
    accent: '#ff4f73',
    font: 'Montserrat',
    color: '#ffffff',
    duration: 5,
    draw(s) {
      const { ctx } = s;
      const o = out(s, 0.5);
      const bar = oc(p(s.t, 0, 0.35)) * (1 - ioc(p(o, 0.5, 0.5)));
      ctx.fillStyle = s.accent;
      ctx.fillRect(0, 100 - 80 * bar, 18, 160 * bar);
      // The name box opens to the right, then the role box under it.
      const nz = fit(s, txt(s, 0), 64, 640, 700, 0);
      const nw = ctx.measureText(txt(s, 0)).width + 56;
      const w1 = nw * ioc(p(s.t, 0.2, 0.45)) * (1 - ioc(p(o, 0.2, 0.5)));
      ctx.save();
      shadow(ctx, true, 16, 0.3);
      ctx.fillStyle = s.color;
      ctx.fillRect(26, 20, w1, 96);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(26, 20, w1, 96);
      ctx.clip();
      ctx.font = face(s, nz, 700);
      ctx.fillStyle = inkOn(s.color);
      ctx.textBaseline = 'middle';
      ctx.fillText(txt(s, 0), 54, 70);
      ctx.restore();
      const rz = fit(s, txt(s, 1).toUpperCase(), 30, 620, 600, 0.12);
      const rw = ctx.measureText(txt(s, 1).toUpperCase()).width + 44;
      const w2 = rw * ioc(p(s.t, 0.45, 0.4)) * (1 - ioc(p(o, 0, 0.45)));
      ctx.fillStyle = s.accent;
      ctx.fillRect(26, 124, w2, 54);
      ctx.save();
      ctx.beginPath();
      ctx.rect(26, 124, w2, 54);
      ctx.clip();
      ctx.font = face(s, rz, 600);
      spacing(ctx, 0.12 * rz);
      ctx.fillStyle = inkOn(s.accent);
      ctx.textBaseline = 'middle';
      ctx.fillText(txt(s, 1).toUpperCase(), 48, 152);
      ctx.restore();
    },
  },
  {
    id: 'underline',
    place: { x: -0.2, y: 0.3 },
    name: 'Underline',
    category: 'Lower thirds',
    tags: 'name simple clean line',
    w: 720,
    h: 180,
    fields: [
      { label: 'Name', text: 'Sam Morgan' },
      { label: 'Role', text: 'Host' },
    ],
    accent: '#ffcc33',
    font: 'Poppins',
    color: '#ffffff',
    duration: 5,
    draw(s) {
      const { ctx } = s;
      const o = out(s, 0.5);
      const a = 1 - ioc(o);
      const q = oc(p(s.t, 0, 0.5));
      ctx.save();
      ctx.globalAlpha = q * a;
      fit(s, txt(s, 0), 72, 680, 700, 0);
      ctx.fillStyle = s.color;
      ctx.textBaseline = 'alphabetic';
      shadow(ctx, true, 12);
      ctx.fillText(txt(s, 0), 10 - (1 - q) * 40, 84);
      ctx.restore();
      const l = 300 * ioc(p(s.t, 0.25, 0.5)) * a;
      ctx.fillStyle = s.accent;
      ctx.fillRect(10, 104, l, 8);
      ctx.save();
      ctx.globalAlpha = oc(p(s.t, 0.5, 0.5)) * a;
      fit(s, txt(s, 1), 40, 680, 400, 0.02);
      ctx.fillStyle = s.color;
      shadow(ctx, true, 8);
      ctx.fillText(txt(s, 1), 10, 160);
      ctx.restore();
    },
  },
  {
    id: 'pill',
    place: { x: -0.2, y: 0.3 },
    name: 'Pill',
    category: 'Lower thirds',
    tags: 'round handle profile badge',
    w: 680,
    h: 140,
    fields: [
      { label: 'Name', text: 'Jamie Lee' },
      { label: 'Handle', text: '@jamielee' },
    ],
    accent: '#8b5cf6',
    font: 'Inter',
    color: '#ffffff',
    duration: 5,
    draw(s) {
      const { ctx } = s;
      const o = ioc(out(s, 0.5));
      const dot = ob(p(s.t, 0, 0.4)) * (1 - p(o, 0.6, 0.4));
      const nz = fit(s, txt(s, 0), 46, 460, 700, 0);
      const nw = ctx.measureText(txt(s, 0)).width;
      fit(s, txt(s, 1), 30, 460, 500, 0);
      const hw = ctx.measureText(txt(s, 1)).width;
      const full = 140 + Math.max(nw, hw) + 44;
      const w = 120 + (full - 120) * ioc(p(s.t, 0.25, 0.5)) * (1 - p(o, 0, 0.6));
      ctx.save();
      shadow(ctx, true, 16, 0.3);
      ctx.fillStyle = s.color;
      rr(ctx, 10, 10, w, 120, 60);
      ctx.fill();
      ctx.restore();
      // A round badge with the first letter.
      ctx.save();
      ctx.translate(70, 70);
      ctx.scale(dot, dot);
      ctx.fillStyle = s.accent;
      ctx.beginPath();
      ctx.arc(0, 0, 46, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = inkOn(s.accent);
      ctx.font = face(s, 44, 800);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((txt(s, 0).trim()[0] ?? '').toUpperCase(), 0, 3);
      ctx.restore();
      ctx.save();
      rr(ctx, 10, 10, w, 120, 60);
      ctx.clip();
      const q = oc(p(s.t, 0.45, 0.4));
      ctx.globalAlpha = q;
      ctx.fillStyle = inkOn(s.color);
      ctx.textBaseline = 'alphabetic';
      ctx.font = face(s, nz, 700);
      ctx.fillText(txt(s, 0), 140, 70);
      ctx.font = face(s, Math.min(30, nz * 0.66), 500);
      ctx.fillStyle = s.accent;
      ctx.fillText(txt(s, 1), 140, 108);
      ctx.restore();
    },
  },
  {
    id: 'follow',
    place: { x: 0, y: 0.28 },
    name: 'Follow button',
    category: 'Social',
    tags: 'subscribe click cursor channel',
    w: 640,
    h: 240,
    fields: [
      { label: 'Button', text: 'Follow' },
      { label: 'After the click', text: 'Following' },
    ],
    accent: '#ff3b5c',
    font: 'Poppins',
    color: '#ffffff',
    duration: 4,
    draw(s) {
      const { ctx } = s;
      const o = ioc(out(s, 0.4));
      const pop = ob(p(s.t, 0, 0.45)) * (1 - o);
      const click = 1.15;
      const done = s.t >= click + 0.08;
      const press = s.t > click - 0.06 && s.t < click + 0.12 ? 0.92 : 1;
      const label = done ? txt(s, 1) : txt(s, 0);
      const bg = done ? '#3a3b42' : s.accent;
      const z = fit(s, label, 64, 420, 700, 0);
      const bw = ctx.measureText(label).width + 150, bh = 116;
      ctx.save();
      ctx.translate(320, 110);
      ctx.scale(pop * press, pop * press);
      shadow(ctx, true, 20, 0.35);
      ctx.fillStyle = bg;
      rr(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2);
      ctx.fill();
      shadow(ctx, false);
      ctx.fillStyle = done ? '#ffffff' : inkOn(s.accent);
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const ix = -bw / 2 + 62;
      ctx.beginPath();
      if (done) {
        ctx.moveTo(ix - 18, 2);
        ctx.lineTo(ix - 4, 16);
        ctx.lineTo(ix + 20, -14);
      } else {
        ctx.moveTo(ix - 18, 0);
        ctx.lineTo(ix + 18, 0);
        ctx.moveTo(ix, -18);
        ctx.lineTo(ix, 18);
      }
      ctx.stroke();
      ctx.font = face(s, z, 700);
      ctx.textBaseline = 'middle';
      ctx.fillText(label, ix + 40, 4);
      ctx.restore();
      // A pointer comes in, clicks and leaves.
      const inP = oc(p(s.t, 0.45, 0.6));
      const leave = ioc(p(s.t, click + 0.35, 0.5));
      const px = 320 + bw / 2 - 40 + (1 - inP) * 260 + leave * 260;
      const py = 130 + (1 - inP) * 120 + leave * 120;
      if (inP > 0 && leave < 1) {
        ctx.save();
        ctx.translate(px, py);
        ctx.scale(press === 1 ? 1 : 0.9, press === 1 ? 1 : 0.9);
        shadow(ctx, true, 8, 0.4);
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, 64);
        ctx.lineTo(16, 50);
        ctx.lineTo(28, 76);
        ctx.lineTo(40, 70);
        ctx.lineTo(28, 46);
        ctx.lineTo(48, 44);
        ctx.closePath();
        ctx.fill();
        shadow(ctx, false);
        ctx.stroke();
        ctx.restore();
      }
      // A ring at the moment of the click.
      const ring = p(s.t, click, 0.45);
      if (ring > 0 && ring < 1) {
        ctx.strokeStyle = s.accent;
        ctx.globalAlpha = 1 - ring;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(px, py, 20 + 50 * oc(ring), 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    },
  },
  {
    id: 'like',
    place: { x: 0, y: 0.28 },
    name: 'Like & share',
    category: 'Social',
    tags: 'heart love comment call to action',
    w: 760,
    h: 220,
    fields: [{ label: 'Text', text: 'Like & share' }],
    accent: '#ff4d5e',
    font: 'Montserrat',
    color: '#ffffff',
    duration: 4,
    draw(s) {
      const { ctx } = s;
      const o = ioc(out(s, 0.4));
      const pop = ob(p(s.t, 0, 0.5)) * (1 - o);
      const beat = 1 + 0.1 * Math.max(0, Math.sin(Math.max(0, s.t - 0.9) * Math.PI * 2.4)) * (s.t > 0.9 ? 1 : 0);
      ctx.save();
      ctx.translate(110, 110);
      ctx.scale(pop * beat, pop * beat);
      shadow(ctx, true, 16, 0.35);
      ctx.fillStyle = s.accent;
      ctx.beginPath();
      ctx.moveTo(0, 70);
      ctx.bezierCurveTo(-100, 10, -70, -80, 0, -38);
      ctx.bezierCurveTo(70, -80, 100, 10, 0, 70);
      ctx.fill();
      ctx.restore();
      // Little sparks as the heart lands.
      const sp = p(s.t, 0.3, 0.6);
      if (sp > 0 && sp < 1) {
        ctx.fillStyle = s.accent;
        ctx.globalAlpha = 1 - sp;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const r = 90 + 50 * oc(sp);
          ctx.beginPath();
          ctx.arc(110 + Math.cos(a) * r, 110 + Math.sin(a) * r, 8 * (1 - sp), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(220, 0, 560, 220);
      ctx.clip();
      const q = oc(p(s.t, 0.35, 0.5));
      const z = fit(s, txt(s, 0), 80, 520, 800, 0);
      ctx.font = face(s, z, 800);
      ctx.textBaseline = 'middle';
      ctx.fillStyle = s.color;
      shadow(ctx, true, 12);
      ctx.fillText(txt(s, 0), 236 - (1 - q) * 380 - o * 380, 116);
      ctx.restore();
    },
  },
  {
    id: 'handle',
    place: { x: 0, y: 0.28 },
    name: 'Handle',
    category: 'Social',
    tags: 'username at bubble profile',
    w: 680,
    h: 160,
    fields: [{ label: 'Handle', text: '@yourname' }],
    accent: '#22c3b5',
    font: 'Inter',
    color: '#ffffff',
    duration: 4,
    draw(s) {
      const { ctx } = s;
      const o = ioc(out(s, 0.4));
      const pop = ob(p(s.t, 0, 0.45)) * (1 - o);
      ctx.save();
      ctx.translate(80, 80);
      ctx.scale(pop, pop);
      shadow(ctx, true, 12, 0.35);
      ctx.fillStyle = s.accent;
      rr(ctx, -60, -52, 120, 92, 30);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-30, 30);
      ctx.lineTo(-44, 62);
      ctx.lineTo(0, 36);
      ctx.fill();
      shadow(ctx, false);
      ctx.fillStyle = inkOn(s.accent);
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.arc(i * 28, -6, 9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      const full = txt(s, 0);
      const n = Math.min(full.length, Math.floor(Math.max(0, s.t - 0.35) * 22));
      const z = fit(s, full, 70, 500, 700, 0);
      ctx.font = face(s, z, 700);
      ctx.textBaseline = 'middle';
      ctx.fillStyle = s.color;
      ctx.globalAlpha = 1 - o;
      shadow(ctx, true, 10);
      ctx.fillText(full.slice(0, n), 168, 82);
      ctx.globalAlpha = 1;
    },
  },
  {
    id: 'breaking',
    place: { x: 0, y: 0.32 },
    name: 'Breaking',
    category: 'Labels',
    tags: 'news headline banner bar',
    w: 1160,
    h: 200,
    fields: [
      { label: 'Label', text: 'BREAKING' },
      { label: 'Headline', text: 'Big news from the studio today' },
    ],
    accent: '#e8233a',
    font: 'Oswald',
    color: '#ffffff',
    duration: 5,
    draw(s) {
      const { ctx } = s;
      const o = ioc(out(s, 0.5));
      // The headline bar wipes in first, then the slanted label slides over it.
      const bw = 1100 * ioc(p(s.t, 0.1, 0.5)) * (1 - o);
      ctx.save();
      shadow(ctx, true, 14, 0.35);
      ctx.fillStyle = s.color;
      ctx.fillRect(40, 70, bw, 110);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(40, 70, bw, 110);
      ctx.clip();
      const hz = fit(s, txt(s, 1), 58, 780, 500, 0);
      ctx.font = face(s, hz, 500);
      ctx.fillStyle = inkOn(s.color);
      ctx.textBaseline = 'middle';
      const q = oc(p(s.t, 0.5, 0.4));
      ctx.fillText(txt(s, 1), 340, 128 + (1 - q) * 70);
      ctx.restore();
      const lz = fit(s, txt(s, 0), 64, 250, 700, 0.06);
      const lw = ctx.measureText(txt(s, 0)).width + 70;
      const lx = 20 - (1 - oc(p(s.t, 0, 0.45))) * (lw + 60) - o * (lw + 60);
      ctx.save();
      ctx.translate(lx, 20);
      shadow(ctx, true, 14, 0.4);
      ctx.fillStyle = s.accent;
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(lw + 18, 0);
      ctx.lineTo(lw, 120);
      ctx.lineTo(0, 120);
      ctx.closePath();
      ctx.fill();
      shadow(ctx, false);
      ctx.font = face(s, lz, 700);
      spacing(ctx, 0.06 * lz);
      ctx.fillStyle = inkOn(s.accent);
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      // A blink on the label so it reads as live.
      ctx.globalAlpha = s.t > 1 && Math.floor(s.t * 1.6) % 2 === 1 ? 0.75 : 1;
      ctx.fillText(txt(s, 0), lw / 2 + 9, 62);
      ctx.restore();
    },
  },
  {
    id: 'sale',
    name: 'Sale burst',
    category: 'Labels',
    tags: 'discount offer shop price star',
    w: 440,
    h: 440,
    fields: [
      { label: 'Top', text: 'SALE' },
      { label: 'Bottom', text: '50% OFF' },
    ],
    accent: '#ffcc33',
    font: 'Anton',
    color: '#1c1b29',
    duration: 4,
    draw(s) {
      const { ctx } = s;
      const o = ioc(out(s, 0.35));
      const pop = ob(p(s.t, 0, 0.5)) * (1 - o);
      ctx.save();
      ctx.translate(220, 220);
      ctx.scale(pop, pop);
      ctx.rotate(s.t * 0.25);
      shadow(ctx, true, 20, 0.35);
      ctx.fillStyle = s.accent;
      ctx.beginPath();
      const n = 18;
      for (let i = 0; i < n * 2; i++) {
        const r = i % 2 ? 172 : 205;
        const a = (i / (n * 2)) * Math.PI * 2;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.translate(220, 220);
      const wob = 1 + 0.04 * Math.sin(s.t * 6);
      ctx.scale(pop * wob, pop * wob);
      ctx.rotate(-0.12);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = s.color;
      const z1 = fit(s, txt(s, 0), 130, 280, 400, 0.02);
      ctx.font = face(s, z1, 400);
      ctx.fillText(txt(s, 0), 0, -38);
      const z2 = fit(s, txt(s, 1), 70, 280, 400, 0.02);
      ctx.font = face(s, z2, 400);
      ctx.fillText(txt(s, 1), 0, 68);
      ctx.restore();
    },
  },
  {
    id: 'quote',
    name: 'Quote',
    category: 'Quotes',
    tags: 'saying words author testimonial',
    w: 920,
    h: 380,
    fields: [
      { label: 'Quote', text: 'Keep going. Small steps add up to big things.' },
      { label: 'Author', text: 'Clipora' },
    ],
    accent: '#ffcc33',
    font: 'Playfair Display',
    color: '#ffffff',
    duration: 6,
    draw(s) {
      const { ctx } = s;
      const o = out(s, 0.6);
      const a = 1 - ioc(o);
      // A big quote mark drops in.
      const m = ob(p(s.t, 0, 0.5));
      ctx.save();
      ctx.translate(70, 90);
      ctx.scale(m, m);
      ctx.globalAlpha = a;
      ctx.fillStyle = s.accent;
      ctx.font = face(s, 240, 700);
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText('“', 0, 60);
      ctx.restore();
      // The words come in one at a time.
      ctx.font = face(s, 58, 400, true);
      spacing(ctx, 0);
      let z = 58;
      let lines = wrap(ctx, txt(s, 0), 760);
      while (lines.length > 3 && z > 30) {
        z *= 0.9;
        ctx.font = face(s, z, 400, true);
        lines = wrap(ctx, txt(s, 0), 760);
      }
      const lh = z * 1.3;
      let k = 0;
      ctx.textBaseline = 'alphabetic';
      shadow(ctx, true, 10);
      lines.forEach((line, i) => {
        let x = 140;
        const y = 120 + i * lh;
        for (const word of line.split(' ')) {
          const q = oc(p(s.t, 0.3 + k * 0.09, 0.4));
          k++;
          ctx.globalAlpha = q * a;
          ctx.fillStyle = s.color;
          ctx.fillText(word, x, y + (1 - q) * 18);
          x += ctx.measureText(word + ' ').width;
        }
      });
      const q = oc(p(s.t, 0.4 + k * 0.09, 0.5));
      ctx.globalAlpha = q * a;
      ctx.fillStyle = s.accent;
      ctx.fillRect(140, 120 + lines.length * lh - 8, 50 * q, 4);
      fit(s, txt(s, 1).toUpperCase(), 30, 600, 400, 0.2);
      ctx.fillText(txt(s, 1).toUpperCase(), 206, 120 + lines.length * lh + 4);
      ctx.globalAlpha = 1;
    },
  },
  {
    id: 'thanks',
    name: 'Thanks for watching',
    category: 'Endings',
    tags: 'end outro goodbye see you',
    w: 860,
    h: 340,
    fields: [
      { label: 'Title', text: 'Thanks for watching' },
      { label: 'Line', text: 'See you next time' },
    ],
    accent: '#7cc6ff',
    font: 'Pacifico',
    color: '#ffffff',
    duration: 5,
    draw(s) {
      const { ctx } = s;
      const o = ioc(out(s, 0.6));
      // Rings ripple out from the middle.
      for (let i = 0; i < 3; i++) {
        const r = ((s.t * 0.55 + i / 3) % 1 + 1) % 1;
        ctx.strokeStyle = s.accent;
        ctx.globalAlpha = (1 - r) * 0.55 * oc(p(s.t, 0, 0.5)) * (1 - o);
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(430, 150, 120 + r * 330, 60 + r * 120, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      const pop = ob(p(s.t, 0.1, 0.55)) * (1 - o);
      ctx.save();
      ctx.translate(430, 150);
      ctx.scale(pop, pop);
      ctx.rotate(-0.04);
      const z = fit(s, txt(s, 0), 96, 800, 400, 0);
      ctx.font = face(s, z, 400);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = s.color;
      shadow(ctx, true, 16, 0.5);
      ctx.fillText(txt(s, 0), 0, 0);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = oc(p(s.t, 0.6, 0.5)) * (1 - o);
      ctx.font = face(s, 32, 600, false, 'Montserrat');
      spacing(ctx, 8);
      ctx.textAlign = 'center';
      ctx.fillStyle = s.accent;
      shadow(ctx, true, 8);
      ctx.fillText(txt(s, 1).toUpperCase(), 430, 296);
      ctx.restore();
    },
  },
];

export function templateById(id: string | undefined): TemplateDef | undefined {
  return TEMPLATES.find((t) => t.id === id);
}

/** Draws a template at local time t into a box of w × h on the context's current origin (the box's centre). */
export function drawTemplate(ctx: Ctx2D, def: TemplateDef, st: Omit<TplState, 'ctx'>, w: number, h: number): void {
  ctx.save();
  ctx.translate(-w / 2, -h / 2);
  ctx.scale(w / def.w, h / def.h);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  spacing(ctx, 0);
  try {
    def.draw({ ctx, ...st, dur: Math.max(0.5, st.dur) });
  } finally {
    ctx.restore();
  }
}
