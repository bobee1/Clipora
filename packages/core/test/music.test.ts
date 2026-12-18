import { describe, expect, it } from 'vitest';
import { BEATS_PER_BAR, DRUM_PARTS, MUSIC, MUSIC_BARS, MUSIC_MOODS, composeMusic, keyPitchClasses, musicBeatTimes, musicById, musicLength, musicSections, type DrumPart } from '../src';

describe('music library', () => {
  it('has a dozen-odd tracks across every mood, with unique ids', () => {
    expect(MUSIC.length).toBeGreaterThanOrEqual(12);
    expect(new Set(MUSIC.map((m) => m.id)).size).toBe(MUSIC.length);
    for (const mood of MUSIC_MOODS) expect(MUSIC.some((m) => m.mood === mood)).toBe(true);
    expect(musicById('night-bus')?.name).toBe('Night Bus');
  });

  it('knows its length, beats and sections exactly', () => {
    const d = musicById('sunday-drive')!;
    const beats = musicBeatTimes(d);
    expect(beats.length).toBe(MUSIC_BARS * BEATS_PER_BAR);
    expect(beats[1]).toBeCloseTo(60 / 112, 6);
    expect(musicLength(d, false)).toBeCloseTo(MUSIC_BARS * 4 * (60 / 112), 6);
    const secs = musicSections(d);
    expect(secs.map((s) => s.name)).toEqual(['intro', 'A', 'B', 'A2', 'outro']);
    expect(secs[1]!.start).toBeCloseTo(4 * 4 * (60 / 112), 6);
  });

  it('writes the same notes every time', () => {
    for (const d of MUSIC) expect(composeMusic(d)).toEqual(composeMusic(d));
  });

  it('keeps every pitched note in key and inside the track', () => {
    for (const d of MUSIC) {
      const pcs = keyPitchClasses(d);
      const notes = composeMusic(d);
      expect(notes.length).toBeGreaterThan(100);
      for (const n of notes) {
        expect(n.at).toBeGreaterThanOrEqual(0);
        expect(n.at + n.len).toBeLessThanOrEqual(MUSIC_BARS * BEATS_PER_BAR + 0.5);
        expect(n.vel).toBeGreaterThan(0);
        expect(n.vel).toBeLessThanOrEqual(1);
        if (!DRUM_PARTS.includes(n.part as DrumPart)) {
          expect(pcs.has(((n.midi % 12) + 12) % 12), `${d.id} ${n.part} ${n.midi}`).toBe(true);
          expect(n.midi).toBeGreaterThan(20);
          expect(n.midi).toBeLessThan(100);
        }
      }
    }
  });

  it('builds up: quiet intro, drums and bass in the body, melody in the second half, ends on the home chord', () => {
    const d = musicById('neon-run')!;
    const notes = composeMusic(d);
    const bar = (n: { at: number }) => Math.floor(n.at / BEATS_PER_BAR);
    const intro = notes.filter((n) => bar(n) < 4);
    expect(intro.some((n) => n.part === 'kick' || n.part === 'bass')).toBe(false);
    const body = notes.filter((n) => bar(n) >= 4 && bar(n) < 12);
    expect(body.filter((n) => n.part === 'kick').length).toBe(8 * 4 + 0);
    expect(body.some((n) => n.part === 'bass')).toBe(true);
    expect(body.some((n) => n.part === d.lead)).toBe(false);
    expect(notes.some((n) => bar(n) >= 12 && bar(n) < 20 && n.part === d.lead)).toBe(true);
    // The last notes struck are the home chord.
    const last = notes.filter((n) => bar(n) === MUSIC_BARS - 2 && n.part === d.comp.part);
    expect(last.length).toBeGreaterThanOrEqual(3);
    expect(last.some((n) => n.midi % 12 === d.root % 12)).toBe(true);
    // Four-on-the-floor kicks land exactly on the beats.
    for (const k of body.filter((n) => n.part === 'kick')) expect(k.at % 1).toBe(0);
  });

  it('swings the off-beats of a lo-fi groove', () => {
    const d = musicById('night-bus')!;
    const hats = composeMusic(d).filter((n) => n.part === 'hat');
    const offs = hats.filter((n) => n.at % 1 !== 0);
    expect(offs.length).toBeGreaterThan(0);
    for (const h of offs) expect(h.at % 1).toBeCloseTo(0.5 + 0.22 * 0.5, 4);
  });
});

import { renderMusicSamples, musicBeatTimes as beatsOf } from '../src';

describe('music library instruments', () => {
  const SR = 24000;
  it('renders a whole track quickly, in stereo, peaking at -1 dB, the same every time', () => {
    const d = musicById('neon-run')!;
    const t0 = performance.now();
    const a = renderMusicSamples(d, SR);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(6000);
    console.log('render ms', Math.round(ms));
    expect(a.left.length).toBe(Math.ceil(musicLength(d) * SR));
    let peak = 0, side = 0, sum = 0, bad = 0;
    for (let i = 0; i < a.left.length; i++) {
      if (!Number.isFinite(a.left[i]!) || !Number.isFinite(a.right[i]!)) bad++;
      peak = Math.max(peak, Math.abs(a.left[i]!), Math.abs(a.right[i]!));
      side += (a.left[i]! - a.right[i]!) ** 2;
      sum += a.left[i]! ** 2;
    }
    expect(bad).toBe(0);
    expect(peak).toBeLessThan(0.8901);
    expect(side).toBeGreaterThan(sum * 0.001);
    const b = renderMusicSamples(d, SR);
    expect(b.left).toEqual(a.left);
  });

  it('every track comes out whole, at about the same loudness', () => {
    const levels: number[] = [];
    for (const d of MUSIC) {
      const a = renderMusicSamples(d, 16000);
      let bad = 0, sum = 0;
      for (let i = 0; i < a.left.length; i++) {
        if (!Number.isFinite(a.left[i]!) || !Number.isFinite(a.right[i]!)) bad++;
        sum += a.left[i]! ** 2 + a.right[i]! ** 2;
      }
      expect(bad, d.id).toBe(0);
      levels.push(10 * Math.log10(sum / (2 * a.left.length)));
    }
    console.log('LV', MUSIC.map((d, i) => d.id + ' ' + levels[i]!.toFixed(1)).join(', '));
    expect(Math.max(...levels) - Math.min(...levels)).toBeLessThan(3);
  }, 60000);

  it('puts the kick on the beats', () => {
    const d = musicById('pulse-city')!;
    const a = renderMusicSamples(d, SR);
    const beats = beatsOf(d);
    const e = (t: number) => {
      let s = 0;
      for (let i = Math.round(t * SR); i < Math.round((t + 0.05) * SR); i++) s += a.left[i]! ** 2;
      return s;
    };
    let on = 0, off = 0;
    for (let k = 20; k < 44; k++) {
      on += e(beats[k]!);
      off += e(beats[k]! + 60 / d.bpm / 2 - 0.06);
    }
    expect(on).toBeGreaterThan(off * 1.5);
  });
});
