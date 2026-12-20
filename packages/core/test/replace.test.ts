import { describe, expect, it } from 'vitest';
import { addClip, canReplaceWith, createClip, createProject, replaceClip, replaceable, setKey, sourceSpan, tooShort, type Project } from '../src';

const sizes: Record<string, { w: number; h: number }> = { a: { w: 1920, h: 1080 }, b: { w: 1280, h: 720 }, tall: { w: 1080, h: 1920 } };
const sizeOf = (id: string) => sizes[id] ?? null;

function proj(): Project {
  const p = createProject('r', '16:9');
  addClip(p, createClip('video', { duration: 4, mediaId: 'a' }), { at: 0 });
  addClip(p, createClip('video', { duration: 3, mediaId: 'a' }), { at: 4 });
  addClip(p, createClip('audio', { duration: 5, mediaId: 's' }), { at: 0, toMain: false });
  return p;
}

describe('replace clip', () => {
  it('keeps place, length, speed and keyframes, and starts where asked inside the new file', () => {
    const p = proj();
    const c = p.clips[0]!;
    c.speed = 2;
    c.duration = 2;
    c.transform.scale = setKey(c.transform.scale, 1, 1.5);
    c.filter = { id: 'warm', intensity: 0.5 } as never;
    c.beats = [1];
    expect(sourceSpan(c)).toBeCloseTo(4, 9);
    const r = replaceClip(p, c.id, { id: 'b', kind: 'video', duration: 20, w: 1280, h: 720, name: 'New' }, sizeOf, { from: 10 })!;
    expect(r.dropped).toEqual(['beats']);
    expect(c.mediaId).toBe('b');
    expect(c.name).toBe('New');
    expect([c.start, c.duration, c.speed, c.inPoint]).toEqual([0, 2, 2, 10]);
    expect(c.transform.scale.keys!.length).toBe(1);
    expect(c.filter).toBeTruthy();
    // A start too near the end is pulled back so the clip still fits.
    replaceClip(p, c.id, { id: 'a', kind: 'video', duration: 6, w: 1920, h: 1080 }, sizeOf, { from: 5 });
    expect(c.inPoint).toBeCloseTo(2, 9);
  });

  it('slows a short file to fill the clip, or shortens the clip and closes the gap on the main track', () => {
    const p = proj();
    const [c, d] = p.clips;
    expect(tooShort(c!, { kind: 'video', duration: 2 })).toBe(true);
    const r = replaceClip(p, c!.id, { id: 'b', kind: 'video', duration: 2, w: 1280, h: 720 }, sizeOf)!;
    expect(r.slowedTo).toBeCloseTo(0.5, 9);
    expect(c!.duration).toBe(4);
    const q = proj();
    const r2 = replaceClip(q, q.clips[0]!.id, { id: 'b', kind: 'video', duration: 2, w: 1280, h: 720 }, sizeOf, { fit: 'shorten' })!;
    expect(r2.shortenedTo).toBeCloseTo(2, 9);
    expect(q.clips[0]!.speed).toBe(1);
    expect(q.clips.find((x) => x.id === q.clips[1]!.id)!.start).toBeCloseTo(2, 9);
    expect(d!.start).toBe(4);
  });

  it('matches kinds, keeps sound edits, drops what came from the old file', () => {
    const p = proj();
    const v = p.clips[0]!;
    const s = p.clips[2]!;
    expect(replaceable(s) && canReplaceWith(s, 'audio') && !canReplaceWith(s, 'video') && !canReplaceWith(v, 'audio')).toBe(true);
    expect(replaceClip(p, v.id, { id: 's2', kind: 'audio', duration: 9, w: 0, h: 0 }, sizeOf)).toBeNull();
    s.fadeIn = 1;
    s.volume = setKey(s.volume, 2, 0.5);
    s.vocals = { keep: 'voice', voice: 'x', music: 'y' };
    const r = replaceClip(p, s.id, { id: 's2', kind: 'audio', duration: 30, w: 0, h: 0 }, sizeOf, { from: 3 })!;
    expect([s.mediaId, s.inPoint, s.fadeIn, s.volume.keys!.length]).toEqual(['s2', 3, 1, 1]);
    expect(r.dropped).toEqual(['voice parts']);
    expect(s.vocals).toBeUndefined();
    // Video to photo: speed goes back to 1, crop keeps its shape on the new picture.
    v.speed = 1.5;
    v.duration = 2;
    v.crop = { x: 0.25, y: 0, w: 0.5, h: 1 };
    v.processed = { mediaId: 'a', inPoint: 0, from: 0, to: 3, fps: 60 };
    v.smooth = 'optical' as never;
    p.clips.push(createClip('text', { duration: 2, track: { to: v.id, scale: false, from: 0, until: 2 } } as never));
    p.clips[p.clips.length - 1]!.track = { to: v.id, scale: false, from: 0, until: 2 };
    const r3 = replaceClip(p, v.id, { id: 'tall', kind: 'image', duration: 0, w: 1080, h: 1920 }, sizeOf)!;
    expect([v.kind, v.speed, v.inPoint, v.processed]).toEqual(['image', 1, 0, undefined]);
    expect((v.crop!.w * 1080) / (v.crop!.h * 1920)).toBeCloseTo((0.5 * 1920) / 1080, 6);
    expect(r3.trackedOn).toBe(1);
    expect(r3.reprocess).toBe(false);
  });
});
