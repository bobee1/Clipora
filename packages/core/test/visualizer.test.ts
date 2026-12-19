import { describe, expect, it } from 'vitest';
import {
  addClip,
  barRects,
  createClip,
  createProject,
  fft,
  holdLevels,
  litDots,
  normalizeVisualizer,
  ringSpokes,
  setVisualizer,
  soundClips,
  sourcesAt,
  spectrumLevels,
  VIS_RATE,
  VIS_WINDOW,
  waveShape,
} from '../src';

const sine = (hz: number, amp = 1) => Float32Array.from({ length: VIS_WINDOW }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / VIS_RATE));

describe('visualizer', () => {
  it('FFT finds a pure tone in its bin', () => {
    const n = 64;
    const re = Float32Array.from({ length: n }, (_, i) => Math.cos((2 * Math.PI * 5 * i) / n));
    const im = new Float32Array(n);
    fft(re, im);
    const mags = Array.from(re, (r, i) => Math.hypot(r, im[i]!));
    expect(mags[5]).toBeCloseTo(32, 3);
    expect(mags[59]).toBeCloseTo(32, 3);
    expect(Math.max(...mags.filter((_, i) => i !== 5 && i !== 59))).toBeLessThan(1e-3);
  });

  it('a low tone lights the low bands, a high tone the high ones, and silence nothing', () => {
    const low = spectrumLevels(sine(100, 0.5), 32);
    const high = spectrumLevels(sine(6000, 0.5), 32);
    const argmax = (a: Float32Array) => a.indexOf(Math.max(...a));
    expect(argmax(low)).toBeLessThan(8);
    expect(argmax(high)).toBeGreaterThan(22);
    expect(Math.max(...low)).toBeGreaterThan(0.85);
    expect(Math.max(...spectrumLevels(new Float32Array(VIS_WINDOW), 32))).toBe(0);
    // Quieter sound and lower sensitivity both give lower bars.
    expect(Math.max(...spectrumLevels(sine(100, 0.05), 32))).toBeLessThan(Math.max(...low));
    expect(Math.max(...spectrumLevels(sine(100, 0.05), 32, VIS_RATE, 0.5))).toBeLessThan(Math.max(...spectrumLevels(sine(100, 0.05), 32)));
  });

  it('the fall-back holds a peak for a few moments and fades it', () => {
    const now = new Float32Array([0, 0.2]);
    const before = new Float32Array([1, 0]);
    expect(Array.from(holdLevels([now, before], 0))).toEqual([0, Math.fround(0.2)]);
    const held = holdLevels([now, before], 1);
    expect(held[0]).toBeGreaterThan(0.8);
    expect(held[0]).toBeLessThan(1);
    expect(held[1]).toBeCloseTo(0.2, 5);
  });

  it('lays out bars, mirror bars, dots and ring spokes', () => {
    const lv = new Float32Array([0, 0.5, 1, 0.25]);
    const bars = barRects(lv, 'bars', 400, 100);
    expect(bars).toHaveLength(4);
    expect(bars[2]!.h).toBe(100);
    expect(bars[2]!.y).toBe(0);
    expect(bars[1]!.y + bars[1]!.h).toBe(100);
    expect(bars[0]!.h).toBeGreaterThan(0);
    const mirror = barRects(lv, 'mirror', 400, 100);
    expect(mirror[1]!.y + mirror[1]!.h / 2).toBeCloseTo(50, 6);
    expect(litDots(0.5, 10)).toBe(5);
    expect(litDots(0, 10)).toBe(1);
    const ring = ringSpokes(lv, 200, 300);
    expect(ring.r).toBeCloseTo(48, 6);
    expect(ring.len[2]).toBeCloseTo(52, 6);
  });

  it('the wave keeps the sign of the loudest sample in each stretch', () => {
    const w = waveShape(sine(VIS_RATE / VIS_WINDOW, 0.5), 8);
    expect(w).toHaveLength(8);
    expect(w[1]).toBeGreaterThan(0.5);
    expect(w[5]).toBeLessThan(-0.5);
  });

  it('keeps settings in range and follows all sound or one clip', () => {
    const v = normalizeVisualizer({ style: 'ring', bands: 500, sensitivity: -2, smooth: 9 });
    expect(v).toMatchObject({ style: 'ring', bands: 96, sensitivity: 0.25, smooth: 1, source: 'all' });
    expect(normalizeVisualizer({ style: 'nope' as never }).style).toBe('bars');
    const p = createProject();
    const music = createClip('audio', { mediaId: 'm1', duration: 4 });
    const quiet = createClip('audio', { mediaId: 'm2', duration: 4 });
    quiet.muted = true;
    const vid = createClip('video', { mediaId: 'v1', duration: 4 });
    const vis = createClip('visualizer', { visualizer: { style: 'wave' } });
    addClip(p, music, { at: 0, toMain: false });
    addClip(p, quiet, { at: 0, toMain: false });
    addClip(p, vid, { at: 0, toMain: true });
    addClip(p, vis, { at: 0, toMain: false });
    expect(vis.visualizer?.style).toBe('wave');
    const has = (id: string) => id !== 'v1';
    expect(soundClips(p, has).map((c) => c.id)).toEqual([music.id]);
    expect(soundClips(p, () => true).map((c) => c.id).sort()).toEqual([music.id, vid.id].sort());
    setVisualizer(vis, { source: vid.id, color: '#ff0000' });
    expect(sourcesAt(p, vis.visualizer!, 1, () => true).map((c) => c.id)).toEqual([vid.id]);
    expect(sourcesAt(p, vis.visualizer!, 5, () => true)).toEqual([]);
    setVisualizer(music, { style: 'ring' });
    expect(music.visualizer).toBeUndefined();
  });
});

describe('visualizer defaults', () => {
  it('glows and blends two colours to start; a colour given alone stays plain; glow can be turned off and stays off', () => {
    const d = normalizeVisualizer({ style: 'bars' });
    expect(d.glow).toBe(true);
    expect(d.color2).toBeTruthy();
    expect(normalizeVisualizer({ color: '#ff0000' }).color2).toBeUndefined();
    const off = normalizeVisualizer({ ...d, glow: false });
    expect(normalizeVisualizer(JSON.parse(JSON.stringify(off))).glow).toBe(false);
  });
});
