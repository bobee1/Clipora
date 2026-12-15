import { describe, expect, it } from 'vitest';
import {
  addClip,
  applyLayout,
  createClip,
  createProject,
  fillSlots,
  finishTemplate,
  instantiateTemplate,
  markSlots,
  mediaIdsOf,
  replaceMedia,
  templateSlots,
  type Clip,
  type Project,
} from '../src';

const sizes: Record<string, { w: number; h: number }> = {
  ph1: { w: 1920, h: 1080 },
  ph2: { w: 1920, h: 1080 },
  ph3: { w: 1920, h: 1080 },
  tall: { w: 1080, h: 1920 },
  short: { w: 1280, h: 720 },
};
const sizeOf = (id: string) => sizes[id] ?? null;

function tpl(): Project {
  const p = createProject('t', '16:9');
  addClip(p, createClip('video', { duration: 3, mediaId: 'ph1' }), { at: 0 });
  addClip(p, createClip('image', { duration: 2, mediaId: 'ph2' }), { at: 3 });
  addClip(p, createClip('image', { duration: 1, mediaId: 'ph3' }), { at: 1, toMain: false });
  addClip(p, createClip('text', { duration: 2, text: undefined }), { at: 0, toMain: false });
  return p;
}

describe('templates', () => {
  it('numbers video and photo clips by time, and skips text', () => {
    const p = tpl();
    expect(markSlots(p, 'Recap')).toBe(3);
    const s = templateSlots(p);
    expect(s.map((x) => x.start)).toEqual([0, 1, 3]);
    expect(s.map((x) => x.n)).toEqual([1, 2, 3]);
    expect(p.template).toEqual({ name: 'Recap' });
    expect(p.clips.find((c) => c.kind === 'text')!.slot).toBeUndefined();
  });

  it('makes a copy with new ids and keeps layouts grouped', () => {
    const p = createProject('t', '16:9');
    const a = createClip('image', { duration: 3, mediaId: 'ph1' });
    const b = createClip('image', { duration: 3, mediaId: 'ph2' });
    addClip(p, a, { at: 0 });
    addClip(p, b, { at: 0, toMain: false });
    applyLayout(p, 'cols2', [a.id, b.id], { gap: 0.02, round: 0, fit: 'fill' }, sizeOf);
    markSlots(p, 'Split');
    const q = instantiateTemplate(p, 'Mine');
    expect(q.id).not.toBe(p.id);
    expect(q.name).toBe('Mine');
    expect(q.clips.map((c) => c.id)).not.toContain(a.id);
    expect(q.clips[0]!.layout!.group).toBe(q.clips[1]!.layout!.group);
    expect(q.clips[0]!.layout!.group).not.toBe(a.layout!.group);
    expect(p.clips[0]!.id).toBe(a.id);
  });

  it('replaces media and keeps timing and effects', () => {
    const p = tpl();
    markSlots(p, 'Recap');
    const c = p.clips.find((x) => x.slot === 1)!;
    c.filter = { id: 'warm', intensity: { value: 0.7 } } as Clip['filter'];
    c.inPoint = 1;
    c.beats = [0.5];
    expect(replaceMedia(p, c.id, { id: 'tall', kind: 'image', duration: 0, w: 1080, h: 1920, name: 'Me' }, sizeOf)).toBe(true);
    expect(c.mediaId).toBe('tall');
    expect(c.kind).toBe('image');
    expect(c.name).toBe('Me');
    expect(c.start).toBe(0);
    expect(c.duration).toBe(3);
    expect(c.inPoint).toBe(0);
    expect(c.beats).toBeUndefined();
    expect(c.filter!.id).toBe('warm');
    expect(c.slotFilled).toBe(true);
    expect(templateSlots(p)[0]!.filled).toBe(true);
  });

  it('slows a short video so it fills the slot', () => {
    const p = tpl();
    markSlots(p, 'Recap');
    const c = p.clips.find((x) => x.slot === 1)!;
    replaceMedia(p, c.id, { id: 'short', kind: 'video', duration: 1.5, w: 1280, h: 720 }, sizeOf);
    expect(c.speed).toBeCloseTo(0.5, 5);
    replaceMedia(p, c.id, { id: 'short', kind: 'video', duration: 10, w: 1280, h: 720 }, sizeOf);
    expect(c.speed).toBeCloseTo(0.5, 5);
  });

  it('keeps a crop shape on the new picture', () => {
    const p = tpl();
    markSlots(p, 'Recap');
    const c = p.clips.find((x) => x.slot === 1)!;
    c.crop = { x: 0.21875, y: 0, w: 0.5625, h: 1, ratio: '1:1' }; // a square out of 1920x1080
    replaceMedia(p, c.id, { id: 'tall', kind: 'image', duration: 0, w: 1080, h: 1920 }, sizeOf);
    expect((c.crop!.w * 1080) / (c.crop!.h * 1920)).toBeCloseTo(1, 4);
    expect(c.crop!.ratio).toBe('1:1');
  });

  it('fills open slots in order and then finishes', () => {
    const p = tpl();
    markSlots(p, 'Recap');
    const n = fillSlots(
      p,
      [
        { id: 'tall', kind: 'image', duration: 0, w: 1080, h: 1920 },
        { id: 'short', kind: 'video', duration: 9, w: 1280, h: 720 },
      ],
      sizeOf,
    );
    expect(n).toBe(2);
    expect(templateSlots(p).map((s) => s.filled)).toEqual([true, true, false]);
    expect(mediaIdsOf(p).sort()).toEqual(['ph2', 'short', 'tall']);
    expect(finishTemplate(p)).toBe(true);
    expect(p.template).toBeUndefined();
    expect(p.clips.some((c) => c.slot)).toBe(false);
  });
});
