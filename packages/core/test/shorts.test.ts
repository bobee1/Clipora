import { describe, expect, it } from 'vitest';
import { SHORT_STEP, cutPoints, findMoments, livelinessOf, planShorts, ranks, type ShortSignals } from '../src';

// A 2-minute video: talk at -28 dB with a pause every 3 s, two exciting parts (30-40 s, 80-88 s) at -12 dB with a
// breath every 2 s, lots of movement in the first, and four changes of shot.
function video(): ShortSignals {
  const n = 120 / SHORT_STEP;
  const loud: number[] = [], motion: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = i * SHORT_STEP;
    const hot = (t >= 30 && t < 40) || (t >= 80 && t < 88);
    const breath = hot ? Math.abs((t % 2) - 1.8) < 0.13 : Math.abs((t % 3) - 2.8) < 0.13;
    loud.push(breath ? -50 : hot ? -12 + ((i * 7) % 3) : -28 + ((i * 5) % 3));
    motion.push(t >= 30 && t < 40 ? 0.3 + ((i * 3) % 5) * 0.01 : 0.02 + ((i * 11) % 7) * 0.002);
  }
  return { loud, motion, cuts: [20, 45, 60, 95] };
}
const overlap = (a: { from: number; to: number }, b: { from: number; to: number }) => a.from < b.to - 1e-6 && b.from < a.to - 1e-6;

describe('long video to shorts', () => {
  it('ranks values from 0 to 1, ties together', () => {
    expect(ranks([3, 1, 2])).toEqual([1, 0, 0.5]);
    expect(ranks([5, 5, 1])).toEqual([0.75, 0.75, 0]);
    expect(ranks([])).toEqual([]);
  });

  it('rates loud, moving parts as the liveliest', () => {
    const live = livelinessOf(video());
    const avg = (a: number, b: number) => live.slice(a / SHORT_STEP, b / SHORT_STEP).reduce((s, x) => s + x, 0) / ((b - a) / SHORT_STEP);
    expect(avg(31, 39)).toBeGreaterThan(avg(81, 87));
    expect(avg(81, 87)).toBeGreaterThan(avg(100, 115));
    // a silent video goes by movement alone
    const s = video();
    const silent = { ...s, loud: s.loud.map(() => -90) };
    const l2 = livelinessOf(silent);
    expect(l2[140]!).toBeGreaterThan(l2[300]!);
  });

  it('cuts at changes of shot and quiet points, in moments of 3 to 15 s', () => {
    const s = video();
    const pts = cutPoints(s, 120);
    for (const c of [0, 20, 45, 60, 95, 120]) expect(pts).toContain(c);
    const ms = findMoments(s, 120);
    expect(ms[0]!.from).toBe(0);
    expect(ms[ms.length - 1]!.to).toBe(120);
    for (let i = 1; i < ms.length; i++) expect(ms[i]!.from).toBeGreaterThanOrEqual(ms[i - 1]!.to - 1e-9);
    // the hot part from 30 to 40 s is one moment, without the talk around it
    expect(ms.some((m) => m.from >= 29 && m.from <= 30.5 && m.to >= 39.5 && m.to <= 41)).toBe(true);
    for (const m of ms) {
      expect(m.to - m.from).toBeLessThanOrEqual(15 + 1e-9);
      expect(m.to - m.from).toBeGreaterThanOrEqual(3 - 1e-9);
      expect(pts).toContain(m.from);
      expect(pts).toContain(m.to);
    }
  });

  it('makes a 15 s short from the liveliest moments, in order, without cutting through sound', () => {
    const s = video();
    const [p, ...rest] = planShorts(s, 120, { length: 15, count: 1 });
    expect(rest).toEqual([]);
    expect(p!.length).toBeLessThanOrEqual(15.01);
    expect(p!.length).toBeGreaterThanOrEqual(12);
    for (let i = 1; i < p!.pieces.length; i++) expect(p!.pieces[i]!.from).toBeGreaterThanOrEqual(p!.pieces[i - 1]!.to);
    const inHot = p!.pieces.reduce((a, m) => a + Math.max(0, Math.min(m.to, 40) - Math.max(m.from, 30)) + Math.max(0, Math.min(m.to, 88) - Math.max(m.from, 80)), 0);
    expect(inHot / p!.length).toBeGreaterThan(0.85);
    const pts = cutPoints(s, 120);
    const quiet = (t: number) => (s.loud[Math.min(s.loud.length - 1, Math.floor(t / SHORT_STEP))] ?? 0) <= -45;
    for (const m of p!.pieces) {
      expect(pts.includes(m.from)).toBe(true);
      expect(pts.includes(m.to) || quiet(m.to) || quiet(m.to - SHORT_STEP)).toBe(true);
    }
    expect(planShorts(s, 120, { length: 15, count: 1 })).toEqual([p]);
  });

  it('makes several shorts that never share a moment, each within its length', () => {
    const s = video();
    for (const length of [15, 30, 60]) {
      const ps = planShorts(s, 120, { length, count: 3 });
      expect(ps.length).toBeGreaterThan(0);
      expect(ps.length).toBeLessThanOrEqual(3);
      for (const p of ps) expect(p.length).toBeLessThanOrEqual(length + 0.01);
      expect(ps[0]!.length).toBeGreaterThanOrEqual(length * 0.8);
      const all = ps.flatMap((p) => p.pieces);
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(overlap(all[i]!, all[j]!)).toBe(false);
      for (let i = 1; i < ps.length; i++) expect(ps[i]!.score).toBeLessThanOrEqual(ps[0]!.score + 1e-9);
    }
  });

  it('makes nothing from a video too short for it', () => {
    const s = video();
    expect(planShorts({ loud: s.loud.slice(0, 32), motion: s.motion.slice(0, 32), cuts: [] }, 8, { length: 15, count: 1 })).toEqual([]);
  });
});
