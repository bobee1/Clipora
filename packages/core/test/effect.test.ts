import { describe, expect, it } from 'vitest';
import {
  EFFECTS,
  EFFECT_CATEGORIES,
  accepts,
  addClip,
  createClip,
  createProject,
  effectAt,
  effectById,
  freeKindFor,
  gradeAt,
  isLayerKind,
  moveClip,
  visualStackAt,
} from '../src';

describe('effects', () => {
  it('has unique ids, every one in a known group', () => {
    expect(new Set(EFFECTS.map((e) => e.id)).size).toBe(EFFECTS.length);
    for (const e of EFFECTS) expect(EFFECT_CATEGORIES).toContain(e.category);
    expect(effectById('glitch')?.name).toBe('Glitch');
    expect(effectById('nope')).toBeUndefined();
  });

  it('keeps layers on effect tracks only', () => {
    for (const k of ['effect', 'filter', 'adjust'] as const) {
      expect(isLayerKind(k)).toBe(true);
      expect(freeKindFor(k)).toBe('effect');
      expect(accepts('effect', k)).toBe(true);
      expect(accepts('overlay', k)).toBe(false);
      expect(accepts('main', k)).toBe(false);
    }
    expect(accepts('effect', 'video')).toBe(false);
    expect(accepts('effect', 'text')).toBe(false);
  });

  it('puts an effect clip above the main track and keeps it off other tracks', () => {
    const p = createProject();
    const v = addClip(p, createClip('color', { duration: 10 }), { at: 0 });
    const fx = addClip(p, createClip('effect', { effect: { id: 'shake', intensity: 0.7, speed: 0.4 } }), { at: 2, toMain: false });
    const tr = p.tracks.find((t) => t.id === fx.trackId)!;
    expect(tr.kind).toBe('effect');
    expect(p.tracks.indexOf(tr)).toBeLessThan(p.tracks.findIndex((t) => t.kind === 'main'));
    expect(fx.start).toBe(2);
    expect(fx.duration).toBe(3);
    expect(moveClip(p, fx.id, 1, v.trackId)).toBe(false);
    const stack = visualStackAt(p, 3).map((c) => c.id);
    expect(stack).toEqual([v.id, fx.id]);
  });

  it('reads an effect at a moment of its clip', () => {
    const c = createClip('effect', { effect: { id: 'rgb-split', intensity: 1.5, speed: 0.2 } });
    const at = effectAt(c, 1.25)!;
    expect(at.index).toBe(EFFECTS.findIndex((e) => e.id === 'rgb-split'));
    expect(at.intensity).toBe(1);
    expect(at.speed).toBe(0.2);
    expect(at.time).toBe(1.25);
    expect(effectAt(createClip('effect', { effect: { id: 'blur', intensity: 0, speed: 0.5 } }), 0)).toBeNull();
    expect(effectAt(createClip('color', {}), 0)).toBeNull();
  });

  it('grades filter and adjustment layers like clips', () => {
    const f = createClip('filter', { filter: { id: 'noir', intensity: 0.5 } });
    expect(gradeAt(f, 0)?.intensity).toBe(0.5);
    const a = createClip('adjust', {});
    expect(gradeAt(a, 0)).toBeNull();
  });
});
