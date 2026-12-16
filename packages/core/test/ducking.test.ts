import { describe, expect, it } from 'vitest';
import {
  DUCK_HOP,
  addClip,
  createClip,
  createProject,
  duckAmount,
  duckFloor,
  duckGains,
  duckTriggers,
  setDuck,
  soundActivity,
  type Activity,
  type Clip,
} from '../src';

const SR = 8000;
/** Quiet hiss with a 440 Hz tone in the given seconds. */
function sound(len: number, parts: [number, number][], level = 0.3): Float32Array {
  const d = new Float32Array(len * SR);
  let seed = 1;
  for (let i = 0; i < d.length; i++) {
    seed = (seed * 16807) % 2147483647;
    d[i] = ((seed / 2147483647) * 2 - 1) * 0.003;
  }
  for (const [a, b] of parts) for (let i = Math.floor(a * SR); i < Math.min(d.length, b * SR); i++) d[i]! += Math.sin((2 * Math.PI * 440 * i) / SR) * level;
  return d;
}
const audio = (name: string, duration: number) => createClip('audio', { name, mediaId: name, duration });

describe('auto ducking', () => {
  it('finds where a sound has something in it and ignores hiss and blips', () => {
    const a = soundActivity(sound(4, [[1, 2], [3, 3.03]]), SR);
    const on = (s: number) => a.on[Math.floor(s / a.hop)] === 1;
    expect(on(0.5)).toBe(false);
    expect(on(1.1)).toBe(true);
    expect(on(1.9)).toBe(true);
    expect(on(2.5)).toBe(false);
    expect(on(3.01)).toBe(false);
  });

  it('keeps the setting in range and clears it', () => {
    const c = audio('m', 5);
    setDuck(c, 50);
    expect(c.duck).toEqual({ db: 30 });
    setDuck(c, 1);
    expect(c.duck!.db).toBe(3);
    setDuck(c, null);
    expect(c.duck).toBeUndefined();
    expect(duckFloor(20)).toBeCloseTo(0.1, 5);
  });

  it('listens to other sound clips that play, not to itself, muted ones or other ducking clips', () => {
    const p = createProject();
    const music = addClip(p, audio('music', 10), { at: 0 });
    const voice = addClip(p, audio('voice', 4), { at: 2 });
    const muted = addClip(p, audio('muted', 4), { at: 2 });
    muted.muted = true;
    const other = addClip(p, audio('other', 4), { at: 2 });
    setDuck(other, 12);
    const later = addClip(p, audio('later', 3), { at: 20 });
    setDuck(music, 12);
    expect(duckTriggers(p, music).map((c) => c.id)).toEqual([voice.id]);
    expect(duckTriggers(p, music, (c) => c.id !== voice.id)).toEqual([]);
    void later;
  });

  it('turns down while the voice speaks, easing ahead of it and back up after it', () => {
    const p = createProject();
    const music = addClip(p, audio('music', 10), { at: 0 });
    const voice = addClip(p, audio('voice', 6), { at: 2 });
    setDuck(music, 12);
    const acts = new Map<string, Activity>([[voice.mediaId!, soundActivity(sound(6, [[1, 3]]), SR)]]);
    const of = (c: Clip) => acts.get(c.mediaId!);
    const amt = duckAmount(p, music, of, 0, 10, DUCK_HOP);
    const at = (t: number) => amt[Math.round(t / DUCK_HOP)]!;
    // Speech on the timeline from 3 s to 5 s.
    expect(at(1)).toBe(0);
    expect(at(2.9)).toBeGreaterThan(0.2);
    expect(at(2.9)).toBeLessThan(1);
    expect(at(3.5)).toBe(1);
    expect(at(4.9)).toBe(1);
    expect(at(5.3)).toBeGreaterThan(0.2);
    expect(at(5.3)).toBeLessThan(1);
    expect(at(7)).toBe(0);
    const g = duckGains(amt, 20);
    expect(g[Math.round(4 / DUCK_HOP)]).toBeCloseTo(0.1, 5);
    expect(g[Math.round(1 / DUCK_HOP)]).toBe(1);
  });

  it('keeps the music down through a short pause and lets it up in a long one', () => {
    const p = createProject();
    const music = addClip(p, audio('music', 12), { at: 0 });
    const voice = addClip(p, audio('voice', 12), { at: 0 });
    setDuck(music, 12);
    const a = soundActivity(sound(12, [[1, 3], [3.25, 5], [8, 10]]), SR);
    const amt = duckAmount(p, music, (c) => (c.id === voice.id ? a : undefined), 0, 12);
    const at = (t: number) => amt[Math.round(t / DUCK_HOP)]!;
    expect(at(3.12)).toBe(1);
    expect(at(6.5)).toBe(0);
    expect(at(9)).toBe(1);
  });

  it('follows the voice clip where it sits and how it is trimmed, and reads a part of the range', () => {
    const p = createProject();
    const music = addClip(p, audio('music', 10), { at: 0 });
    const voice = addClip(p, audio('voice', 2), { at: 6 });
    voice.inPoint = 1; // the clip plays source 1..3 s, where the speech is
    setDuck(music, 12);
    const a = soundActivity(sound(4, [[1, 3]]), SR);
    const part = duckAmount(p, music, () => a, 5, 3);
    const at = (t: number) => part[Math.round((t - 5) / DUCK_HOP)]!;
    expect(at(5.2)).toBe(0);
    expect(at(6.5)).toBe(1);
    expect(at(7.5)).toBe(1);
  });

  it('changes nothing with no one to listen to', () => {
    const p = createProject();
    const music = addClip(p, audio('music', 10), { at: 0 });
    setDuck(music, 12);
    expect(Math.max(...duckAmount(p, music, () => undefined, 0, 10))).toBe(0);
  });
});
