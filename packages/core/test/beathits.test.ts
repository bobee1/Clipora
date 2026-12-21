import { describe, expect, it } from 'vitest';
import {
  addClip,
  animAt,
  beatFlashAt,
  beatGlitchAt,
  beatColorAt,
  beatColorSetOf,
  BEAT_COLOR_SETS,
  BOUNCE_LENGTH,
  DEFAULT_BEAT_HITS,
  GLITCH_LENGTH,
  glitchPattern,
  glitchPixels,
  beatHitAnim,
  clearBeatHits,
  createClip,
  createProject,
  punch,
  setBeatHits,
  setSpeed,
  splitClip,
  tempoBeats,
  trimClip,
  type Clip,
  type Project,
} from '../src';

function setup(kind: 'video' | 'image' | 'text' = 'video', dur = 4): { p: Project; c: () => Clip } {
  const p = createProject('t');
  const c = createClip(kind, { name: 'v', mediaId: 'm', duration: dur });
  addClip(p, c, { at: 0 });
  return { p, c: () => p.clips.find((x) => x.id === c.id)! };
}
const beats = tempoBeats(120, 0, 20);
const opts = { zoom: 100, shake: 0, flash: 0, every: 1 as const, source: null, bpm: 120 };

describe('beat zoom and flash', () => {
  it('punches up fast and dies away', () => {
    expect(punch(-0.1)).toBe(0);
    expect(punch(0)).toBe(0);
    expect(punch(0.02)).toBeCloseTo(0.5);
    expect(punch(0.04)).toBeCloseTo(1);
    expect(punch(0.3)).toBeLessThan(0.1);
  });
  it('keeps the beats inside the clip as clip times', () => {
    const { p, c } = setup();
    expect(setBeatHits(p, c().id, beats, opts)).toBe(true);
    expect(c().beatHits?.hits).toEqual([0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
    expect(c().beatHits?.bpm).toBe(120);
    expect(setBeatHits(p, c().id, beats, { ...opts, every: 2 })).toBe(true);
    expect(c().beatHits?.hits).toEqual([0.5, 1.5, 2.5, 3.5]);
  });
  it('zooms in on each beat and settles before the next', () => {
    const { p, c } = setup();
    setBeatHits(p, c().id, beats, opts);
    expect(animAt(c(), 0.3).scale).toBe(1);
    expect(animAt(c(), 1.04).scale).toBeCloseTo(1.22, 2);
    expect(animAt(c(), 1.4).scale).toBeLessThan(1.01);
  });
  it('shakes and flashes', () => {
    const { p, c } = setup();
    setBeatHits(p, c().id, beats, { ...opts, zoom: 0, shake: 100, flash: 100 });
    const a = beatHitAnim(c(), 1.06)!;
    expect(Math.hypot(a.dx!, a.dy!)).toBeGreaterThan(0.005);
    expect(Math.abs(a.rotation!)).toBeGreaterThan(0.1);
    expect(beatFlashAt(c(), 1.0)).toBeCloseTo(0.85);
    expect(beatFlashAt(c(), 1.3)).toBeLessThan(0.02);
    expect(beatFlashAt(c(), 0.2)).toBe(0);
  });
  it('needs something turned on and beats inside', () => {
    const { p, c } = setup();
    expect(setBeatHits(p, c().id, beats, { ...opts, zoom: 0 })).toBe(false);
    expect(setBeatHits(p, c().id, [10, 11], opts)).toBe(false);
    const t = setup('text');
    // Text can't flash or glitch, so those alone turn nothing on.
    expect(setBeatHits(t.p, t.c().id, beats, { ...opts, zoom: 0, flash: 100, glitch: 100 })).toBe(false);
    expect(setBeatHits(t.p, t.c().id, beats, opts)).toBe(true);
    const i = setup('image');
    expect(setBeatHits(i.p, i.c().id, beats, opts)).toBe(true);
    expect(clearBeatHits(p, c().id)).toBe(false);
    setBeatHits(p, c().id, beats, opts);
    expect(clearBeatHits(p, c().id)).toBe(true);
    expect(c().beatHits).toBeUndefined();
  });
  it('stays on the same moments when the clip is split or trimmed', () => {
    const { p, c } = setup('video', 4);
    setBeatHits(p, c().id, beats, opts);
    const right = splitClip(p, c().id, 2.2)!;
    expect(c().beatHits?.hits).toEqual([0.5, 1, 1.5, 2]);
    expect(right.beatHits?.hits.map((x) => +x.toFixed(3))).toEqual([0.3, 0.8, 1.3]);
    const r = p.clips.find((x) => x.id === right.id)!;
    trimClip(p, r.id, 'end', r.start + 1, () => 100);
    expect(p.clips.find((x) => x.id === right.id)!.beatHits?.hits.map((x) => +x.toFixed(3))).toEqual([0.3, 0.8]);
  });
  it('stretches with a speed change', () => {
    const { p, c } = setup('video', 4);
    setBeatHits(p, c().id, beats, opts);
    setSpeed(p, c().id, 2, () => 100);
    expect(c().duration).toBeCloseTo(2);
    expect(c().beatHits?.hits[0]).toBeCloseTo(0.25);
  });
});

describe('beat glitch', () => {
  const clipWith = (glitch: number, hits = [1, 2]) => ({ id: 'g', beatHits: { zoom: 0, shake: 0, flash: 0, glitch, every: 1, source: null, bpm: 120, hits } }) as unknown as Clip;

  it('is off without a glitch strength, before the first beat and once it has faded', () => {
    expect(beatGlitchAt(clipWith(0), 1.05)).toBeNull();
    expect(beatGlitchAt({ id: 'x', beatHits: { zoom: 50, shake: 0, flash: 0, every: 1, source: null, hits: [1] } } as unknown as Clip, 1.05)).toBeNull();
    expect(beatGlitchAt(clipWith(80), 0.9)).toBeNull();
    expect(beatGlitchAt(clipWith(80), 1 + GLITCH_LENGTH)).toBeNull();
    expect(beatGlitchAt(clipWith(80), 1.5)).toBeNull();
  });

  it('is full for the first moment, then fades', () => {
    expect(beatGlitchAt(clipWith(80), 1.05)!.strength).toBeCloseTo(0.8);
    const later = beatGlitchAt(clipWith(80), 1.2)!.strength;
    expect(later).toBeGreaterThan(0.2);
    expect(later).toBeLessThan(0.8);
  });

  it('changes pattern 24 times a second and differs between beats, but repeats for the same moment', () => {
    const a = beatGlitchAt(clipWith(100), 1.01)!.seed;
    expect(beatGlitchAt(clipWith(100), 1.03)!.seed).toBe(a);
    expect(beatGlitchAt(clipWith(100), 1.05)!.seed).not.toBe(a);
    expect(beatGlitchAt(clipWith(100), 2.01)!.seed).not.toBe(a);
    expect(glitchPattern(1, a, 640, 360)).toEqual(glitchPattern(1, a, 640, 360));
  });

  it('splits and slices more when stronger, inside the picture', () => {
    for (let seed = 1; seed < 40; seed++) {
      const p = glitchPattern(1, seed, 1000, 500);
      expect(p.split).toBeGreaterThanOrEqual(12);
      expect(p.split).toBeLessThanOrEqual(20);
      expect(p.slices.length).toBeLessThanOrEqual(5);
      for (const s of p.slices) {
        expect(s.y0).toBeGreaterThanOrEqual(0);
        expect(s.y1).toBeLessThanOrEqual(500);
        expect(s.y1).toBeGreaterThan(s.y0);
        expect(Math.abs(s.dx)).toBeLessThanOrEqual(80);
      }
      const weak = glitchPattern(0.25, seed, 1000, 500);
      expect(weak.split).toBeLessThan(p.split);
    }
  });

  it('is kept when set, and turns hits on by itself', () => {
    const { p, c } = setup();
    expect(setBeatHits(p, c().id, beats, { ...DEFAULT_BEAT_HITS, zoom: 0, glitch: 70 })).toBe(true);
    expect(c().beatHits?.glitch).toBe(70);
  });
});

describe('glitch pixels', () => {
  // A 6 by 3 picture whose red, green and blue are each the pixel's column, so a move shows as a different column.
  const W = 6, H = 3;
  const src = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) src.set([x * 10, x * 10, x * 10, 255], (y * W + x) * 4);
  const run = (split: number, slices: { y0: number; y1: number; dx: number }[]) => {
    const out = new Uint8ClampedArray(src.length);
    glitchPixels(src, out, W, H, { split, slices });
    return (x: number, y: number) => Array.from(out.slice((y * W + x) * 4, (y * W + x) * 4 + 4));
  };

  it('moves red right and blue left, repeating the edges', () => {
    const px = run(1, []);
    expect(px(2, 0)).toEqual([10, 20, 30, 255]);
    expect(px(0, 1)).toEqual([0, 0, 10, 255]);
    expect(px(5, 2)).toEqual([40, 50, 50, 255]);
  });

  it('pushes only the sliced rows sideways', () => {
    const px = run(0, [{ y0: 1, y1: 2, dx: 2 }]);
    expect(px(3, 0)).toEqual([30, 30, 30, 255]);
    expect(px(3, 1)).toEqual([10, 10, 10, 255]);
    expect(px(0, 1)).toEqual([0, 0, 0, 255]);
    expect(px(3, 2)).toEqual([30, 30, 30, 255]);
  });

  it('keeps the most solid of the three samples, so cut-out edges stay whole', () => {
    const a = new Uint8ClampedArray(src);
    a[3] = 0; // first pixel clear
    const out = new Uint8ClampedArray(a.length);
    glitchPixels(a, out, W, H, { split: 1, slices: [] });
    expect(out[3]).toBe(255);
  });
});

describe('text on the beat', () => {
  it('bounces text up and back down on each beat', () => {
    const { p, c } = setup('text');
    expect(setBeatHits(p, c().id, beats, { ...opts, zoom: 0, bounce: 100 })).toBe(true);
    expect(c().beatHits?.bounce).toBe(100);
    expect(beatHitAnim(c(), 1.0)?.dy ?? 0).toBeCloseTo(0);
    const top = beatHitAnim(c(), 1 + BOUNCE_LENGTH / 2)!.dy!;
    expect(top).toBeCloseTo(-0.06);
    expect(beatHitAnim(c(), 1 + BOUNCE_LENGTH * 0.25)!.dy!).toBeGreaterThan(top);
    expect(beatHitAnim(c(), 1 + BOUNCE_LENGTH + 0.01)?.dy ?? 0).toBe(0);
  });

  it('takes the next colour on each beat and keeps it until the next', () => {
    const { p, c } = setup('text');
    const set = BEAT_COLOR_SETS[0]!.colors;
    expect(setBeatHits(p, c().id, beats, { ...opts, zoom: 0, colors: [...set] })).toBe(true);
    expect(beatColorAt(c(), 0.2)).toBeNull();
    expect(beatColorAt(c(), 0.5)).toBe(set[0]);
    expect(beatColorAt(c(), 0.99)).toBe(set[0]);
    expect(beatColorAt(c(), 1.0)).toBe(set[1]);
    expect(beatColorAt(c(), 2.6)).toBe(set[(4 % set.length)]);
    expect(beatColorSetOf(c().beatHits?.colors)).toBe('bright');
  });

  it("doesn't bounce or change colour on a picture, and doesn't flash or glitch text", () => {
    const v = setup('video');
    setBeatHits(v.p, v.c().id, beats, { ...opts, bounce: 100, colors: ['#ff0000'] });
    expect(v.c().beatHits?.bounce).toBeUndefined();
    expect(v.c().beatHits?.colors).toBeUndefined();
    const t = setup('text');
    setBeatHits(t.p, t.c().id, beats, { ...opts, flash: 100, glitch: 100 });
    expect(t.c().beatHits?.flash).toBe(0);
    expect(t.c().beatHits?.glitch).toBe(0);
  });
});
