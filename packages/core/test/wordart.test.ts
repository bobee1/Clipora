import { describe, expect, it } from 'vitest';
import { applyWordArt, defaultText, extrudeSteps, gradientAt, gradientLine, WORD_ART, wordArtDef } from '../src';

describe('word art', () => {
  it('has twelve styles with their own names and readable settings', () => {
    expect(WORD_ART.length).toBe(12);
    expect(new Set(WORD_ART.map((d) => d.id)).size).toBe(12);
    for (const d of WORD_ART) {
      if (d.look.fill) {
        expect(d.look.fill.stops.length).toBeGreaterThanOrEqual(2);
        expect(d.look.fill.stops.length).toBeLessThanOrEqual(3);
      }
      for (const c of [d.look.color, d.look.strokeColor, ...(d.look.fill?.stops ?? [])]) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(wordArtDef('gold')!.label).toBe('Gold');
    expect(wordArtDef('nope')).toBeUndefined();
  });
  it('a style sets the look, a second keeps the first look to go back to, and removing puts it back', () => {
    const s = defaultText();
    s.color = '#123456';
    s.strokeWidth = 2;
    applyWordArt(s, 'sunset');
    expect(s.fill!.stops).toEqual(['#ffd34d', '#ff6a3d', '#e8365d']);
    expect(s.strokeWidth).toBe(3);
    expect(s.wordArt!.id).toBe('sunset');
    applyWordArt(s, 'comic');
    expect(s.fill).toBeNull();
    expect(s.extrude!.depth).toBe(0.08);
    applyWordArt(s, null);
    expect(s.wordArt).toBeUndefined();
    expect(s.color).toBe('#123456');
    expect(s.strokeWidth).toBe(2);
    expect(s.fill).toBeNull();
    expect(s.extrude).toBeNull();
  });
  it('the style is a copy, so changing a text never changes the style', () => {
    const s = defaultText();
    applyWordArt(s, 'gold');
    s.fill!.stops[0] = '#000000';
    s.extrude!.depth = 1;
    expect(wordArtDef('gold')!.look.fill!.stops[0]).toBe('#fff1a8');
    expect(wordArtDef('gold')!.look.extrude!.depth).toBe(0.06);
  });
  it('the gradient line spans the box at any angle', () => {
    const a = gradientLine(0, 200, 50);
    expect(a.x0).toBeCloseTo(-100);
    expect(a.x1).toBeCloseTo(100);
    expect(a.y0).toBeCloseTo(0);
    const b = gradientLine(90, 200, 50);
    expect(b.y0).toBeCloseTo(-25);
    expect(b.y1).toBeCloseTo(25);
    const c = gradientLine(45, 100, 100);
    expect(c.x1).toBeCloseTo(50);
    expect(c.y1).toBeCloseTo(50);
  });
  it('the gradient colour runs through its stops', () => {
    const f = { stops: ['#000000', '#ff0000', '#ffffff'], angle: 0 };
    expect(gradientAt(f, 0)).toEqual([0, 0, 0]);
    expect(gradientAt(f, 0.5)).toEqual([255, 0, 0]);
    expect(gradientAt(f, 1)).toEqual([255, 255, 255]);
    expect(gradientAt(f, 0.25)).toEqual([128, 0, 0]);
  });
  it('a 3D side is built from one copy per pixel, deepest first, in its direction', () => {
    const st = extrudeSteps({ color: '#000000', depth: 0.1, angle: 0 }, 100);
    expect(st.length).toBe(10);
    expect(st[0]!.x).toBeCloseTo(10);
    expect(st[9]!.x).toBeCloseTo(1);
    expect(st[0]!.y).toBeCloseTo(0);
    expect(extrudeSteps({ color: '#000000', depth: 5, angle: 0 }, 100).length).toBe(120);
  });
});
