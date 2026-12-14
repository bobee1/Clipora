import { describe, expect, it } from 'vitest';
import {
  addClip,
  captionsSrt,
  captionsText,
  captionsVtt,
  coverTime,
  createClip,
  createProject,
  defaultText,
  estimateBytes,
  hasCaptions,
  recommendedBitrate,
  setCover,
  videoBitrate,
} from '../src';

function withText() {
  const p = createProject();
  addClip(p, createClip('image', { duration: 8 }), { at: 0 });
  addClip(p, createClip('text', { start: 3.25, duration: 1.5, text: defaultText('Second') }), { at: 3.25 });
  addClip(p, createClip('text', { duration: 2, text: defaultText('First\nline') }), { at: 0.5 });
  addClip(p, createClip('text', { duration: 1, text: defaultText('   ') }), { at: 6 });
  return p;
}

describe('export helpers', () => {
  it('suggests bit rates by size and level', () => {
    const r = recommendedBitrate(1920, 1080, 30);
    expect(r).toBeGreaterThan(7e6);
    expect(r).toBeLessThan(8e6);
    expect(recommendedBitrate(320, 180, 24)).toBe(2e6);
    expect(recommendedBitrate(3840, 2160, 60)).toBe(40e6);
    expect(videoBitrate('lower', 1920, 1080, 30)).toBe(Math.round(r * 0.5));
    expect(videoBitrate('higher', 1920, 1080, 30)).toBe(Math.round(r * 1.75));
    expect(videoBitrate('custom', 1920, 1080, 30, 12)).toBe(12e6);
    expect(videoBitrate('custom', 1920, 1080, 30, 500)).toBe(100e6);
    expect(estimateBytes(10, 8e6, 0)).toBeCloseTo(10.2e6, -3);
  });

  it('keeps the cover inside the video', () => {
    const p = withText();
    expect(coverTime(p)).toBe(0);
    setCover(p, 3.3333);
    expect(p.cover).toEqual({ t: 3.333 });
    setCover(p, 99);
    expect(coverTime(p)).toBeLessThan(8);
    setCover(p, null);
    expect(p.cover).toBeUndefined();
  });

  it('writes captions from text clips in time order', () => {
    const p = withText();
    expect(hasCaptions(p)).toBe(true);
    expect(captionsSrt(p)).toBe('1\n00:00:00,500 --> 00:00:02,500\nFirst\nline\n\n2\n00:00:03,250 --> 00:00:04,750\nSecond\n');
    expect(captionsVtt(p)).toContain('00:00:03.250 --> 00:00:04.750\nSecond');
    expect(captionsText(p)).toBe('First line\nSecond\n');
    expect(hasCaptions(createProject())).toBe(false);
  });
});
