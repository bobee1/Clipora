import { describe, expect, it } from 'vitest';
import {
  FILTERS,
  addClip,
  clipKeyTimes,
  createClip,
  createProject,
  filterById,
  getAnimated,
  gradeAt,
  setAdjust,
  setAnimated,
  setFilter,
  setKey,
  splitClip,
} from '../src';

const video = () => createClip('video', { name: 'v', mediaId: 'm', duration: 4 });

describe('filters and adjust', () => {
  it('has a broad, uniquely named library', () => {
    expect(FILTERS.length).toBeGreaterThanOrEqual(30);
    expect(new Set(FILTERS.map((f) => f.id)).size).toBe(FILTERS.length);
    expect(filterById('noir')?.category).toBe('Mono');
  });

  it('leaves an untouched clip alone', () => {
    expect(gradeAt(video(), 1)).toBeNull();
  });

  it('applies a filter with a default intensity and keeps the intensity when the filter changes', () => {
    const c = video();
    setFilter(c, 'vivid');
    expect(c.filter?.intensity.value).toBe(0.8);
    c.filter!.intensity = { value: 0.4 };
    setFilter(c, 'noir');
    expect(c.filter).toEqual({ id: 'noir', intensity: { value: 0.4 } });
    const g = gradeAt(c, 0)!;
    expect(g.intensity).toBe(0.4);
    expect(g.filter?.saturation).toBe(-1);
    setFilter(c, null);
    expect(c.filter).toBeUndefined();
  });

  it('stores only adjust sliders that differ from 0', () => {
    const c = video();
    setAdjust(c, 'contrast', { value: 0.3 });
    setAdjust(c, 'grain', { value: 0 });
    expect(Object.keys(c.adjust!)).toEqual(['contrast']);
    expect(gradeAt(c, 0)?.adjust.contrast).toBe(0.3);
    setAdjust(c, 'contrast', { value: 0 });
    expect(c.adjust).toBeUndefined();
  });

  it('keyframes adjust and filter intensity like any other value', () => {
    const c = video();
    setFilter(c, 'mono', 1);
    setAnimated(c, 'filter', setKey(setKey(getAnimated(c, 'filter'), 0, 0), 2, 1));
    setAnimated(c, 'exposure', setKey(setKey(getAnimated(c, 'exposure'), 0, 0), 2, 1));
    expect(gradeAt(c, 1)!.intensity).toBeCloseTo(0.5);
    expect(gradeAt(c, 1)!.adjust.exposure).toBeCloseTo(0.5);
    expect(clipKeyTimes(c)).toEqual([0, 2]);
  });

  it('does not grade text or colour clips', () => {
    const t = createClip('text', { duration: 2 });
    setAdjust(t, 'contrast', { value: 0.5 });
    expect(gradeAt(t, 0)).toBeNull();
  });

  it('splitting keeps the look on both halves and splits keyframes', () => {
    const p = createProject();
    const c = addClip(p, video(), { at: 0, toMain: true });
    setFilter(c, 'vivid', 0.6);
    setAnimated(c, 'saturation', setKey(setKey({ value: 0 }, 0, 0), 4, 1));
    const r = splitClip(p, c.id, 2)!;
    expect(r.filter?.id).toBe('vivid');
    expect(gradeAt(r, 0)!.adjust.saturation).toBeCloseTo(0.5);
    expect(gradeAt(c, 2)!.adjust.saturation).toBeCloseTo(0.5);
  });

  it('setting an intensity on a clip with no filter does nothing', () => {
    const c = video();
    setAnimated(c, 'filter', { value: 0.5 });
    expect(c.filter).toBeUndefined();
  });
});
