/** Draws the library's clips (any size, any time) and makes them into video files, kept in the browser after the first time. */
import { STOCK_FPS, STOCK_H, STOCK_W, hash01, loopPhase, stockById, stockFrames, type StockDef } from '@clipora/core';
import { canExport, encodeMp4 } from '../export/encode';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const TAU = Math.PI * 2;

/** A random number generator for one frame, so grain and noise are the same every time the frame is drawn. */
function frameRandom(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

function vGrad(x: Ctx, H: number, a: string, b: string, y0 = 0, y1 = H): CanvasGradient {
  const g = x.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  return g;
}

function glow(x: Ctx, cx: number, cy: number, r: number, color: string, alpha: number): void {
  if (r <= 0 || alpha <= 0) return;
  const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, `rgba(${color},${alpha})`);
  g.addColorStop(0.45, `rgba(${color},${alpha * 0.45})`);
  g.addColorStop(1, `rgba(${color},0)`);
  x.fillStyle = g;
  x.fillRect(cx - r, cy - r, r * 2, r * 2);
}

const DRAW: Record<string, (x: Ctx, W: number, H: number, t: number, d: StockDef) => void> = {
  aurora(x, W, H, t, d) {
    x.fillStyle = vGrad(x, H, '#04081a', '#0c1d3d');
    x.fillRect(0, 0, W, H);
    for (let i = 0; i < 70; i++) {
      x.fillStyle = `rgba(255,255,255,${0.25 + 0.5 * hash01(i, 9) * (0.6 + 0.4 * Math.sin(TAU * loopPhase(t, d.duration, 2 + (i % 3)) + i))})`;
      x.fillRect(hash01(i, 1) * W, hash01(i, 2) * H * 0.6, 1.5 * (H / 720), 1.5 * (H / 720));
    }
    x.globalCompositeOperation = 'lighter';
    const cols = ['25,227,177', '108,240,122', '138,92,255', '255,95,162'];
    for (let b = 0; b < 4; b++) {
      const base = H * (0.26 + 0.1 * b);
      const ph = loopPhase(t, d.duration, b % 2 ? -1 : 1);
      x.beginPath();
      x.moveTo(0, H);
      for (let xx = 0; xx <= W + 20; xx += 20) {
        const y = base + Math.sin(TAU * (xx / W) * (1.2 + b * 0.3) + TAU * ph + b * 1.7) * H * 0.07 + Math.sin(TAU * (xx / W) * 3.1 - TAU * ph * 2 + b) * H * 0.02;
        x.lineTo(xx, y);
      }
      x.lineTo(W, H);
      x.closePath();
      const g = x.createLinearGradient(0, base - H * 0.1, 0, base + H * 0.32);
      g.addColorStop(0, `rgba(${cols[b]},0)`);
      g.addColorStop(0.25, `rgba(${cols[b]},0.5)`);
      g.addColorStop(1, `rgba(${cols[b]},0)`);
      x.fillStyle = g;
      x.fill();
    }
    x.globalCompositeOperation = 'source-over';
  },

  bokeh(x, W, H, t, d) {
    x.fillStyle = vGrad(x, H, '#150a28', '#3a1238');
    x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'lighter';
    const s = H / 720;
    for (let i = 0; i < 46; i++) {
      const r = (24 + hash01(i, 4) * 80) * s;
      const cyc = 1 + Math.floor(hash01(i, 3) * 2);
      const cx = hash01(i, 1) * W + Math.sin(TAU * (loopPhase(t, d.duration) + hash01(i, 5))) * W * 0.04;
      const cy = (1 - loopPhase(t + hash01(i, 2) * d.duration, d.duration, cyc)) * (H + r * 2) - r;
      const hue = ['255,170,90', '255,120,150', '255,210,120', '190,140,255'][i % 4]!;
      const a = 0.18 + 0.2 * hash01(i, 6);
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, `rgba(${hue},${a * 0.8})`);
      g.addColorStop(0.8, `rgba(${hue},${a})`);
      g.addColorStop(1, `rgba(${hue},0)`);
      x.fillStyle = g;
      x.beginPath();
      x.arc(cx, cy, r, 0, TAU);
      x.fill();
    }
    x.globalCompositeOperation = 'source-over';
  },

  starfield(x, W, H, t, d) {
    x.fillStyle = '#02030a';
    x.fillRect(0, 0, W, H);
    const s = H / 720;
    for (let i = 0; i < 420; i++) {
      const X = (hash01(i, 1) - 0.5) * 2;
      const Y = (hash01(i, 2) - 0.5) * 2;
      const z = 1 - loopPhase(t + hash01(i, 3) * d.duration, d.duration, 2) * 0.97;
      const z0 = Math.min(1, z + 0.03);
      const k = W * 0.18;
      const px = W / 2 + (X / z) * k, py = H / 2 + (Y / z) * k;
      if (px < -20 || px > W + 20 || py < -20 || py > H + 20) continue;
      const qx = W / 2 + (X / z0) * k, qy = H / 2 + (Y / z0) * k;
      const a = Math.min(1, (1 - z) * 1.6);
      x.strokeStyle = `rgba(${200 + Math.round(55 * hash01(i, 4))},${210 + Math.round(45 * hash01(i, 5))},255,${a})`;
      x.lineWidth = Math.max(0.6, (1 - z) * 3.2 * s);
      x.beginPath();
      x.moveTo(qx, qy);
      x.lineTo(px, py);
      x.stroke();
    }
  },

  'neon-grid'(x, W, H, t, d) {
    const hz = H * 0.56;
    x.fillStyle = vGrad(x, H, '#12002a', '#4a0c5c', 0, hz);
    x.fillRect(0, 0, W, hz);
    // the sun with its stripes
    const sr = H * 0.24, sx = W / 2, sy = hz - H * 0.04;
    x.save();
    x.beginPath();
    x.rect(0, 0, W, hz);
    x.clip();
    const sg = x.createLinearGradient(0, sy - sr, 0, sy + sr);
    sg.addColorStop(0, '#ffe066');
    sg.addColorStop(1, '#ff2d87');
    x.fillStyle = sg;
    x.beginPath();
    x.arc(sx, sy, sr, 0, TAU);
    x.fill();
    x.fillStyle = '#3a0a50';
    for (let k = 0; k < 6; k++) {
      const yy = sy + sr * (0.05 + k * 0.16) + loopPhase(t, d.duration, 4) * sr * 0.16;
      x.fillRect(sx - sr, yy, sr * 2, sr * (0.02 + k * 0.012));
    }
    x.restore();
    x.fillStyle = '#0b0018';
    x.fillRect(0, hz, W, H - hz);
    x.strokeStyle = '#ff3df0';
    x.lineCap = 'round';
    const lines = (w: number, a: number) => {
      x.globalAlpha = a;
      x.lineWidth = w;
      x.beginPath();
      for (let k = -14; k <= 14; k++) {
        x.moveTo(W / 2 + k * W * 0.012, hz);
        x.lineTo(W / 2 + k * W * 0.16, H);
      }
      const ph = loopPhase(t, d.duration, 8);
      for (let k = 0; k < 40; k++) {
        const dist = k + 1 - ph;
        if (dist <= 0.05) continue;
        const y = hz + (H - hz) / (dist * 0.9);
        if (y > H) continue;
        x.moveTo(0, y);
        x.lineTo(W, y);
      }
      x.stroke();
    };
    lines(7 * (H / 720), 0.18);
    lines(2 * (H / 720), 1);
    x.globalAlpha = 1;
    const hg = x.createLinearGradient(0, hz - H * 0.03, 0, hz + H * 0.05);
    hg.addColorStop(0, 'rgba(255,61,240,0)');
    hg.addColorStop(0.5, 'rgba(255,61,240,0.55)');
    hg.addColorStop(1, 'rgba(255,61,240,0)');
    x.fillStyle = hg;
    x.fillRect(0, hz - H * 0.03, W, H * 0.08);
  },

  waves(x, W, H, t, d) {
    x.fillStyle = vGrad(x, H, '#ffd9e3', '#c8e8ff');
    x.fillRect(0, 0, W, H);
    const cols = ['#ffb3c7', '#f7a1d8', '#b9a8ff', '#8fc8ff', '#7be0d6'];
    for (let l = 0; l < 5; l++) {
      const ph = loopPhase(t, d.duration, l % 2 ? -1 : 1);
      x.fillStyle = cols[l]!;
      x.globalAlpha = 0.55 + l * 0.08;
      x.beginPath();
      x.moveTo(0, H);
      for (let xx = 0; xx <= W + 16; xx += 16) {
        const y = H * (0.42 + 0.11 * l) + Math.sin(TAU * (xx / W) * (1 + l * 0.5) + TAU * ph + l) * H * 0.045;
        x.lineTo(xx, y);
      }
      x.lineTo(W, H);
      x.closePath();
      x.fill();
    }
    x.globalAlpha = 1;
  },

  confetti(x, W, H, t, d) {
    x.fillStyle = vGrad(x, H, '#fff7ea', '#ffe9f0');
    x.fillRect(0, 0, W, H);
    const s = H / 720;
    const cols = ['#ff4f73', '#ffc23d', '#3dd6a0', '#4b8bff', '#b46bff', '#ff8a3d'];
    for (let i = 0; i < 140; i++) {
      const cyc = 1 + Math.floor(hash01(i, 4) * 2);
      const cx = hash01(i, 1) * W + Math.sin(TAU * (loopPhase(t, d.duration, 2) + hash01(i, 2))) * 30 * s;
      const cy = loopPhase(t + hash01(i, 3) * d.duration, d.duration, cyc) * (H + 40 * s) - 20 * s;
      const rot = TAU * (loopPhase(t, d.duration, 1 + Math.floor(hash01(i, 5) * 3)) + hash01(i, 6));
      const flip = Math.cos(TAU * loopPhase(t, d.duration, 2 + Math.floor(hash01(i, 7) * 3)) + i);
      x.save();
      x.translate(cx, cy);
      x.rotate(rot);
      x.scale(1, Math.max(0.12, Math.abs(flip)));
      x.fillStyle = cols[i % cols.length]!;
      x.fillRect(-8 * s, -5 * s, 16 * s, 10 * s);
      x.restore();
    }
  },

  clouds(x, W, H, t, d) {
    x.fillStyle = vGrad(x, H, '#3d97ff', '#cdeaff');
    x.fillRect(0, 0, W, H);
    const s = H / 720;
    for (let i = 0; i < 9; i++) {
      const front = i >= 5;
      const span = W + 700 * s;
      const cx = loopPhase(t + hash01(i, 1) * d.duration, d.duration, front ? 2 : 1) * span - 350 * s;
      const cy = H * (0.12 + 0.7 * hash01(i, 2)) ;
      const sc = (front ? 1.2 : 0.75) * s * (0.8 + 0.5 * hash01(i, 3));
      for (let p = 0; p < 6; p++) {
        const ox = (p - 2.5) * 55 * sc + hash01(i * 10 + p, 4) * 30 * sc;
        const oy = -Math.sin((p / 5) * Math.PI) * 40 * sc + hash01(i * 10 + p, 5) * 20 * sc;
        glow(x, cx + ox, cy + oy, (70 + 40 * hash01(i * 10 + p, 6)) * sc, '255,255,255', front ? 0.85 : 0.6);
      }
    }
  },

  blobs(x, W, H, t, d) {
    x.fillStyle = '#1a0f38';
    x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'screen';
    const cols = ['255,61,135', '61,141,255', '255,170,51', '140,77,255', '38,214,180'];
    for (let i = 0; i < 5; i++) {
      const a = 1 + (i % 2), b = 1 + ((i + 1) % 2);
      const cx = W * (0.5 + 0.34 * Math.sin(TAU * (loopPhase(t, d.duration, a) + i / 5)));
      const cy = H * (0.5 + 0.3 * Math.cos(TAU * (loopPhase(t, d.duration, b) + i / 3)));
      glow(x, cx, cy, H * 0.75, cols[i]!, 0.95);
    }
    x.globalCompositeOperation = 'source-over';
  },

  'light-leak'(x, W, H, t, d) {
    x.fillStyle = '#000';
    x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'lighter';
    const p = loopPhase(t, d.duration);
    const cols = ['255,122,26', '255,59,48', '255,210,122'];
    for (let i = 0; i < 3; i++) {
      const sw = Math.sin(TAU * (p + i * 0.31));
      const cx = W * (-0.05 + 0.32 * (0.5 + 0.5 * sw) + (i === 2 ? 0.85 : 0));
      const cy = H * (0.25 + 0.5 * (0.5 + 0.5 * Math.cos(TAU * (p * (i + 1) + i * 0.2))));
      const a = 0.35 + 0.35 * (0.5 + 0.5 * Math.sin(TAU * (loopPhase(t, d.duration, 2) + i * 0.4)));
      glow(x, cx, cy, H * (0.7 + 0.25 * i), cols[i]!, a);
    }
    x.globalCompositeOperation = 'source-over';
  },

  'film-grain'(x, W, H, t) {
    const frame = Math.round(t * STOCK_FPS);
    const rnd = frameRandom(frame + 11);
    // Mid grey leaves a picture as it is under the Overlay mix; the grain lightens and darkens around it.
    const gw = Math.ceil(W / 2), gh = Math.ceil(H / 2);
    const img = new ImageData(gw, gh);
    const px = img.data;
    const flick = (rnd() - 0.5) * 10;
    for (let i = 0; i < gw * gh; i++) {
      const v = 128 + flick + (rnd() + rnd() + rnd() - 1.5) * 34;
      px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v;
      px[i * 4 + 3] = 255;
    }
    const c = new OffscreenCanvas(gw, gh);
    c.getContext('2d')!.putImageData(img, 0, 0);
    x.imageSmoothingEnabled = true;
    x.drawImage(c, 0, 0, W, H);
    const s = H / 720;
    for (let k = 0; k < 6 + Math.floor(rnd() * 8); k++) {
      x.fillStyle = rnd() < 0.7 ? 'rgba(20,20,20,0.8)' : 'rgba(235,235,235,0.7)';
      x.beginPath();
      x.ellipse(rnd() * W, rnd() * H, (1 + rnd() * 3) * s, (1 + rnd() * 2) * s, rnd() * TAU, 0, TAU);
      x.fill();
    }
    if (rnd() < 0.35) {
      const sxp = rnd() * W;
      x.strokeStyle = 'rgba(230,230,230,0.55)';
      x.lineWidth = 1.2 * s;
      x.beginPath();
      x.moveTo(sxp, 0);
      x.lineTo(sxp + (rnd() - 0.5) * 12 * s, H);
      x.stroke();
    }
    // a soft dark edge, as on an old projector
    const v = x.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.95);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.45)');
    x.fillStyle = v;
    x.fillRect(0, 0, W, H);
  },

  snow(x, W, H, t, d) {
    x.fillStyle = '#000';
    x.fillRect(0, 0, W, H);
    const s = H / 720;
    for (let i = 0; i < 260; i++) {
      const layer = i % 3;
      const r = (1.2 + layer * 1.3 + hash01(i, 4)) * s;
      const cyc = layer + 1;
      const cy = loopPhase(t + hash01(i, 2) * d.duration, d.duration, cyc) * (H + 20 * s) - 10 * s;
      const cx = hash01(i, 1) * W + Math.sin(TAU * (loopPhase(t, d.duration, 2) + hash01(i, 3))) * (10 + layer * 8) * s;
      x.fillStyle = `rgba(255,255,255,${0.45 + layer * 0.2})`;
      x.beginPath();
      x.arc(cx, cy, r, 0, TAU);
      x.fill();
    }
  },

  rain(x, W, H, t, d) {
    x.fillStyle = '#000';
    x.fillRect(0, 0, W, H);
    const s = H / 720;
    x.lineCap = 'round';
    for (let i = 0; i < 320; i++) {
      const near = hash01(i, 4);
      const len = (18 + near * 40) * s;
      const cyc = 8 + Math.floor(near * 6);
      const y = loopPhase(t + hash01(i, 2) * d.duration, d.duration, cyc) * (H + len * 2) - len;
      const xx = hash01(i, 1) * (W + 80 * s);
      x.strokeStyle = `rgba(190,210,255,${0.25 + near * 0.45})`;
      x.lineWidth = (0.8 + near * 1.4) * s;
      x.beginPath();
      x.moveTo(xx, y);
      x.lineTo(xx - len * 0.18, y + len);
      x.stroke();
    }
  },

  sparkles(x, W, H, t, d) {
    x.fillStyle = '#000';
    x.fillRect(0, 0, W, H);
    const s = H / 720;
    x.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 70; i++) {
      const k = 2 + Math.floor(hash01(i, 3) * 3);
      const a = Math.max(0, Math.sin(TAU * (loopPhase(t, d.duration, k) + hash01(i, 4)))) ** 3;
      if (a < 0.02) continue;
      const cx = hash01(i, 1) * W, cy = hash01(i, 2) * H;
      const r = (10 + hash01(i, 5) * 26) * s * (0.6 + 0.4 * a);
      const col = i % 3 === 0 ? '255,226,150' : '255,255,255';
      glow(x, cx, cy, r * 0.9, col, a * 0.6);
      x.fillStyle = `rgba(${col},${a})`;
      for (const rot of [0, Math.PI / 2]) {
        x.save();
        x.translate(cx, cy);
        x.rotate(rot + Math.PI / 4 * (i % 2));
        x.beginPath();
        x.moveTo(-r, 0);
        x.lineTo(0, -r * 0.08);
        x.lineTo(r, 0);
        x.lineTo(0, r * 0.08);
        x.closePath();
        x.fill();
        x.restore();
      }
    }
    x.globalCompositeOperation = 'source-over';
  },

  'lens-flare'(x, W, H, t, d) {
    x.fillStyle = '#000';
    x.fillRect(0, 0, W, H);
    const p = loopPhase(t, d.duration);
    const sx = W * (0.15 + 0.7 * (0.5 - 0.5 * Math.cos(TAU * p)));
    const sy = H * (0.22 + 0.08 * Math.sin(TAU * p));
    x.globalCompositeOperation = 'lighter';
    glow(x, sx, sy, H * 0.55, '255,200,140', 0.5);
    glow(x, sx, sy, H * 0.12, '255,250,235', 1);
    const sg = x.createLinearGradient(sx - W * 0.45, 0, sx + W * 0.45, 0);
    sg.addColorStop(0, 'rgba(120,180,255,0)');
    sg.addColorStop(0.5, 'rgba(200,225,255,0.7)');
    sg.addColorStop(1, 'rgba(120,180,255,0)');
    x.fillStyle = sg;
    x.fillRect(sx - W * 0.45, sy - H * 0.004, W * 0.9, H * 0.008);
    const cx = W / 2, cy = H / 2;
    const ghosts: [number, number, string, number][] = [
      [0.35, 0.05, '120,255,180', 0.22],
      [0.7, 0.025, '255,120,200', 0.3],
      [1.15, 0.08, '120,160,255', 0.16],
      [1.5, 0.035, '255,220,120', 0.28],
      [1.85, 0.12, '160,120,255', 0.12],
    ];
    for (const [f, r, col, a] of ghosts) glow(x, sx + (cx - sx) * f * 2, sy + (cy - sy) * f * 2, H * r * 2, col, a);
    x.globalCompositeOperation = 'source-over';
  },

  vhs(x, W, H, t, d) {
    const frame = Math.round(t * STOCK_FPS);
    const rnd = frameRandom(frame + 77);
    x.fillStyle = '#808080';
    x.fillRect(0, 0, W, H);
    const s = H / 720;
    x.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < H; y += 3 * s) x.fillRect(0, y, W, 1.2 * s);
    const by = loopPhase(t, d.duration, 2) * (H + 120 * s) - 60 * s;
    const bg = x.createLinearGradient(0, by - 50 * s, 0, by + 50 * s);
    bg.addColorStop(0, 'rgba(255,255,255,0)');
    bg.addColorStop(0.5, 'rgba(255,255,255,0.35)');
    bg.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = bg;
    x.fillRect(0, by - 50 * s, W, 100 * s);
    for (let k = 0; k < 10; k++) {
      const y = rnd() * H;
      x.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},${0.15 + rnd() * 0.35})`;
      x.fillRect(rnd() * W * 0.6, y, W * (0.1 + rnd() * 0.5), (1 + rnd() * 3) * s);
    }
    // tape noise along the bottom edge
    for (let k = 0; k < 160; k++) {
      x.fillStyle = `rgba(255,255,255,${rnd() * 0.6})`;
      x.fillRect(rnd() * W, H - (4 + rnd() * 14) * s, (2 + rnd() * 18) * s, 1.5 * s);
    }
  },

  countdown(x, W, H, t, d) {
    const n = Math.max(1, Math.ceil(d.duration - t - 1e-6));
    const f = t - Math.floor(t);
    x.fillStyle = '#2b2b2b';
    x.fillRect(0, 0, W, H);
    const cx = W / 2, cy = H / 2, r = H * 0.38;
    // the sweep of this second
    x.fillStyle = '#4a4a4a';
    x.beginPath();
    x.moveTo(cx, cy);
    x.arc(cx, cy, Math.hypot(W, H), -Math.PI / 2, -Math.PI / 2 + TAU * f);
    x.closePath();
    x.fill();
    x.strokeStyle = '#d9d9d9';
    x.lineWidth = H * 0.008;
    x.beginPath();
    x.moveTo(0, cy);
    x.lineTo(W, cy);
    x.moveTo(cx, 0);
    x.lineTo(cx, H);
    x.stroke();
    for (const rr of [r, r * 0.82]) {
      x.beginPath();
      x.arc(cx, cy, rr, 0, TAU);
      x.stroke();
    }
    x.fillStyle = '#f2f2f2';
    x.font = `800 ${Math.round(H * 0.5)}px Montserrat, Inter, sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(String(n), cx, cy + H * 0.02);
    // a short flash as each second starts
    if (f < 0.06) {
      x.fillStyle = `rgba(255,255,255,${0.5 * (1 - f / 0.06)})`;
      x.fillRect(0, 0, W, H);
    }
  },
};

