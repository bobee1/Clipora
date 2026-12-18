import { describe, expect, it } from 'vitest';
import { applyBubble, BUBBLES, bubbleBox, bubblePath, brightnessGap, defaultText, newBubble } from '../src';

/** Every end point in SVG path data, and the middle of each curve, as [x, y]. */
function points(d: string): [number, number][] {
  const out: [number, number][] = [];
  let x = 0, y = 0;
  const re = /([MLHVAQZ])([^MLHVAQZ]*)/g;
  for (const m of d.matchAll(re)) {
    const n = (m[2] ?? '').trim().split(/[\s,]+/).filter(Boolean).map(Number);
    switch (m[1]) {
      case 'M': case 'L': x = n[0]!; y = n[1]!; out.push([x, y]); break;
      case 'H': x = n[0]!; out.push([x, y]); break;
      case 'V': y = n[0]!; out.push([x, y]); break;
      case 'A': x = n[5]!; y = n[6]!; out.push([x, y]); break;
      case 'Q': out.push([0.25 * x + 0.5 * n[0]! + 0.25 * n[2]!, 0.25 * y + 0.5 * n[1]! + 0.25 * n[3]!]); x = n[2]!; y = n[3]!; out.push([x, y]); break;
    }
  }
  return out;
}

describe('text bubbles', () => {
  it('has 11 shapes of its own, each with readable text on its fill', () => {
    expect(BUBBLES).toHaveLength(11);
    for (const b of BUBBLES) expect(brightnessGap(b.ink, b.fill)).toBeGreaterThan(0.45);
  });

  it('every shape stays inside its box, and shapes with a tail reach down into the tail', () => {
    for (const b of BUBBLES) {
      const { bw, bh, tail } = bubbleBox(b.id, 300, 60, 48);
      const p = bubblePath(b.id, bw, bh, tail);
      const all = points(p.body + ' ' + (p.extra ?? ''));
      expect(all.length).toBeGreaterThanOrEqual(3);
      for (const [x, y] of all) {
        expect(x, b.id).toBeGreaterThanOrEqual(-0.01);
        expect(x, b.id).toBeLessThanOrEqual(bw + 0.01);
        expect(y, b.id).toBeGreaterThanOrEqual(-0.01);
        expect(y, b.id).toBeLessThanOrEqual(bh + tail + 0.01);
      }
      const low = Math.max(...all.map(([, y]) => y));
      if (b.tail > 0) expect(low, b.id).toBeGreaterThan(bh + tail * 0.75);
      else expect(low, b.id).toBeLessThanOrEqual(bh + 0.01);
    }
  });

  it('the body grows with the text and leaves room round it; round shapes fit the text box inside', () => {
    const a = bubbleBox('speech', 200, 50, 40);
    const b = bubbleBox('speech', 400, 100, 40);
    expect(b.bw - a.bw).toBeCloseTo(200);
    expect(a.bw).toBeGreaterThan(200 + 40);
    const r = bubbleBox('round', 300, 60, 48);
    // a 300 x 60 box at the centre fits in the ellipse: (x/rx)^2 + (y/ry)^2 <= 1 at its corner
    expect((150 / (r.bw / 2)) ** 2 + (30 / (r.bh / 2)) ** 2).toBeLessThan(1);
  });

  it('applying a shape brings its colours, drops the plain box, keeps the tail side and keeps text readable', () => {
    const s = defaultText();
    s.background = '#000000';
    s.color = '#ffffff';
    applyBubble(s, 'speech');
    expect({ ...s.bubble, was: undefined }).toEqual({ ...newBubble('speech'), was: undefined });
    expect(s.background).toBeNull();
    expect(s.color).toBe('#141414');
    s.bubble!.flip = true;
    applyBubble(s, 'pill');
    expect(s.bubble?.flip).toBe(true);
    expect(s.bubble?.fill).toBe('#e8365d');
    s.color = '#ffff00';
    applyBubble(s, 'tag');
    expect(s.color).toBe('#ffff00');
    applyBubble(s, null);
    expect(s.bubble).toBeUndefined();
  });
});

import { applyBubble as ab } from '../src/bubble';
describe('removing a bubble', () => {
  it('puts back the colour and box from before', () => {
    const s: any = { color: '#ffffff', background: '#00000080' };
    ab(s, 'speech');
    expect(s.color).toBe('#141414');
    expect(s.background).toBeNull();
    ab(s, 'chat');
    expect(s.color).toBe('#ffffff');
    ab(s, null);
    expect(s.bubble).toBeUndefined();
    expect(s.color).toBe('#ffffff');
    expect(s.background).toBe('#00000080');
  });
  it('keeps a colour picked while the bubble was on', () => {
    const s: any = { color: '#ffffff', background: null };
    ab(s, 'speech');
    s.color = '#ff0000';
    ab(s, null);
    expect(s.color).toBe('#ff0000');
  });
});
