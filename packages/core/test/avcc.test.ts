import { describe, expect, it } from 'vitest';
import { repairAvcC } from '../src/avcc';

const hex = (s: string) => new Uint8Array(s.match(/../g)!.map((b) => parseInt(b, 16)));
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

describe('repairAvcC', () => {
  // Firefox's block: SPS 67 67 42 c0 1f ..., PPS 68 68 cb 8c b2, count bytes 03 and 01
  const sps = '6742c01fd9005005ba10000003001001e84800f18324';
  const pps = '68cb8cb2';
  const firefox = hex('0142c01f' + '03' + '01' + '0017' + '67' + sps + '01' + '0005' + '68' + pps);
  it('takes out the doubled first byte of the SPS and PPS and sets the fixed bits', () => {
    const r = repairAvcC(firefox)!;
    expect(toHex(r)).toBe('0142c01f' + 'ff' + 'e1' + '0016' + sps + '01' + '0004' + pps);
  });
  it('leaves a good block alone', () => {
    const good = hex('0142c01fffe1' + '0016' + sps + '01' + '0004' + pps);
    expect(repairAvcC(good)).toBeNull();
  });
  it('keeps the High profile colour settings at the end', () => {
    const r = repairAvcC(hex('01640028' + '03' + '01' + '0017' + '67' + sps + '01' + '0005' + '68' + pps + 'fdf8f800'))!;
    expect(toHex(r).endsWith(pps + 'fdf8f800')).toBe(true);
  });
  it('gives up on a cut-short block', () => {
    expect(repairAvcC(hex('0142c01f0301ff'))).toBeNull();
    expect(repairAvcC(hex('0242c01fffe1'))).toBeNull();
  });
});
