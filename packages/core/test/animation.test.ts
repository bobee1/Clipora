import { describe, expect, it } from 'vitest';
import { ANIMATIONS, NEUTRAL, animAt, animationsFor, createClip, createProject, inOutSeconds, setAnimation, splitClip } from '../src';

const near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) < e;
const isNeutral = (s: Record<string, number>) => Object.entries(NEUTRAL).every(([k, v]) => near(s[k]!, v, 1e-4));

describe('animation presets', () => {
  it('every in ends in place and every out starts in place', () => {
    for (const a of ANIMATIONS.filter((x) => x.kind === 'in')) expect(isNeutral({ ...NEUTRAL, ...a.at(1) }), a.id).toBe(true);
    for (const a of ANIMATIONS.filter((x) => x.kind === 'out')) expect(isNeutral({ ...NEUTRAL, ...a.at(0) }), a.id).toBe(true);
  });

  it('every loop joins up at the end of a cycle', () => {
    for (const a of ANIMATIONS.filter((x) => x.kind === 'loop')) {
      const s0 = { ...NEUTRAL, ...a.at(0) };
      const s1 = { ...NEUTRAL, ...a.at(1) };
      for (const k of ['dx', 'dy', 'scale', 'opacity'] as const) expect(near(s0[k], s1[k], 1e-6), `${a.id} ${k}`).toBe(true);
      expect(near(((s1.rotation - s0.rotation) % 360 + 360) % 360, 0, 1e-6) || near(((s1.rotation - s0.rotation) % 360 + 360) % 360, 360, 1e-6), a.id).toBe(true);
    }
  });

  it('ids are unique and text-only presets are hidden from video', () => {
    expect(new Set(ANIMATIONS.map((a) => a.id)).size).toBe(ANIMATIONS.length);
    expect(animationsFor('in', 'video').some((a) => a.id === 'type-in')).toBe(false);
    expect(animationsFor('in', 'text').some((a) => a.id === 'type-in')).toBe(true);
    expect(animationsFor('loop', 'video')).toHaveLength(0);
  });
});

describe('animAt', () => {
  const clip = () => {
    const c = createClip('video', { duration: 4 });
    return c;
  };

  it('fades in over the chosen time and leaves the middle alone', () => {
    const c = clip();
    setAnimation(c, 'in', { id: 'fade-in', duration: 1 });
    expect(animAt(c, 0).opacity).toBeCloseTo(0);
    expect(animAt(c, 0.5).opacity).toBeGreaterThan(0.5);
    expect(isNeutral(animAt(c, 2) as never)).toBe(true);
  });

  it('slides out to the left at the end', () => {
    const c = clip();
    setAnimation(c, 'out', { id: 'slide-left-out', duration: 1 });
    expect(animAt(c, 3).dx).toBeCloseTo(0);
    expect(animAt(c, 3.999).dx).toBeLessThan(-0.95);
  });

  it('shrinks in and out together when they would overlap', () => {
    const c = clip();
    setAnimation(c, 'in', { id: 'fade-in', duration: 3 });
    setAnimation(c, 'out', { id: 'fade-out', duration: 3 });
    const io = inOutSeconds(c);
    expect(io.in + io.out).toBeCloseTo(4);
    expect(io.in).toBeCloseTo(2);
  });

  it('a combo replaces in and out, and in replaces a combo', () => {
    const c = clip();
    setAnimation(c, 'in', { id: 'fade-in', duration: 1 });
    setAnimation(c, 'combo', { id: 'rock', duration: 0 });
    expect(c.anim?.in).toBeUndefined();
    expect(animAt(c, 0.5).rotation).not.toBe(0);
    setAnimation(c, 'out', { id: 'fade-out', duration: 1 });
    expect(c.anim?.combo).toBeUndefined();
    setAnimation(c, 'out', null);
    expect(c.anim).toBeUndefined();
  });

  it('loops repeat on text only', () => {
    const t = createClip('text', { duration: 4 });
    setAnimation(t, 'loop', { id: 'pulse', duration: 1 });
    expect(animAt(t, 0.25).scale).toBeCloseTo(animAt(t, 1.25).scale);
    expect(animAt(t, 0.25).scale).toBeGreaterThan(1.05);
    const v = clip();
    setAnimation(v, 'loop', { id: 'pulse', duration: 1 });
    expect(animAt(v, 0.25).scale).toBe(1);
  });

  it('typewriter reveals letters', () => {
    const t = createClip('text', { duration: 4 });
    setAnimation(t, 'in', { id: 'type-in', duration: 2 });
    expect(animAt(t, 1).reveal).toBeCloseTo(0.5);
  });

  it('splitting keeps the entrance on the left half and the exit on the right', () => {
    const p = createProject('a');
    const main = p.tracks.find((t) => t.kind === 'main')!;
    const c = createClip('image', { duration: 4 });
    c.trackId = main.id;
    p.clips.push(c);
    setAnimation(c, 'in', { id: 'fade-in', duration: 0.5 });
    setAnimation(c, 'out', { id: 'fade-out', duration: 0.5 });
    const right = splitClip(p, c.id, 2)!;
    expect(c.anim?.in?.id).toBe('fade-in');
    expect(c.anim?.out).toBeUndefined();
    expect(right.anim?.out?.id).toBe('fade-out');
    expect(right.anim?.in).toBeUndefined();
  });
});
