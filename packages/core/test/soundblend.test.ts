import { describe, expect, it } from 'vitest';
import { addClip, createClip, createProject, soundBlend, soundOverlap, transitionSpans, type Project } from '../src';

function proj(): Project {
  const p = createProject('s', '16:9');
  addClip(p, createClip('video', { duration: 4, mediaId: 'a' }), { at: 0 });
  addClip(p, createClip('video', { duration: 4, mediaId: 'b', inPoint: 2 }), { at: 4 });
  addClip(p, createClip('video', { duration: 4, mediaId: 'c' }), { at: 8 });
  p.clips[0]!.transition = { id: 'mix', duration: 1 };
  return p;
}
const room = (n: number) => () => ({ before: n, after: n });

describe('sound across transitions', () => {
  it('cross-fades at equal power over the overlap when the files have room', () => {
    const p = proj();
    const [a, b, c] = p.clips;
    const s = transitionSpans(p)[0]!;
    expect(soundOverlap(s, room(5))).toEqual({ from: 3.5, to: 4.5 });
    const ga = soundBlend(p, a!, room(5))!;
    const gb = soundBlend(p, b!, room(5))!;
    expect([ga.before, ga.after, gb.before, gb.after]).toEqual([0, 0.5, 0.5, 0]);
    expect(ga.gain(3)).toBe(1);
    expect(gb.gain(3.5)).toBeCloseTo(0, 9);
    for (const t of [3.6, 4, 4.3]) expect(ga.gain(t) ** 2 + gb.gain(t) ** 2).toBeCloseTo(1, 9);
    expect(ga.gain(4.5)).toBeCloseTo(0, 9);
    expect(gb.gain(5)).toBe(1);
    expect(soundBlend(p, c!, room(5))).toBeNull();
  });

  it('uses only the room the files have, and dips without any', () => {
    const p = proj();
    const [a, b] = p.clips;
    const s = transitionSpans(p)[0]!;
    const roomOf = (x: typeof a) => (x!.id === a!.id ? { before: 0, after: 0.2 } : { before: 0, after: 9 });
    expect(soundOverlap(s, roomOf)).toEqual({ from: 4, to: 4.2 });
    expect(soundBlend(p, b!, roomOf)!.before).toBe(0);
    const ga = soundBlend(p, a!, room(0))!;
    const gb = soundBlend(p, b!, room(0))!;
    expect([ga.after, gb.before]).toEqual([0, 0]);
    expect(ga.gain(3.75)).toBeCloseTo(0.5, 9);
    expect(ga.gain(4)).toBe(0);
    expect(gb.gain(4)).toBe(0);
    expect(gb.gain(4.25)).toBeCloseTo(0.5, 9);
  });
});
