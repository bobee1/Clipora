import { describe, expect, it } from 'vitest';
import {
  blockFlow,
  fitSimilarity,
  stepFromSimilarity,
  stabilizeCorrections,
  coverZoom,
  correctionAt,
  smoothFps,
  canSmooth,
  slowestSpeed,
  processedUpToDate,
  framePair,
  type Gray,
  type Clip,
} from '../src';

/** Smooth random texture: value noise on a 6-pixel lattice, the same everywhere for the same point. */
function noise(X: number, Y: number): number {
  const h = (i: number, j: number) => {
    let n = (i * 374761393 + j * 668265263) | 0;
    n = (n ^ (n >>> 13)) * 1274126177;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  let v = 0;
  for (const [s, a] of [[6, 0.6], [17, 0.4]] as const) {
    const x = X / s, y = Y / s, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const u = fx * fx * (3 - 2 * fx), w = fy * fy * (3 - 2 * fy);
    v += a * ((h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - w) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * w);
  }
  return v;
}

/** A textured test picture, shifted by (ox, oy) pixels and turned by `rot` about its centre. */
function scene(w: number, h: number, ox: number, oy: number, rot = 0): Gray {
  const d = new Float32Array(w * h);
  const c = Math.cos(-rot), s = Math.sin(-rot);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const ux = x - w / 2 - ox, uy = y - h / 2 - oy;
      d[y * w + x] = noise(c * ux - s * uy + 500, s * ux + c * uy + 500);
    }
  return { w, h, d };
}

const clip = (over: Partial<Clip> = {}): Clip =>
  ({ id: 'c', trackId: 't', kind: 'video', name: 'v', start: 0, duration: 4, inPoint: 0, speed: 1, transform: {} as Clip['transform'], volume: 1 as unknown as Clip['volume'], fadeIn: 0, fadeOut: 0, ...over }) as Clip;

describe('flow', () => {
  it('finds a shift of the whole picture, to a fraction of a pixel', () => {
    const a = scene(160, 96, 0, 0), b = scene(160, 96, 6.4, -3.2);
    const f = blockFlow(a, b);
    let sx = 0, sy = 0, n = 0;
    for (let j = 1; j < f.gh - 1; j++)
      for (let i = 1; i < f.gw - 1; i++) {
        sx += f.vx[j * f.gw + i]!;
        sy += f.vy[j * f.gw + i]!;
        n++;
      }
    expect(sx / n).toBeCloseTo(6.4, 0);
    expect(sy / n).toBeCloseTo(-3.2, 0);
    const s = fitSimilarity(f);
    expect(s.tx).toBeCloseTo(6.4, 0);
    expect(s.ty).toBeCloseTo(-3.2, 0);
  });
  it('finds large shifts through the pyramid', () => {
    const f = fitSimilarity(blockFlow(scene(256, 144, 0, 0), scene(256, 144, -17, 9), { levels: 3 }));
    expect(f.tx).toBeCloseTo(-17, 0);
    expect(f.ty).toBeCloseTo(9, 0);
  });
  it('keeps the motion of a small thing on a still background', () => {
    const pic = (ox: number): Gray => {
      const w = 192, h = 108, d = new Float32Array(w * h).fill(0.45);
      for (let y = 40; y < 64; y++) for (let x = 60; x < 84; x++) d[y * w + x + ox] = noise(x * 3, y * 3);
      return { w, h, d };
    };
    const f = blockFlow(pic(0), pic(6), { levels: 3 });
    // The blocks inside the square (grid step 8: columns 8 to 9, rows 5 to 6).
    let best = 0;
    for (const [i, j] of [[8, 5], [9, 5], [8, 6], [9, 6]] as const) best = Math.max(best, f.vx[j * f.gw + i]!);
    expect(best).toBeGreaterThan(4.5);
    expect(best).toBeLessThan(7.5);
    // The still background stays still.
    expect(Math.abs(f.vx[1 * f.gw + 1]!)).toBeLessThan(0.5);
  });
  it('finds a small turn', () => {
    const s = fitSimilarity(blockFlow(scene(192, 192, 0, 0), scene(192, 192, 0, 0, 0.03)));
    const st = stepFromSimilarity(s, 192, 192);
    expect(st.rot).toBeGreaterThan(0.02);
    expect(st.rot).toBeLessThan(0.04);
  });
});

