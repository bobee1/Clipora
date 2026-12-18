import { describe, expect, it } from 'vitest';
import { attrGroupsOf, blendChannel, blendLabel, blendOf, blendPixel, BLEND_MODES, canBlend, createClip, createProject, isBlendMode, pasteAttributes, setBlend } from '../src';

describe('blend modes', () => {
  it('lists 17 modes with Normal first, and knows its own ids', () => {
    expect(BLEND_MODES).toHaveLength(17);
    expect(BLEND_MODES[0]!.id).toBe('normal');
    expect(isBlendMode('screen')).toBe(true);
    expect(isBlendMode('linear-burn')).toBe(false);
    expect(blendLabel('lighter')).toBe('Add');
    expect(blendLabel(undefined)).toBe('Normal');
  });

  it('the separable modes follow the standard formulas', () => {
    expect(blendChannel('multiply', 0.5, 0.5)).toBeCloseTo(0.25);
    expect(blendChannel('screen', 0.5, 0.5)).toBeCloseTo(0.75);
    expect(blendChannel('overlay', 0.25, 0.8)).toBeCloseTo(0.4);
    expect(blendChannel('overlay', 0.75, 0.2)).toBeCloseTo(0.6);
    expect(blendChannel('darken', 0.3, 0.6)).toBe(0.3);
    expect(blendChannel('lighten', 0.3, 0.6)).toBe(0.6);
    expect(blendChannel('difference', 0.3, 0.8)).toBeCloseTo(0.5);
    expect(blendChannel('exclusion', 0.5, 0.5)).toBeCloseTo(0.5);
    expect(blendChannel('lighter', 0.7, 0.6)).toBe(1);
    expect(blendChannel('color-dodge', 0.5, 0.5)).toBe(1);
    expect(blendChannel('color-burn', 0.5, 0.5)).toBe(0);
    expect(blendChannel('soft-light', 0.5, 0.5)).toBeCloseTo(0.5);
    // white vanishes in multiply, black vanishes in screen
    expect(blendChannel('multiply', 0.37, 1)).toBeCloseTo(0.37);
    expect(blendChannel('screen', 0.37, 0)).toBeCloseTo(0.37);
  });

  it('the colour modes swap hue, saturation and brightness between the two', () => {
    const grey: [number, number, number] = [0.5, 0.5, 0.5];
    const red: [number, number, number] = [1, 0, 0];
    // a grey clip in Luminosity keeps red's colour at grey's brightness
    const l = blendPixel('luminosity', red, grey);
    expect(0.3 * l[0] + 0.59 * l[1] + 0.11 * l[2]).toBeCloseTo(0.5, 6);
    expect(l[0]).toBeGreaterThan(l[1]);
    // grey has no saturation, so Saturation turns what is below grey
    const s = blendPixel('saturation', red, grey);
    expect(s[0]).toBeCloseTo(s[1], 6);
    expect(s[1]).toBeCloseTo(s[2], 6);
    // Colour on a grey keeps the grey's brightness
    const c = blendPixel('color', grey, red);
    expect(0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]).toBeCloseTo(0.5, 6);
    expect(c[0]).toBeGreaterThan(c[2]);
  });

  it('sets and clears the mode on picture clips only, and counts the changes', () => {
    const p = createProject();
    const v = createClip('video', { duration: 3 });
    const a = createClip('audio', { duration: 3 });
    p.clips.push(v, a);
    expect(canBlend('text')).toBe(true);
    expect(canBlend('audio')).toBe(false);
    expect(setBlend(p, [v.id, a.id], 'screen')).toBe(1);
    expect(v.blend).toBe('screen');
    expect(a.blend).toBeUndefined();
    expect(setBlend(p, [v.id], 'screen')).toBe(0);
    expect(setBlend(p, [v.id], 'normal')).toBe(1);
    expect('blend' in v).toBe(false);
    expect(blendOf({ blend: 'normal' })).toBeNull();
  });

  it('copy and paste attributes carries the blend mode with position and size', () => {
    const a = createClip('image', { duration: 3 });
    const b = createClip('text', { duration: 2 });
    a.blend = 'multiply';
    expect(attrGroupsOf(a)).toContain('transform');
    pasteAttributes(a, b, ['transform']);
    expect(b.blend).toBe('multiply');
    delete a.blend;
    pasteAttributes(a, b, ['transform']);
    expect(b.blend).toBeUndefined();
  });
});
