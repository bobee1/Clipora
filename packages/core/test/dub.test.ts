import { describe, expect, it } from 'vitest';
import { addClip, createClip, createProject, dubCaptionCues, dubClips, dubSlots, dubSpeed, placeDub, removeDub, DUB_LOWER, type Project } from '../src';

function setup(): { p: Project; id: string } {
  const p = createProject('t');
  const c = createClip('video', { name: 'v', mediaId: 'm', duration: 12 });
  addClip(p, c, { at: 0 });
  return { p, id: c.id };
}
const pieces = [
  { text: 'Hello there.', at: 1, until: 3, mediaId: 'a', duration: 1.5 },
  { text: 'This line runs long.', at: 3, until: 5, mediaId: 'b', duration: 3 },
  { text: 'Short.', at: 5.5, until: 8, mediaId: 'c', duration: 0.8 },
];

describe('dub into English', () => {
  it('speeds a line up only as far as it needs, and no further than 1.35x', () => {
    expect(dubSpeed(1, 2)).toBe(1);
    expect(dubSpeed(2.4, 2)).toBeCloseTo(1.2);
    expect(dubSpeed(5, 2)).toBe(1.35);
    expect(dubSpeed(0, 2)).toBe(1);
  });
  it('gives each line until the next starts', () => {
    const s = dubSlots([{ start: 4, text: 'b' }, { start: 1, text: 'a\nmore' }, { start: 6, text: ' ' }], 9);
    expect(s).toEqual([{ text: 'a more', at: 1, until: 4 }, { text: 'b', at: 4, until: 9 }]);
  });
  it('places the lines on one new audio track and lowers the original', () => {
    const { p, id } = setup();
    const made = placeDub(p, id, pieces, { lang: 'es', voice: 'F1', original: 'lower' });
    expect(made.length).toBe(3);
    const lines = dubClips(p, id);
    expect(new Set(lines.map((c) => c.trackId)).size).toBe(1);
    expect(p.tracks.find((t) => t.id === lines[0]!.trackId)?.kind).toBe('audio');
    expect(lines[0]!.start).toBe(1);
    expect(lines[0]!.speed).toBe(1);
    // The long line is sped up to fit before the next.
    expect(lines[1]!.start).toBe(3);
    expect(lines[1]!.speed).toBe(1.35);
    expect(lines[1]!.start + lines[1]!.duration).toBeLessThanOrEqual(5.25);
    // The next starts when it was said, or after the line before it ends.
    expect(lines[2]!.start).toBeCloseTo(Math.max(5.5, lines[1]!.start + lines[1]!.duration), 3);
    const src = p.clips.find((c) => c.id === id)!;
    expect(src.volume.value).toBeCloseTo(DUB_LOWER);
    expect(src.dub).toMatchObject({ lang: 'es', voice: 'F1', original: 'lower', lines: 3 });
  });
  it('mutes or keeps the original', () => {
    const a = setup();
    placeDub(a.p, a.id, pieces, { lang: 'es', voice: 'F1', original: 'mute' });
    expect(a.p.clips.find((c) => c.id === a.id)!.volume.value).toBe(0);
    const b = setup();
    placeDub(b.p, b.id, pieces, { lang: 'es', voice: 'F1', original: 'keep' });
    expect(b.p.clips.find((c) => c.id === b.id)!.volume.value).toBe(1);
  });
  it('comes off in one go, putting the sound back', () => {
    const { p, id } = setup();
    const tracks = p.tracks.length;
    placeDub(p, id, pieces, { lang: 'es', voice: 'F1', original: 'lower' });
    // Captions marked as the dub's go too.
    const cap = createClip('text', { name: 'c', text: { content: 'x' } as never, duration: 1 });
    cap.caption = { group: 'g1', source: 'auto' };
    addClip(p, cap, { at: 1, toMain: false });
    p.clips.find((c) => c.id === id)!.dub!.captions = 'g1';
    expect(removeDub(p, id)).toBe(true);
    expect(dubClips(p, id).length).toBe(0);
    expect(p.clips.some((c) => c.caption?.group === 'g1')).toBe(false);
    expect(p.clips.find((c) => c.id === id)!.volume.value).toBe(1);
    expect(p.clips.find((c) => c.id === id)!.dub).toBeUndefined();
    expect(p.tracks.length).toBe(tracks);
    expect(removeDub(p, id)).toBe(false);
  });
  it('replaces an earlier dub when dubbed again', () => {
    const { p, id } = setup();
    placeDub(p, id, pieces, { lang: 'es', voice: 'F1', original: 'lower' });
    placeDub(p, id, pieces.slice(0, 1), { lang: 'es', voice: 'M1', original: 'lower' });
    expect(dubClips(p, id).length).toBe(1);
    // Lowered once, from the sound as it was before any dub.
    expect(p.clips.find((c) => c.id === id)!.volume.value).toBeCloseTo(DUB_LOWER);
  });
});

describe('dub captions', () => {
  it('cut a long line into short pieces timed across its speech', () => {
    const cues = dubCaptionCues([{ text: 'This is a long English line that will not fit on one caption at all', start: 2, end: 6 }], 30);
    expect(cues.length).toBe(3);
    expect(cues.every((c) => c.text.length <= 30)).toBe(true);
    expect(cues[0]!.start).toBe(2);
    expect(cues[2]!.end).toBeCloseTo(6);
    expect(cues.map((c) => c.text).join(' ')).toBe('This is a long English line that will not fit on one caption at all');
    for (let i = 1; i < cues.length; i++) expect(cues[i]!.start).toBeCloseTo(cues[i - 1]!.end);
  });
});
