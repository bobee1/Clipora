/** Draws one frame of a transition: picture `a` leaving, picture `b` arriving, at progress p (0 to 1). */
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Src = CanvasImageSource;
type Draw = (ctx: Ctx2D, a: Src, b: Src, p: number, W: number, H: number) => void;

const ease = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function full(ctx: Ctx2D, img: Src, W: number, H: number, x = 0, y = 0) {
  ctx.drawImage(img, x, y, W, H);
}

/** Draws a picture scaled and turned about the frame's centre. */
function around(ctx: Ctx2D, img: Src, W: number, H: number, scale: number, deg = 0) {
  ctx.save();
  ctx.translate(W / 2, H / 2);
  if (deg) ctx.rotate((deg * Math.PI) / 180);
  ctx.scale(scale, scale);
  ctx.drawImage(img, -W / 2, -H / 2, W, H);
  ctx.restore();
}

function clipped(ctx: Ctx2D, img: Src, W: number, H: number, path: (c: Ctx2D) => void) {
  ctx.save();
  ctx.beginPath();
  path(ctx);
  ctx.clip();
  full(ctx, img, W, H);
  ctx.restore();
}

function through(color: string): Draw {
  return (ctx, a, b, p, W, H) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    if (p < 0.5) {
      ctx.globalAlpha *= 1 - p * 2;
      full(ctx, a, W, H);
    } else {
      ctx.globalAlpha *= p * 2 - 1;
      full(ctx, b, W, H);
    }
    ctx.restore();
  };
}

let pixCanvas: OffscreenCanvas | HTMLCanvasElement | null = null;
function smallCanvas(w: number, h: number) {
  if (!pixCanvas) pixCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
  if (pixCanvas.width !== w) pixCanvas.width = w;
  if (pixCanvas.height !== h) pixCanvas.height = h;
  return pixCanvas;
}

