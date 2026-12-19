import { describe, expect, it } from 'vitest';
import { createClip, creditsStyle, fitLength, normalizeScroll, scrollCentre, scrollSeconds, setScroll, tickerStyle } from '../src';

describe('scrolling text', () => {
  it('credits fitted to the clip come in below the frame and leave above it', () => {
    const s = { dir: 'up' as const };
    expect(scrollCentre(s, 0, 10, 1920, 1080, 600, 400)).toBe(1080 + 200);
    expect(scrollCentre(s, 5, 10, 1920, 1080, 600, 400)).toBe(540);
    expect(scrollCentre(s, 10, 10, 1920, 1080, 600, 400)).toBe(-200);
    expect(scrollCentre({ dir: 'down' }, 0, 10, 1920, 1080, 600, 400)).toBe(-200);
  });

  it('a ticker at a set speed runs right to left and is cut off where the clip ends', () => {
    const s = { dir: 'left' as const, fit: false, speed: 0.25 };
    // 1920 + 960 px at 480 px a second: 6 s for one pass, whatever the clip's length.
    expect(scrollSeconds(s, 3, 1920, 1080, 960, 80)).toBeCloseTo(6, 9);
    expect(scrollCentre(s, 0, 3, 1920, 1080, 960, 80)).toBe(1920 + 480);
    expect(scrollCentre(s, 3, 3, 1920, 1080, 960, 80)).toBeCloseTo(1920 + 480 - 1440, 9);
    expect(scrollCentre({ dir: 'right', fit: false, speed: 0.25 }, 1, 3, 1920, 1080, 960, 80)).toBeCloseTo(-480 + 480, 9);
    expect(fitLength(s, 1920, 1080, 960, 80)).toBeCloseTo(6, 9);
  });

  it('keeps settings in range and only text takes it', () => {
    expect(normalizeScroll({ dir: 'up', fit: false, speed: 9 })).toEqual({ dir: 'up', fit: false, speed: 1.5 });
    expect(normalizeScroll({ dir: 'up', fit: true, speed: 0.5 })).toEqual({ dir: 'up' });
    expect(normalizeScroll({ dir: 'sideways' as never })).toBeNull();
    expect(normalizeScroll({ dir: 'left', band: '#ff0000' })).toEqual({ dir: 'left', band: '#ff0000' });
    const t = createClip('text', { text: creditsStyle() });
    expect(t.text?.scroll).toEqual({ dir: 'up' });
    expect(createClip('text', { text: tickerStyle() }).text?.scroll?.band).toBeTruthy();
    setScroll(t, null);
    expect(t.text?.scroll).toBeUndefined();
    const img = createClip('image');
    expect(setScroll(img, { dir: 'up' })).toBe(false);
  });
});
