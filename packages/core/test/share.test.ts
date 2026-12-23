import { describe, expect, it } from 'vitest';
import { shareNote, shareType } from '../src/share';

describe('sharing exported files', () => {
  it('gives each exported file a plain type', () => {
    expect(shareType('Trip.mp4')).toBe('video/mp4');
    expect(shareType('Trip.MOV')).toBe('video/quicktime');
    expect(shareType('Trip.gif')).toBe('image/gif');
    expect(shareType('Trip cover.jpg')).toBe('image/jpeg');
    expect(shareType('Trip.flac')).toBe('audio/flac');
    expect(shareType('Trip.srt')).toBe('text/plain');
    expect(shareType('Trip.clipora')).toBe(null);
    expect(shareType('noext')).toBe(null);
  });
  it('says how a share ended', () => {
    expect(shareNote('shared', 'Trip.mp4')).toMatch(/Sent Trip.mp4/);
    expect(shareNote('cancelled', 'x')).toMatch(/cancelled/);
    expect(shareNote('blocked', 'x')).toMatch(/Save the file/);
    expect(shareNote('failed', 'Trip.mp4')).toMatch(/couldn’t take Trip.mp4/);
  });
});
