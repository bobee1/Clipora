import { describe, expect, it } from 'vitest';
import { AUTO_STYLES, autoCuts, planAutoEdit, type AutoItem } from '../src';

const beats = Array.from({ length: 40 }, (_, i) => 0.5 + i * 0.5); // 120 bpm
const items: AutoItem[] = [
  { mediaId: 'v1', kind: 'video', duration: 10 },
  { mediaId: 'p1', kind: 'image', duration: 0 },
  { mediaId: 'v2', kind: 'video', duration: 6 },
];

describe('auto edit', () => {
  it('cuts on every n-th beat and keeps shots long enough', () => {
    expect(autoCuts(beats, 4, 1, 0.35, 1)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]);
    expect(autoCuts(beats, 4, 2, 0.35, 1)).toEqual([0, 1, 2, 3, 4]);
    expect(autoCuts([0.1, 0.2, 0.5, 0.6, 1.2], 2, 1, 0.35, 1)).toEqual([0, 0.5, 1.2, 2]);
    expect(autoCuts([], 3, 1, 0.35, 1)).toEqual([0, 1, 2, 3]);
  });

  it('fills the length with shots in turn, back to back', () => {
    const plan = planAutoEdit(items, { style: 'smooth', beats, length: 8 });
    expect(plan.length).toBe(8);
    expect(plan.map((p) => p.mediaId).slice(0, 4)).toEqual(['v1', 'p1', 'v2', 'v1']);
    let t = 0;
    for (const p of plan) {
      expect(p.start).toBeCloseTo(t);
      t += p.duration;
    }
    expect(t).toBeCloseTo(8);
  });

  it('takes different parts of a video for each of its shots', () => {
    const plan = planAutoEdit(items, { style: 'smooth', beats, length: 12 });
    const v1 = plan.filter((p) => p.mediaId === 'v1');
    expect(v1.length).toBe(4);
    for (let i = 1; i < v1.length; i++) expect(v1[i - 1]!.inPoint).toBeLessThan(v1[i]!.inPoint);
    for (const p of plan) if (p.kind === 'video') expect(p.inPoint + p.duration * p.speed).toBeLessThanOrEqual(p.mediaId === 'v1' ? 10 : 6);
  });

  it('slows a short video to fill its shot', () => {
    const plan = planAutoEdit([{ mediaId: 's', kind: 'video', duration: 1.5 }], { style: 'story', beats, length: 4 });
    expect(plan[0]!.duration).toBeCloseTo(2);
    expect(plan[0]!.speed).toBeCloseTo(0.75);
  });

  it('dresses the shots in the style', () => {
    const smooth = planAutoEdit(items, { style: 'smooth', beats, length: 6 });
    expect(smooth.slice(0, -1).every((p) => p.transition?.id === 'mix')).toBe(true);
    expect(smooth[smooth.length - 1]!.transition).toBeUndefined();
    expect(smooth.every((p) => p.anim?.combo?.id === 'ken-burns')).toBe(true);
    const punchy = planAutoEdit(items, { style: 'punchy', beats, length: 3 });
    expect(punchy.every((p) => !p.transition)).toBe(true);
    expect(punchy[0]!.anim?.in?.id).toBe('zoom-in');
    expect(punchy[1]!.anim?.combo?.id).toBe('zoom-in-out-combo');
    expect(AUTO_STYLES.map((s) => s.id)).toEqual(['punchy', 'smooth', 'story', 'flash']);
  });

  it('lets a picked cut rate win over the style', () => {
    const beats = Array.from({ length: 40 }, (_, i) => i * 0.5);
    const items = [{ mediaId: 'p', kind: 'image' as const, duration: 4 }];
    const story = planAutoEdit(items, { style: 'story', beats, length: 12 });
    const twos = planAutoEdit(items, { style: 'story', beats, length: 12, every: 2 });
    expect(story.length).toBe(6);
    expect(twos.length).toBe(12);
  });
});
