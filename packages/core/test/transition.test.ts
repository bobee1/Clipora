import { describe, expect, it } from 'vitest';
import {
  TRANSITIONS,
  addClip,
  createClip,
  createProject,
  deleteClips,
  nextOnMain,
  setTransition,
  setTransitionOnAll,
  splitClip,
  transitionAt,
  transitionSpans,
  visibleAt,
  visualStackAt,
} from '../src';

function setup() {
  const p = createProject();
  const a = addClip(p, createClip('video', { mediaId: 'm1', duration: 4 }), { at: 0 });
  const b = addClip(p, createClip('image', { mediaId: 'm2', duration: 2 }), { at: 99 });
  const c = addClip(p, createClip('video', { mediaId: 'm3', duration: 5 }), { at: 99 });
  return { p, a, b, c };
}

describe('transitions', () => {
  it('offers at least 15, with unique ids', () => {
    expect(TRANSITIONS.length).toBeGreaterThanOrEqual(15);
    expect(new Set(TRANSITIONS.map((t) => t.id)).size).toBe(TRANSITIONS.length);
  });

  it('sits centred on the cut without changing clip times', () => {
    const { p, a, b } = setup();
    setTransition(a, { id: 'mix', duration: 1 });
    const [s] = transitionSpans(p);
    expect(s).toMatchObject({ id: 'mix', cut: 4, start: 3.5, end: 4.5, duration: 1 });
    expect(b.start).toBe(4);
    expect(transitionAt(p, 3.6)?.b.id).toBe(b.id);
    expect(transitionAt(p, 4.6)).toBeUndefined();
  });

  it('makes both clips visible across the cut', () => {
    const { p, a, b } = setup();
    setTransition(a, { id: 'mix', duration: 1 });
    expect(visibleAt(p, b, 3.7)).toBe(true);
    expect(visibleAt(p, a, 4.3)).toBe(true);
    expect(visibleAt(p, a, 4.6)).toBe(false);
    expect(visualStackAt(p, 3.7).map((x) => x.id)).toEqual([a.id]);
  });

  it('fits the length to the shorter clip', () => {
    const { p, a } = setup();
    setTransition(a, { id: 'wipe-left', duration: 3 });
    expect(transitionSpans(p)[0]!.duration).toBe(2);
  });

  it('only plays where the next clip touches', () => {
    const { p, a, b } = setup();
    expect(nextOnMain(p, a)?.id).toBe(b.id);
    setTransition(a, { id: 'mix', duration: 0.5 });
    deleteClips(p, [b.id]);
    // The main track closes the gap, so the transition now leads into the third clip.
    const spans = transitionSpans(p);
    expect(spans).toHaveLength(1);
    expect(spans[0]!.a.id).toBe(a.id);
  });

  it('apply to all covers every cut', () => {
    const { p } = setup();
    expect(setTransitionOnAll(p, { id: 'black', duration: 0.6 })).toBe(2);
    expect(transitionSpans(p).map((s) => s.id)).toEqual(['black', 'black']);
    setTransitionOnAll(p, null);
    expect(transitionSpans(p)).toHaveLength(0);
  });

  it('splitting a clip moves its transition to the right half', () => {
    const { p, a } = setup();
    setTransition(a, { id: 'mix', duration: 0.5 });
    const right = splitClip(p, a.id, 2)!;
    expect(a.transition).toBeUndefined();
    expect(right.transition?.id).toBe('mix');
    expect(transitionSpans(p)[0]!.a.id).toBe(right.id);
  });

  it('ignores unknown ids', () => {
    const { p, a } = setup();
    setTransition(a, { id: 'nope', duration: 0.5 });
    expect(transitionSpans(p)).toHaveLength(0);
  });
});
