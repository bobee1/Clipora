/**
 * Clipora's drawn canvas backgrounds. Each draws itself at any size from a few colours, so no image files ship
 * with the app and the picture stays sharp in exports of any size.
 */
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface BackgroundPattern {
  id: string;
  name: string;
  draw(ctx: Ctx2D, W: number, H: number): void;
}

function linear(ctx: Ctx2D, W: number, H: number, angle: number, stops: string[]): void {
  const a = (angle * Math.PI) / 180;
  const r = (Math.abs(W * Math.cos(a)) + Math.abs(H * Math.sin(a))) / 2;
  const g = ctx.createLinearGradient(W / 2 - Math.cos(a) * r, H / 2 - Math.sin(a) * r, W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r);
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function radial(ctx: Ctx2D, W: number, H: number, fx: number, fy: number, stops: string[]): void {
  const g = ctx.createRadialGradient(W * fx, H * fy, 0, W * fx, H * fy, Math.hypot(W, H) * 0.75);
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/** A small step that scales with the frame, so patterns look the same in the preview and the export. */
const unit = (W: number, H: number) => Math.min(W, H) / 18;

function dots(ctx: Ctx2D, W: number, H: number, bg: string, fg: string, size = 0.16): void {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const u = unit(W, H);
  ctx.fillStyle = fg;
  for (let y = 0, row = 0; y < H + u; y += u, row++) {
    for (let x = row % 2 ? u / 2 : 0; x < W + u; x += u) {
      ctx.beginPath();
      ctx.arc(x, y, u * size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function stripes(ctx: Ctx2D, W: number, H: number, a: string, b: string): void {
  ctx.fillStyle = a;
  ctx.fillRect(0, 0, W, H);
  const u = unit(W, H) * 1.2;
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-Math.PI / 4);
  ctx.fillStyle = b;
  const R = Math.hypot(W, H);
  for (let x = -R; x < R; x += u * 2) ctx.fillRect(x, -R, u, R * 2);
  ctx.restore();
}

function grid(ctx: Ctx2D, W: number, H: number, bg: string, line: string): void {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const u = unit(W, H) * 1.4;
  ctx.strokeStyle = line;
  ctx.lineWidth = Math.max(1, u / 22);
  ctx.beginPath();
  for (let x = (W / 2) % u; x < W; x += u) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (let y = (H / 2) % u; y < H; y += u) {
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();
}

function checker(ctx: Ctx2D, W: number, H: number, a: string, b: string): void {
  ctx.fillStyle = a;
  ctx.fillRect(0, 0, W, H);
  const u = unit(W, H) * 1.5;
  ctx.fillStyle = b;
  for (let y = 0, r = 0; y < H; y += u, r++) for (let x = r % 2 ? u : 0; x < W; x += u * 2) ctx.fillRect(x, y, u, u);
}

function waves(ctx: Ctx2D, W: number, H: number, colors: string[]): void {
  ctx.fillStyle = colors[0]!;
  ctx.fillRect(0, 0, W, H);
  const n = colors.length - 1;
  for (let i = 1; i <= n; i++) {
    const base = H * (0.25 + (0.7 * i) / n);
    const amp = H * 0.05;
    ctx.fillStyle = colors[i]!;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += W / 60) ctx.lineTo(x, base - amp * Math.sin((x / W) * Math.PI * 3 + i * 1.3));
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
  }
}

function blobs(ctx: Ctx2D, W: number, H: number, bg: string, colors: string[]): void {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const spots = [
    [0.15, 0.2, 0.45],
    [0.85, 0.25, 0.4],
    [0.3, 0.85, 0.42],
    [0.8, 0.85, 0.38],
  ] as const;
  spots.forEach(([x, y, r], i) => {
    const R = Math.max(W, H) * r;
    const g = ctx.createRadialGradient(W * x, H * y, 0, W * x, H * y, R);
    g.addColorStop(0, colors[i % colors.length]!);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  });
}

function confetti(ctx: Ctx2D, W: number, H: number, bg: string, colors: string[]): void {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const u = unit(W, H);
  // A fixed sequence so every frame and every export draws the same pieces.
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const count = Math.round((W * H) / (u * u * 2.2));
  for (let i = 0; i < count; i++) {
    ctx.save();
    ctx.translate(rnd() * W, rnd() * H);
    ctx.rotate(rnd() * Math.PI);
    ctx.fillStyle = colors[i % colors.length]!;
    if (i % 3 === 0) {
      ctx.beginPath();
      ctx.arc(0, 0, u * 0.14, 0, Math.PI * 2);
      ctx.fill();
    } else ctx.fillRect(-u * 0.22, -u * 0.07, u * 0.44, u * 0.14);
    ctx.restore();
  }
}

export const PATTERNS: BackgroundPattern[] = [
  { id: 'sunrise', name: 'Sunrise', draw: (c, W, H) => linear(c, W, H, 90, ['#ff8a5c', '#ff5c7a', '#7a3cff']) },
  { id: 'lagoon', name: 'Lagoon', draw: (c, W, H) => linear(c, W, H, 120, ['#3dd6c4', '#2a7fd4', '#1b2a6b']) },
  { id: 'mint', name: 'Mint', draw: (c, W, H) => linear(c, W, H, 45, ['#d9fbe8', '#7ed9b5']) },
  { id: 'peach', name: 'Peach', draw: (c, W, H) => linear(c, W, H, 60, ['#ffe3c7', '#ffb3b3']) },
  { id: 'dusk', name: 'Dusk', draw: (c, W, H) => radial(c, W, H, 0.5, 0.35, ['#5a3e9e', '#211845', '#0c0a1c']) },
  { id: 'spotlight', name: 'Spotlight', draw: (c, W, H) => radial(c, W, H, 0.5, 0.5, ['#4a4a55', '#16161b']) },
  { id: 'glow', name: 'Glow', draw: (c, W, H) => blobs(c, W, H, '#14121f', ['#ff5c7a', '#8f7bff', '#3dd6c4', '#ffb547']) },
  { id: 'pastel', name: 'Pastel', draw: (c, W, H) => blobs(c, W, H, '#fff7f0', ['#ffc8dd', '#bde0fe', '#cdeac0', '#ffe5a5']) },
  { id: 'dots', name: 'Dots', draw: (c, W, H) => dots(c, W, H, '#fff1e6', '#ff8fab') },
  { id: 'night-dots', name: 'Night dots', draw: (c, W, H) => dots(c, W, H, '#1a1830', '#5b55a8', 0.12) },
  { id: 'candy', name: 'Candy', draw: (c, W, H) => stripes(c, W, H, '#ffd6e0', '#ffb3c6') },
  { id: 'lines', name: 'Lines', draw: (c, W, H) => stripes(c, W, H, '#1f2433', '#262c3d') },
  { id: 'grid', name: 'Grid', draw: (c, W, H) => grid(c, W, H, '#f4f2ec', 'rgba(60,60,80,0.18)') },
  { id: 'blueprint', name: 'Blueprint', draw: (c, W, H) => grid(c, W, H, '#1c4a8c', 'rgba(255,255,255,0.22)') },
  { id: 'checks', name: 'Checks', draw: (c, W, H) => checker(c, W, H, '#fdf6e3', '#f2e2b8') },
  { id: 'hills', name: 'Hills', draw: (c, W, H) => waves(c, W, H, ['#bfe8ff', '#8fd3a8', '#5fb57f', '#3d8f63']) },
  { id: 'sea', name: 'Sea', draw: (c, W, H) => waves(c, W, H, ['#ffe8c2', '#6fd0e6', '#3a9fd6', '#24609e']) },
  { id: 'confetti', name: 'Confetti', draw: (c, W, H) => confetti(c, W, H, '#fffaf2', ['#ff5c7a', '#ffb547', '#3dd6c4', '#8f7bff', '#5ab0ff']) },
];

export function patternById(id: string | undefined): BackgroundPattern | undefined {
  return PATTERNS.find((p) => p.id === id);
}
