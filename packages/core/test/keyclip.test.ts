import { describe, expect, it } from 'vitest';
import { copyKeys, createClip, pasteKeys, setKey, setMaskShape, valueAt, type Clip } from '../src';

function zoomClip(): Clip {
  const c = createClip('image', { mediaId: 'p', duration: 5 });
  c.transform.scale = setKey(setKey(c.transform.scale, 1, 1), 2, 1.5, 'easeOut');
  c.transform.x = setKey(c.transform.x, 2, 0.2);
  return c;
}

describe('copy and paste keyframes', () => {
  it('copies keys timed from the first one, with their easing', () => {
    const cb = copyKeys(zoomClip())!;
    expect(cb.times).toBe(2);
    expect(cb.span).toBeCloseTo(1, 9);
    expect(cb.props.scale!.map((k) => [k.t, k.v, k.ease])).toEqual([[0, 1, 'linear'], [1, 1.5, 'easeOut']]);
    expect(cb.props.x!.map((k) => k.t)).toEqual([1]);
    expect(copyKeys(createClip('image'))).toBeNull();
    expect(copyKeys(zoomClip(), [2])!.props.scale!.map((k) => k.t)).toEqual([0]);
  });

  it('pastes with the first key at the chosen time, keeps other keys and drops what falls past the end', () => {
    const cb = copyKeys(zoomClip())!;
    const d = createClip('video', { mediaId: 'v', duration: 3 });
    d.transform.scale = setKey(d.transform.scale, 0.2, 0.8);
    const r = pasteKeys(d, cb, 1.5);
    expect(r.placed).toBe(2);
    expect(d.transform.scale.keys!.map((k) => k.t)).toEqual([0.2, 1.5, 2.5]);
    expect(valueAt(d.transform.scale, 2.5)).toBeCloseTo(1.5, 9);
    const e = createClip('video', { mediaId: 'v', duration: 2 });
    const r2 = pasteKeys(e, cb, 1.5);
    expect(r2.placed).toBe(1);
    expect(r2.dropped).toBe(1);
  });

  it('skips what the clip can not use', () => {
    const src = createClip('image', { mediaId: 'p', duration: 4 });
    setMaskShape(src, 'circle');
    src.mask!.maskX = setKey(src.mask!.maskX, 1, 0.3);
    src.transform.opacity = setKey(src.transform.opacity, 1, 0.5);
    const cb = copyKeys(src)!;
    const txt = createClip('text', { duration: 4 });
    const r = pasteKeys(txt, cb, 0);
    expect(r.props).toEqual(['opacity']);
    expect(r.skipped).toEqual(['maskX']);
    expect(txt.transform.opacity.keys!.length).toBe(1);
  });
});