const DRAW: Record<string, Draw> = {
  mix: (ctx, a, b, p, W, H) => {
    full(ctx, a, W, H);
    ctx.save();
    ctx.globalAlpha *= clamp01(p);
    full(ctx, b, W, H);
    ctx.restore();
  },
  black: through('#000'),
  white: through('#fff'),
  flash: (ctx, a, b, p, W, H) => {
    full(ctx, p < 0.5 ? a : b, W, H);
    ctx.save();
    ctx.globalAlpha *= 0.95 * (1 - Math.abs(2 * p - 1)) ** 0.7;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  },
  'wipe-left': (ctx, a, b, p, W, H) => {
    const e = ease(p);
    full(ctx, a, W, H);
    clipped(ctx, b, W, H, (c) => c.rect(W * (1 - e), 0, W * e, H));
  },
  'wipe-right': (ctx, a, b, p, W, H) => {
    const e = ease(p);
    full(ctx, a, W, H);
    clipped(ctx, b, W, H, (c) => c.rect(0, 0, W * e, H));
  },
  'wipe-up': (ctx, a, b, p, W, H) => {
    const e = ease(p);
    full(ctx, a, W, H);
    clipped(ctx, b, W, H, (c) => c.rect(0, H * (1 - e), W, H * e));
  },
  'wipe-down': (ctx, a, b, p, W, H) => {
    const e = ease(p);
    full(ctx, a, W, H);
    clipped(ctx, b, W, H, (c) => c.rect(0, 0, W, H * e));
  },
  'push-left': (ctx, a, b, p, W, H) => {
    const e = ease(p);
    full(ctx, a, W, H, -e * W);
    full(ctx, b, W, H, (1 - e) * W);
  },
  'push-right': (ctx, a, b, p, W, H) => {
    const e = ease(p);
    full(ctx, a, W, H, e * W);
    full(ctx, b, W, H, -(1 - e) * W);
  },
  'push-up': (ctx, a, b, p, W, H) => {
    const e = ease(p);
    full(ctx, a, W, H, 0, -e * H);
    full(ctx, b, W, H, 0, (1 - e) * H);
  },
  'push-down': (ctx, a, b, p, W, H) => {
    const e = ease(p);
    full(ctx, a, W, H, 0, e * H);
    full(ctx, b, W, H, 0, -(1 - e) * H);
  },
  'slide-over': (ctx, a, b, p, W, H) => {
    const e = ease(p);
    full(ctx, a, W, H);
    ctx.save();
    ctx.globalAlpha *= 0.5 * e;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    full(ctx, b, W, H, (1 - e) * W);
  },
  'zoom-in': (ctx, a, b, p, W, H) => {
    const e = ease(p);
    around(ctx, a, W, H, 1 + 0.6 * e);
    ctx.save();
    ctx.globalAlpha *= e;
    around(ctx, b, W, H, 0.85 + 0.15 * e);
    ctx.restore();
  },
  'zoom-out': (ctx, a, b, p, W, H) => {
    const e = ease(p);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    around(ctx, a, W, H, 1 - 0.35 * e);
    ctx.save();
    ctx.globalAlpha *= e;
    around(ctx, b, W, H, 1.4 - 0.4 * e);
    ctx.restore();
  },
  circle: (ctx, a, b, p, W, H) => {
    const e = ease(p);
    full(ctx, a, W, H);
    clipped(ctx, b, W, H, (c) => c.arc(W / 2, H / 2, (e * Math.hypot(W, H)) / 2, 0, Math.PI * 2));
  },
  doors: (ctx, a, b, p, W, H) => {
    const e = ease(p);
    full(ctx, a, W, H);
    clipped(ctx, b, W, H, (c) => c.rect((W * (1 - e)) / 2, 0, W * e, H));
  },
  diagonal: (ctx, a, b, p, W, H) => {
    const e = ease(p);
    full(ctx, a, W, H);
    // Everything on the top-left side of a line x/W + y/H = 2e, which sweeps to the bottom-right corner.
    clipped(ctx, b, W, H, (c) => {
      c.moveTo(2 * e * W + 2 * W, -2 * H);
      c.lineTo(2 * e * W - 3 * W, 3 * H);
      c.lineTo(-20 * W, 3 * H);
      c.lineTo(-20 * W, -2 * H);
      c.closePath();
    });
  },
  blur: (ctx, a, b, p, W, H) => {
    const amt = Math.sin(Math.PI * clamp01(p)) * 28 * (W / 1920);
    ctx.save();
    if (amt > 0.1) ctx.filter = `blur(${amt.toFixed(2)}px)`;
    full(ctx, a, W, H);
    ctx.globalAlpha *= ease(p);
    full(ctx, b, W, H);
    ctx.restore();
  },
  spin: (ctx, a, b, p, W, H) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    const s = 1 - 0.55 * Math.sin(Math.PI * clamp01(p));
    if (p < 0.5) around(ctx, a, W, H, s, ease(p * 2) * 180);
    else around(ctx, b, W, H, s, -180 + ease(p * 2 - 1) * 180);
  },
  pixelate: (ctx, a, b, p, W, H) => {
    const size = Math.max(1, Math.round(Math.sin(Math.PI * clamp01(p)) * 64 * (W / 1920)));
    const src = p < 0.5 ? a : b;
    if (size <= 1) {
      full(ctx, src, W, H);
      return;
    }
    const w = Math.max(1, Math.round(W / size));
    const h = Math.max(1, Math.round(H / size));
    const sc = smallCanvas(w, h);
    const sctx = sc.getContext('2d') as Ctx2D;
    sctx.imageSmoothingEnabled = true;
    sctx.clearRect(0, 0, w, h);
    sctx.drawImage(src, 0, 0, w, h);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sc, 0, 0, W, H);
    ctx.restore();
  },
};

export function drawTransition(ctx: Ctx2D, id: string, a: Src, b: Src, p: number, W: number, H: number): void {
  (DRAW[id] ?? DRAW.mix!)(ctx, a, b, clamp01(p), W, H);
}

export const TRANSITION_DRAW_IDS = Object.keys(DRAW);
