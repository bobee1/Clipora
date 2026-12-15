import { describe, expect, it } from 'vitest';
import { clearReframe, coverScale, createClip, createProject, reframeClip, setRatio, simplifyKeys, smoothPath, valueAt } from '../src';

describe('auto reframe', () => {
  it('fills a tall canvas with a wide picture', () => {
    const p = createProject('t', '9:16');
    expect(coverScale(p, {}, 1920, 1080)).toBeCloseTo((1920 / 1080) * (1920 / 1080), 3);
    expect(coverScale(p, {}, 1080, 1920)).toBeCloseTo(1, 5);
  });

  it('keeps a moving subject in the middle, within the picture', () => {
    const p = createProject('t', '16:9');
    setRatio(p, '9:16');
    const c = createClip('video', { duration: 4, mediaId: 'a' });
    const samples = Array.from({ length: 21 }, (_, i) => ({ t: i * 0.2, x: 0.3 + (0.4 * i) / 20, y: 0.5 }));
    expect(reframeClip(p, c, samples, 1920, 1080, 'fast')).toBe(true);
    const s = valueAt(c.transform.scale, 0);
    const boxW = 1920 * Math.min(1080 / 1920, 1920 / 1080) * s;
    // where the subject lands on the canvas, as a share of its width
    const at = (t: number, sx: number) => 0.5 + valueAt(c.transform.x, t) + ((sx - 0.5) * boxW) / 1080;
    expect(Math.abs(at(2, 0.5) - 0.5)).toBeLessThan(0.03);
    expect(c.transform.x.keys!.length).toBeGreaterThan(1);
    expect(valueAt(c.transform.y, 1)).toBeCloseTo(0, 5);
    // a subject at the very edge can't be centred: the picture still covers the canvas
    const edge = createClip('video', { duration: 2, mediaId: 'a' });
    reframeClip(p, edge, [{ t: 0, x: 0, y: 0.5 }], 1920, 1080, 'normal');
    const room = (boxW - 1080) / 2 / 1080;
    expect(valueAt(edge.transform.x, 0)).toBeCloseTo(room, 4);
    expect(edge.reframe).toEqual({ speed: 'normal' });
  });

  it('follows faster with a faster speed', () => {
    const jump = [0, 0.5, 1, 1.5, 2].map((t) => ({ t, x: t < 1 ? 0.2 : 0.8, y: 0.5 }));
    const slow = smoothPath(jump, 'slow');
    const fast = smoothPath(jump, 'fast');
    expect(Math.abs(fast[4]!.x - 0.8)).toBeLessThan(Math.abs(slow[4]!.x - 0.8));
    expect(Math.abs(fast[0]!.x - 0.2)).toBeLessThan(Math.abs(slow[0]!.x - 0.2));
  });

  it('simplifies straight runs and clears back to fit', () => {
    const keys = [0, 1, 2, 3].map((t) => ({ t, v: t * 0.1, ease: 'linear' as const }));
    expect(simplifyKeys(keys, 0.001)).toHaveLength(2);
    const p = createProject('t', '1:1');
    const c = createClip('image', { duration: 3, mediaId: 'a' });
    reframeClip(p, c, [{ t: 0, x: 0.3, y: 0.5 }], 1600, 900, 'normal');
    expect(c.transform.x.keys).toBeUndefined();
    expect(valueAt(c.transform.scale, 0)).toBeCloseTo(16 / 9, 4);
    expect(clearReframe(c)).toBe(true);
    expect(valueAt(c.transform.scale, 0)).toBe(1);
    expect(c.reframe).toBeUndefined();
    expect(clearReframe(c)).toBe(false);
  });
});