/** Draws a library clip at time t into a context of any size. */
export function drawStock(id: string, x: Ctx, W: number, H: number, t: number): void {
  const def = stockById(id);
  const fn = DRAW[id];
  if (!def || !fn) return;
  x.save();
  try {
    fn(x, W, H, Math.min(Math.max(0, t), def.duration), def);
  } finally {
    x.restore();
  }
}

// Made once, kept in the browser's cache; bump the version when a drawing changes.
const CACHE = 'clipora-stock-v1';
const key = (id: string) => '/clipora-stock/' + id;

async function cached(id: string): Promise<Blob | null> {
  try {
    if (!('caches' in window)) return null;
    const r = await (await caches.open(CACHE)).match(key(id));
    return r ? await r.blob() : null;
  } catch {
    return null;
  }
}

async function keep(id: string, b: Blob): Promise<void> {
  try {
    if (!('caches' in window)) return;
    await (await caches.open(CACHE)).put(key(id), new Response(b, { headers: { 'content-type': b.type } }));
  } catch {
    // no cache here: made again next time
  }
}

/**
 * The video file of a library clip, made the first time (a few seconds) and kept after that. Where this browser
 * can't make video, a still picture of it instead.
 */
export async function makeStockFile(id: string, onProgress?: (f: number) => void): Promise<File> {
  const def = stockById(id);
  if (!def) throw new Error('unknown clip');
  const have = await cached(id);
  if (have) return new File([have], `${def.name}${have.type.includes('png') ? '.png' : '.mp4'}`, { type: have.type });
  await document.fonts?.ready;
  let file: File;
  if (canExport()) {
    const r = await encodeMp4({
      width: STOCK_W,
      height: STOCK_H,
      fps: STOCK_FPS,
      frameCount: stockFrames(def),
      bitrate: id === 'film-grain' || id === 'vhs' || id === 'rain' ? 9_000_000 : 6_000_000,
      draw: (ctx, i) => drawStock(id, ctx, STOCK_W, STOCK_H, i / STOCK_FPS),
      onProgress,
    });
    file = new File([r.blob], `${def.name}.mp4`, { type: 'video/mp4' });
  } else {
    const c = new OffscreenCanvas(STOCK_W, STOCK_H);
    drawStock(id, c.getContext('2d')!, STOCK_W, STOCK_H, def.duration * 0.35);
    file = new File([await c.convertToBlob({ type: 'image/png' })], `${def.name}.png`, { type: 'image/png' });
  }
  await keep(id, file);
  return file;
}
