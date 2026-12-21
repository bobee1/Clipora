import { describe, expect, it } from 'vitest';
import {
  addClip,
  animAt,
  beatFlashAt,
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
  it('needs something turned on, a picture and beats inside', () => {
    const { p, c } = setup();
    expect(setBeatHits(p, c().id, beats, { ...opts, zoom: 0 })).toBe(false);
    expect(setBeatHits(p, c().id, [10, 11], opts)).toBe(false);
    const t = setup('text');
    expect(setBeatHits(t.p, t.c().id, beats, opts)).toBe(false);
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
