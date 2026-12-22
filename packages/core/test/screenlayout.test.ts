import { describe, expect, it } from 'vitest';
import { normalizeLayoutChoice, screenLayout, tooSmallForLayout } from '../src/screenlayout';

describe('screen layout', () => {
  it('gives computers the side-by-side layout', () => {
    expect(screenLayout(1440, 900)).toBe('computer');
    expect(screenLayout(900, 560)).toBe('computer');
    expect(screenLayout(1024, 700)).toBe('computer');
  });
  it('gives phones and narrow windows the phone layout', () => {
    expect(screenLayout(390, 844)).toBe('phone');
    expect(screenLayout(768, 1024)).toBe('phone');
    expect(screenLayout(800, 600)).toBe('phone');
    expect(screenLayout(899, 900)).toBe('phone');
  });
  it('puts a phone on its side into the wide phone layout', () => {
    expect(screenLayout(844, 390)).toBe('phone-wide');
    expect(screenLayout(1400, 500)).toBe('phone-wide');
    expect(screenLayout(600, 520)).toBe('phone');
  });
  it('follows the choice in Settings', () => {
    expect(screenLayout(1440, 900, 'phone')).toBe('phone');
    expect(screenLayout(1440, 900, 'phone')).toBe('phone');
    expect(screenLayout(390, 844, 'computer')).toBe('computer');
  });
  it('says only tiny windows are too small', () => {
    expect(tooSmallForLayout(390, 844)).toBe(false);
    expect(tooSmallForLayout(800, 600)).toBe(false);
    expect(tooSmallForLayout(300, 600)).toBe(true);
    expect(tooSmallForLayout(600, 280)).toBe(true);
    expect(tooSmallForLayout(800, 600, 'computer')).toBe(true);
    expect(tooSmallForLayout(1440, 900, 'computer')).toBe(false);
  });
  it('reads saved choices safely', () => {
    expect(normalizeLayoutChoice('phone')).toBe('phone');
    expect(normalizeLayoutChoice('computer')).toBe('computer');
    expect(normalizeLayoutChoice('tablet')).toBe('auto');
    expect(normalizeLayoutChoice(null)).toBe('auto');
  });
});
