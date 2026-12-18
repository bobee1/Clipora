import { describe, expect, it } from 'vitest';
import {
  addBrandColor,
  applyTextLook,
  brandColor,
  BRAND_MAX_COLORS,
  defaultText,
  emptyBrandKit,
  logoClip,
  logoPlacement,
  nextStyleName,
  normalizeBrandKit,
  removeBrandColor,
  textLook,
} from '../src';

describe('brand kit colours', () => {
  it('tidies colours, keeps each once and caps the list', () => {
    expect(brandColor('ABC')).toBe('#aabbcc');
    expect(brandColor('#12aB9f')).toBe('#12ab9f');
    expect(brandColor('red')).toBeNull();
    let c: string[] = [];
    c = addBrandColor(c, '#FF0000');
    c = addBrandColor(c, 'f00');
    expect(c).toEqual(['#ff0000']);
    for (let i = 0; i < 30; i++) c = addBrandColor(c, '#0000' + i.toString(16).padStart(2, '0'));
    expect(c.length).toBe(BRAND_MAX_COLORS);
    expect(c[0]).toBe('#ff0000');
    expect(removeBrandColor(c, '#F00')).not.toContain('#ff0000');
  });

  it('reads a damaged kit safely', () => {
    expect(normalizeBrandKit(null)).toEqual(emptyBrandKit());
    const k = normalizeBrandKit({ colors: ['#fff', 3, 'zz', '#FFFFFF'], logoSize: 9, logoCorner: 'middle', logoOpacity: -1, styles: [{ id: 'a', name: '', style: { color: '#ff0000', content: 'secret' } }, { nope: 1 }] });
    expect(k.colors).toEqual(['#ffffff']);
    expect(k.logoSize).toBe(0.5);
    expect(k.logoCorner).toBe('top-right');
    expect(k.logoOpacity).toBe(0.1);
    expect(k.styles.length).toBe(1);
    expect(k.styles[0]!.name).toBe('Style');
    expect(k.styles[0]!.style.content).toBeUndefined();
  });
});

describe('saved text looks', () => {
  it('takes the look without the words and puts it on another text', () => {
    const src = { ...defaultText('Big sale'), font: 'Bebas Neue', color: '#ffcc00', size: 140, strokeWidth: 6, strokeColor: '#000000', highlight: '#00ff00' };
    const look = textLook(src);
    expect(look.content).toBeUndefined();
    expect(look.highlight).toBeUndefined();
    expect(look.font).toBe('Bebas Neue');
    const target = { ...defaultText('Hello'), highlight: '#ff00ff' };
    const out = applyTextLook(target, look);
    expect(out.content).toBe('Hello');
    expect(out.highlight).toBe('#ff00ff');
    expect(out.color).toBe('#ffcc00');
    expect(out.size).toBe(140);
    expect(out.strokeWidth).toBe(6);
    // the saved look is a copy: changing the result leaves it alone
    out.fill = { stops: ['#000000', '#ffffff'], angle: 0 };
    expect(look.fill ?? null).toBeNull();
    expect(nextStyleName([{ id: 'a', name: 'Style 1', style: {} }])).toBe('Style 2');
  });
});

describe('logo placement', () => {
  it('puts a logo in each corner with the same gap to the edges', () => {
    const W = 1920;
    const H = 1080;
    for (const corner of ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const) {
      const at = logoPlacement(W, H, 400, 200, corner, 0.2);
      // fitted width of a 2:1 picture in 16:9 is 1920; logo long side 0.2 * 1080 = 216
      const tw = at.scale * Math.min(W, H * 2);
      expect(tw).toBeCloseTo(216, 3);
      const cx = W / 2 + at.x * W;
      const cy = H / 2 + at.y * H;
      const left = cx - tw / 2;
      const top = cy - tw / 2 / 2;
      const gap = 0.04 * 1080;
      if (corner.endsWith('left')) expect(left).toBeCloseTo(gap, 3);
      else expect(W - (left + tw)).toBeCloseTo(gap, 3);
      if (corner.startsWith('top')) expect(top).toBeCloseTo(gap, 3);
      else expect(H - (top + tw / 2)).toBeCloseTo(gap, 3);
    }
    // a tall logo in a tall frame: its height is the long side
    const t = logoPlacement(1080, 1920, 100, 300, 'bottom-right', 0.3);
    const fw = Math.min(1080, 1920 / 3);
    expect(t.scale * fw * 3).toBeCloseTo(0.3 * 1080, 3);
    const c = logoClip('m1', 'Logo', 1920, 1080, 400, 200, { logoCorner: 'top-left', logoSize: 0.2, logoOpacity: 0.6 }, 12);
    expect(c.kind).toBe('image');
    expect(c.duration).toBe(12);
    expect(c.transform.opacity.value).toBe(0.6);
    expect(c.transform.x.value).toBeLessThan(0);
  });
});