describe('stabilize', () => {
  it('cancels shake and keeps a slow pan', () => {
    // A slow pan to the right with a jitter on top.
    const jit = [0, 0.012, -0.01, 0.014, -0.012, 0.008, -0.014, 0.01, -0.006, 0.012, -0.01, 0.004];
    const steps = [];
    for (let i = 0; i < 60; i++) steps.push({ dx: 0.002 + (jit[(i + 1) % jit.length]! - jit[i % jit.length]!), dy: 0, rot: 0, zoom: 0 });
    const cs = stabilizeCorrections(steps, 30, 'recommended', 16 / 9);
    expect(cs.length).toBe(61);
    // Corrected position = path + correction; frame-to-frame moves are near the pan's own 0.002.
    let x = 0, worst = 0, prev = cs[0]!.dx;
    for (let i = 0; i < steps.length; i++) {
      x += steps[i]!.dx;
      const now = x + cs[i + 1]!.dx;
      if (i > 3 && i < 56) worst = Math.max(worst, Math.abs(now - prev - 0.002));
      prev = now;
    }
    expect(worst).toBeLessThan(0.006);
    expect(cs[0]!.zoom).toBeGreaterThan(1);
    expect(cs[0]!.zoom).toBeLessThanOrEqual(1.12 + 1e-6);
  });
  it('keeps the zoom inside the level', () => {
    const steps = Array.from({ length: 40 }, (_, i) => ({ dx: i % 2 ? 0.08 : -0.08, dy: 0, rot: 0, zoom: 0 }));
    for (const lv of ['least', 'recommended', 'most'] as const) {
      const cs = stabilizeCorrections(steps, 30, lv, 16 / 9);
      expect(cs[0]!.zoom).toBeLessThanOrEqual({ least: 1.06, recommended: 1.12, most: 1.22 }[lv] + 1e-6);
    }
  });
  it('works out the zoom that hides the edges', () => {
    expect(coverZoom({ dx: 0, dy: 0, rot: 0, scale: 1 }, 16 / 9)).toBe(1);
    expect(coverZoom({ dx: 0.05, dy: 0, rot: 0, scale: 1 }, 16 / 9)).toBeCloseTo(1 / 0.9, 2);
    expect(coverZoom({ dx: 0, dy: 0, rot: 0.05, scale: 1 }, 1)).toBeGreaterThan(1.04);
    const c = correctionAt([{ dx: 0, dy: 0, rot: 0, scale: 1, zoom: 1.1 }, { dx: 0.02, dy: 0, rot: 0, scale: 1, zoom: 1.1 }], 10, 0.05);
    expect(c.dx).toBeCloseTo(0.01, 5);
  });
});

describe('smooth slow motion', () => {
  it('only offers smoothing to slowed video', () => {
    expect(canSmooth(clip({ speed: 1 }))).toBe(false);
    expect(canSmooth(clip({ speed: 0.5 }))).toBe(true);
    expect(canSmooth(clip({ kind: 'image', speed: 0.5 }))).toBe(false);
    expect(slowestSpeed(clip({ speed: 1, speedCurve: { id: 'custom', points: [{ x: 0, y: 1 }, { x: 0.5, y: 0.2 }, { x: 1, y: 1 }] } as Clip['speedCurve'] }))).toBeCloseTo(0.2, 1);
  });
  it('picks a frame rate that gives a new frame each project frame', () => {
    expect(smoothFps(clip({ speed: 0.25 }), 30, 30)).toBe(120);
    expect(smoothFps(clip({ speed: 0.5 }), 30, 30)).toBe(60);
    expect(smoothFps(clip({ speed: 0.1 }), 30, 24)).toBe(120);
    expect(smoothFps(clip({ speed: 0.9 }), 24, 30)).toBe(30);
  });
  it('knows when the processed copy is current', () => {
    expect(processedUpToDate(clip())).toBe(true);
    expect(processedUpToDate(clip({ smooth: 'flow' }))).toBe(true);
    expect(processedUpToDate(clip({ smooth: 'flow', speed: 0.5 }))).toBe(false);
    const processed = { mediaId: 'm', inPoint: 0, from: 0, to: 2, smooth: 'flow' as const, fps: 60 };
    expect(processedUpToDate(clip({ smooth: 'flow', speed: 0.5, processed }))).toBe(true);
    expect(processedUpToDate(clip({ smooth: 'blend', speed: 0.5, processed }))).toBe(false);
    expect(processedUpToDate(clip({ smooth: 'flow', speed: 0.5, motionBlur: { amount: 50, blend: 100, direction: 'both' }, processed }))).toBe(false);
    expect(framePair(1.25, 4)).toEqual({ k: 5, f: 0 });
    const p = framePair(0.3, 10);
    expect(p.k).toBe(3);
  });
});
