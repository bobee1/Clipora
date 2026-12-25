import { describe, expect, it } from 'vitest';
import { addVolumeKey, lineToVolume, offsetVolume, valueAt, volumeLabel, volumeLinePath, volumeToLine } from '../src';

describe('volume line scale', () => {
  it('maps volume to height in decibels', () => {
    expect(volumeToLine(0)).toBe(0);
    expect(volumeToLine(5)).toBeCloseTo(1, 6);
    expect(volumeToLine(1)).toBeCloseTo(40 / (40 + 20 * Math.log10(5)), 6);
    expect(volumeToLine(0.005)).toBe(0);
    expect(volumeToLine(9)).toBe(1);
  });
  it('turns a height back into a rounded volume, snapping to 100%', () => {
    for (const v of [0.05, 0.25, 0.5, 2, 3.5]) expect(lineToVolume(volumeToLine(v))).toBeCloseTo(v, 2);
    expect(lineToVolume(volumeToLine(1.05))).toBe(1);
    expect(lineToVolume(volumeToLine(1.12))).toBe(1.12);
    expect(lineToVolume(0)).toBe(0);
    expect(lineToVolume(1.4)).toBe(5);
  });
  it('labels in decibels and percent', () => {
    expect(volumeLabel(1)).toBe('0.0 dB · 100%');
    expect(volumeLabel(0.5)).toBe('-6.0 dB · 50%');
    expect(volumeLabel(2)).toBe('+6.0 dB · 200%');
    expect(volumeLabel(0)).toBe('Silent');
  });
});

describe('editing on the line', () => {
  it('a drag moves a plain volume or every key by the same decibels', () => {
    expect(offsetVolume({ value: 1 }, -6.0206).value).toBe(0.5);
    expect(offsetVolume({ value: 4 }, 12).value).toBe(5);
    const keyed = { value: 1, keys: [{ t: 0, v: 1, ease: 'linear' as const }, { t: 2, v: 0.5, ease: 'linear' as const }, { t: 3, v: 0, ease: 'linear' as const }] };
    const o = offsetVolume(keyed, 6.0206);
    expect(o.keys!.map((k) => k.v)).toEqual([2, 1, 0]);
    expect(keyed.keys[0]!.v).toBe(1);
  });
  it('double-click adds a key with the volume heard there', () => {
    const keyed = { value: 1, keys: [{ t: 0, v: 1, ease: 'linear' as const }, { t: 2, v: 0.5, ease: 'linear' as const }] };
    const k = addVolumeKey(keyed, 1);
    expect(k.keys!.length).toBe(3);
    expect(valueAt(k, 1)).toBe(0.75);
    const plain = addVolumeKey({ value: 0.8 }, 1.5);
    expect(plain.keys).toEqual([{ t: 1.5, v: 0.8, ease: 'linear' }]);
  });
  it('draws a flat line for a plain volume and a sampled one for keys', () => {
    const y = (1 - volumeToLine(1)).toFixed(4);
    expect(volumeLinePath({ value: 1 }, 4)).toBe(`M0 ${y} L4.0000 ${y}`);
    const p = volumeLinePath({ value: 1, keys: [{ t: 0, v: 1, ease: 'linear' }, { t: 4, v: 0, ease: 'linear' }] }, 4, 4);
    expect(p.split('L').length).toBe(5);
    expect(p.endsWith('4.0000 1.0000')).toBe(true);
  });
});

describe('fade handles', () => {
  it('round to a frame and keep both fades inside the clip', async () => {
    const { fadeFromHandle, fadeLabel } = await import('../src');
    const c = { duration: 4, fadeIn: 0, fadeOut: 1 };
    expect(fadeFromHandle(c, 'in', 1.234, 30)).toBeCloseTo(37 / 30, 9);
    expect(fadeFromHandle(c, 'in', 9, 30)).toBe(3);
    expect(fadeFromHandle(c, 'in', -2, 30)).toBe(0);
    expect(fadeFromHandle({ duration: 30, fadeIn: 0, fadeOut: 0 }, 'out', 25, 30)).toBe(10);
    expect(fadeFromHandle({ duration: 2, fadeIn: 1.5, fadeOut: 0 }, 'out', 1, 25)).toBe(0.5);
    expect(fadeLabel('in', 1.5)).toBe('Fade in 1.5 s');
    expect(fadeLabel('out', 0)).toBe('No fade out');
  });
});

describe('volumeSnapDb', () => {
  it('snaps at least VOL_SNAP_DB, more on a short line, so a whole pixel always lands on 100%', async () => {
    const { volumeSnapDb, VOL_SNAP_DB, VOL_DB_TOP, VOL_DB_FLOOR, lineToVolume } = await import('../src/volumeline');
    expect(volumeSnapDb(1000)).toBe(VOL_SNAP_DB);
    const h = 40;
    const snap = volumeSnapDb(h);
    expect(snap).toBeGreaterThan((VOL_DB_TOP - VOL_DB_FLOOR) / h / 2);
    // every whole-pixel position near 0 dB: at least one of them is 100%
    const zeroAt = (0 - VOL_DB_FLOOR) / (VOL_DB_TOP - VOL_DB_FLOOR);
    for (const off of [0, 0.25, 0.5, 0.75]) {
      const hits = [-1, 0, 1].map((k) => lineToVolume(zeroAt + (k + off) / h, snap));
      expect(hits).toContain(1);
    }
  });
});
