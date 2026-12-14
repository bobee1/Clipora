import { describe, expect, it } from 'vitest';
import { accepts, addClip, animAt, animationsFor, createClip, createProject, freeKindFor, migrate, splitClip } from '../src';

describe('sticker clips', () => {
  it('are made with their sticker and a 3 second length', () => {
    const c = createClip('sticker', { name: 'Heart', sticker: { id: 'heart' } });
    expect(c.kind).toBe('sticker');
    expect(c.sticker).toEqual({ id: 'heart' });
    expect(c.duration).toBe(3);
    // Each clip has its own copy.
    const init = { id: 'star' };
    const d = createClip('sticker', { sticker: init });
    d.sticker!.color = '#000000';
    expect(init).toEqual({ id: 'star' });
  });

  it('go on overlay tracks, never the main or audio track', () => {
    expect(accepts('main', 'sticker')).toBe(false);
    expect(accepts('audio', 'sticker')).toBe(false);
    expect(accepts('overlay', 'sticker')).toBe(true);
    expect(freeKindFor('sticker')).toBe('overlay');
    const p = createProject();
    const c = addClip(p, createClip('sticker', { sticker: { id: 'smile' } }), { at: 2, toMain: false });
    expect(p.tracks.find((t) => t.id === c.trackId)?.kind).toBe('overlay');
    expect(c.start).toBe(2);
  });

  it('keep their sticker and settings when split, and survive a save', () => {
    const p = createProject();
    const c = addClip(p, createClip('sticker', { sticker: { id: 'balloon', motionSpeed: 2, color: '#123456' } }), { at: 0, toMain: false });
    const right = splitClip(p, c.id, 1.5);
    expect(right?.sticker).toEqual({ id: 'balloon', motionSpeed: 2, color: '#123456' });
    right!.sticker!.id = 'heart';
    expect(c.sticker!.id).toBe('balloon');
    const back = migrate(JSON.parse(JSON.stringify(p)));
    expect(back.clips.filter((x) => x.kind === 'sticker').map((x) => x.sticker!.id).sort()).toEqual(['balloon', 'heart']);
  });

  it('can loop like text, but get no letter-by-letter animations', () => {
    const loops = animationsFor('loop', 'sticker');
    expect(loops.length).toBeGreaterThan(4);
    expect(animationsFor('loop', 'image')).toHaveLength(0);
    expect(animationsFor('in', 'sticker').some((a) => a.id === 'type-in')).toBe(false);
    const c = createClip('sticker', { sticker: { id: 'star' } });
    c.anim = { loop: { id: 'spin-loop', duration: 1 } };
    expect(animAt(c, 0.25).rotation).toBeCloseTo(90, 5);
  });
});
