import { describe, expect, it } from 'vitest';
import { addClip, createClip, createProject, setVocals, splitVoiceAndMusic } from '../src';

const parts = { voice: 'mv', music: 'mm' };

function withVideo() {
  const p = createProject();
  const v = addClip(p, createClip('video', { mediaId: 'm1', duration: 8, inPoint: 1, name: 'Talk' }), { at: 2 });
  return { p, v };
}

describe('vocal isolation', () => {
  it('sets, switches and clears which part a clip plays', () => {
    const { p, v } = withVideo();
    expect(setVocals(p, v.id, 'voice')).toBe(false);
    expect(setVocals(p, v.id, 'voice', parts)).toBe(true);
    expect(p.clips[0]!.vocals).toEqual({ keep: 'voice', voice: 'mv', music: 'mm' });
    expect(setVocals(p, v.id, 'music')).toBe(true);
    expect(p.clips[0]!.vocals!.keep).toBe('music');
    expect(setVocals(p, v.id, null)).toBe(true);
    expect(p.clips[0]!.vocals).toBeUndefined();
    expect(setVocals(p, v.id, null)).toBe(false);
  });
  it('splits a video clip into a voice clip and a music clip on audio tracks under it, lined up', () => {
    const { p, v } = withVideo();
    const [voice, music] = splitVoiceAndMusic(p, v.id, parts)!;
    expect(p.clips.find((c) => c.id === v.id)!.muted).toBe(true);
    for (const c of [voice, music]) {
      expect(c.kind).toBe('audio');
      expect([c.start, c.duration, c.inPoint, c.mediaId]).toEqual([v.start, 8, 1, 'm1']);
    }
    expect([voice.vocals!.keep, music.vocals!.keep]).toEqual(['voice', 'music']);
    expect([voice.name, music.name]).toEqual(['Talk (voice)', 'Talk (music)']);
    const order = p.tracks.map((t) => t.id);
    const main = p.tracks.findIndex((t) => t.kind === 'main');
    expect(order.indexOf(voice.trackId)).toBe(main + 1);
    expect(order.indexOf(music.trackId)).toBe(main + 2);
    expect(splitVoiceAndMusic(p, v.id, parts)).toBeNull();
  });
  it('splits an audio clip in place, adding the music under it', () => {
    const p = createProject();
    const a = addClip(p, createClip('audio', { mediaId: 'm2', duration: 5, name: 'Song' }), { at: 0 });
    const [voice, music] = splitVoiceAndMusic(p, a.id, parts)!;
    expect(voice.id).toBe(a.id);
    expect(music.trackId).not.toBe(voice.trackId);
    expect([voice.name, music.name]).toEqual(['Song (voice)', 'Song (music)']);
    expect(p.clips.filter((c) => c.kind === 'audio')).toHaveLength(2);
  });
});
