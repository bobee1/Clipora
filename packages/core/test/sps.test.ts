import { describe, expect, it } from 'vitest';
import { setAvcCColour, setSampleColour, setSpsColour } from '../src/sps';

const hex = (s: string) => new Uint8Array(s.match(/../g)!.map((b) => parseInt(b, 16)));
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const BT601 = { primaries: 1, transfer: 1, matrix: 6, fullRange: false };
// Firefox's SPS for 854x480 High profile: a VUI with timing but no colour settings
const FIREFOX = '67640028acd940d83de6e10000030001001e84800f183196';
// the same with video_signal_type (format 5, limited range, BT.709 primaries and transfer, BT.601 matrix), as
// ffprobe reads it back (color_space=smpte170m) and ffmpeg decodes it without a warning
const FIXED = '67640028acd940d83de6e6a02020c8000003000800f4240078c18cb0';

describe('setSpsColour', () => {
  it('adds colour settings to an SPS whose VUI has none', () => {
    expect(toHex(setSpsColour(hex(FIREFOX), BT601)!)).toBe(FIXED);
  });
  it('leaves an SPS that already says them', () => {
    expect(setSpsColour(hex(FIXED), BT601)).toBeNull();
  });
  it('changes colour settings that are there', () => {
    const to709 = setSpsColour(hex(FIXED), { ...BT601, matrix: 1 })!;
    expect(toHex(to709)).not.toBe(FIXED);
    expect(toHex(setSpsColour(to709, BT601)!)).toBe(FIXED);
  });
  it('gives up on a cut-short SPS', () => {
    expect(setSpsColour(hex('6764'), BT601)).toBeNull();
  });
});

describe('setAvcCColour and setSampleColour', () => {
  const sps = hex(FIREFOX);
  const pps = hex('68ebec');
  it('set the SPS inside an avcC block', () => {
    const desc = new Uint8Array([1, 0x64, 0, 0x28, 0xff, 0xe1, 0, sps.length, ...sps, 1, 0, pps.length, ...pps]);
    const r = setAvcCColour(desc, BT601)!;
    expect(toHex(r)).toContain(FIXED);
    expect(toHex(r).endsWith('000368ebec')).toBe(true);
  });
  it('set the SPS inside a frame and keep the rest', () => {
    const slice = hex('65888400ff');
    const frame = new Uint8Array([0, 0, 0, sps.length, ...sps, 0, 0, 0, pps.length, ...pps, 0, 0, 0, slice.length, ...slice]);
    const r = setSampleColour(frame, BT601)!;
    expect(toHex(r)).toBe('0000001c' + FIXED + '00000003' + '68ebec' + '00000005' + '65888400ff');
    expect(setSampleColour(hex('0000000565888400ff'), BT601)).toBeNull();
  });
});
