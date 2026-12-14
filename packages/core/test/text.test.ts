import { describe, expect, it } from 'vitest';
import { applyTextCase, migrate, normalizeText, parseColor, rgba, textAppearance, createProject, createClip } from '../src';

describe('text styling helpers', () => {
  it('reads colours in the forms the app has saved', () => {
    expect(parseColor('#FFF')).toEqual({ hex: '#ffffff', alpha: 1 });
    expect(parseColor('#12ab9C')).toEqual({ hex: '#12ab9c', alpha: 1 });
    expect(parseColor('rgba(0,0,0,0.6)')).toEqual({ hex: '#000000', alpha: 0.6 });
    expect(parseColor('rgb(255 79 115 / 50%)')).toEqual({ hex: '#ff4f73', alpha: 0.5 });
    expect(rgba('#ff4f73', 0.25)).toBe('rgba(255,79,115,0.25)');
  });

  it('shows the words in each case without changing them', () => {
    expect(applyTextCase('hello big world', 'upper')).toBe('HELLO BIG WORLD');
    expect(applyTextCase('HeLLo', 'lower')).toBe('hello');
    expect(applyTextCase('the quick-brown fox\nnew line', 'title')).toBe('The Quick-Brown Fox\nNew Line');
    expect(applyTextCase('As typed', 'none')).toBe('As typed');
  });

  it('upgrades text saved before styling had these fields', () => {
    const s = normalizeText({ content: 'Old', background: 'rgba(0,0,0,0.6)', shadow: false });
    expect(s.background).toBe('#000000');
    expect(s.bgOpacity).toBeCloseTo(0.6);
    expect(s.curve).toBe(0);
    expect(s.shadow).toBe(false);
    expect(s.textCase).toBe('none');
  });

  it('migrate fills missing text fields on every text clip', () => {
    const p = createProject('t');
    const c = createClip('text', { text: { content: 'x' } });
    const old = c.text as unknown as Record<string, unknown>;
    delete old.glow;
    delete old.shadowAngle;
    p.clips.push(c);
    const m = migrate(JSON.parse(JSON.stringify(p)));
    expect(m.clips[0]!.text!.glow).toBe(0);
    expect(m.clips[0]!.text!.shadowAngle).toBe(90);
  });

  it('appearance leaves the words out', () => {
    const a = textAppearance(normalizeText({ content: 'keep me', color: '#ff0000' }));
    expect('content' in a).toBe(false);
    expect(a.color).toBe('#ff0000');
  });
});
