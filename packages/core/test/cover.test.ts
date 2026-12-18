import { describe, expect, it } from 'vitest';
import { addClip, coverIsDesigned, coverScene, coverTime, createClip, createProject, setCover, setCoverFirst, setCoverPicture, setCoverTitle, valueAt } from '../src';

function project() {
  const p = createProject('Trip', '9:16');
  addClip(p, createClip('video', { mediaId: 'v1', duration: 8 }), { at: 0 });
  addClip(p, createClip('video', { mediaId: 'v2', duration: 4 }), { at: 8 });
  return p;
}

describe('cover', () => {
  it('keeps the frame, picture, title and first-frame choice apart, and drops a plain cover', () => {
    const p = project();
    setCover(p, 3);
    setCoverTitle(p, { text: 'Summer trip', look: 'sunset' });
    setCoverFirst(p, true);
    expect(p.cover).toMatchObject({ t: 3, first: true, title: { text: 'Summer trip', look: 'sunset', font: 'Inter', size: 150, y: 0.5 } });
    setCoverPicture(p, 'pic');
    expect(p.cover?.mediaId).toBe('pic');
    expect(coverIsDesigned(p)).toBe(true);
    // choosing a frame again lets the picture go, and keeps the title
    setCover(p, 5);
    expect(p.cover?.mediaId).toBeUndefined();
    expect(p.cover?.title?.text).toBe('Summer trip');
    setCoverTitle(p, { size: 9999, y: -1 });
    expect(p.cover?.title).toMatchObject({ size: 320, y: 0.08 });
    setCoverTitle(p, { text: '   ' });
    expect(p.cover?.title).toBeUndefined();
    setCoverFirst(p, false);
    setCover(p, null);
    expect(p.cover).toBeUndefined();
    expect(coverIsDesigned(p)).toBe(false);
  });

  it('draws a frame of the video with the title on its own track on top', () => {
    const p = project();
    setCover(p, 9.5);
    setCoverTitle(p, { text: 'Day 1', y: 0.8, look: 'gold' });
    const s = coverScene(p, () => undefined);
    expect(s.t).toBe(coverTime(p));
    expect(s.project.clips.length).toBe(3);
    const title = s.project.clips.find((c) => c.kind === 'text')!;
    expect(s.project.tracks[0]!.id).toBe(title.trackId);
    expect(title.start).toBeLessThanOrEqual(s.t);
    expect(title.start + title.duration).toBeGreaterThan(s.t);
    expect(title.text?.content).toBe('Day 1');
    expect(title.text?.wordArt?.id).toBe('gold');
    expect(valueAt(title.transform.y, 0)).toBeCloseTo(0.3, 6);
    // the project itself is untouched
    expect(p.clips.length).toBe(2);
    expect(p.tracks.length).toBe(s.project.tracks.length - 1);
  });

  it('fills the frame with the user\'s picture', () => {
    const p = project();
    setCover(p, 4);
    setCoverPicture(p, 'pic');
    const s = coverScene(p, (id) => (id === 'pic' ? { w: 1920, h: 1080 } : undefined));
    expect(s.t).toBe(0);
    expect(s.project.clips.length).toBe(1);
    const c = s.project.clips[0]!;
    expect(c.kind).toBe('image');
    expect(c.mediaId).toBe('pic');
    // a wide picture in a tall frame is scaled up to cover it
    expect(valueAt(c.transform.scale, 0)).toBeCloseTo((1920 / 1080) * (1920 / 1080), 3);
    // a picture that can't be found falls back to the video frame
    expect(coverScene(p, () => undefined).project.clips.length).toBe(2);
  });
});
