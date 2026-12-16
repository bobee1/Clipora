import { describe, expect, it } from 'vitest';
import {
  addLut,
  base64ToBytes,
  bytesToBase64,
  createProject,
  addClip,
  createClip,
  lutById,
  lutData,
  lutSample,
  makeCube,
  parseCube,
  removeLut,
  setClipLut,
  gradeAt,
} from '../src';

const identity = (r: number, g: number, b: number): [number, number, number] => [r, g, b];
const warm = (r: number, g: number, b: number): [number, number, number] => [Math.min(1, r * 1.2), g, b * 0.7];

describe('LUTs', () => {
  it('reads a 3D .cube file with a title, comments and the default domain', () => {
    const text = '# made by hand\n' + makeCube(3, warm, 'Warm look');
    const r = parseCube(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lut.title).toBe('Warm look');
    expect(r.lut.size).toBe(3);
    expect(r.lut.data.length).toBe(27 * 3);
    // last entry is white through warm
    expect(Array.from(r.lut.data.slice(-3)).map((v) => +v.toFixed(3))).toEqual([1, 1, 0.7]);
  });

  it('turns away 1D tables, missing sizes, wrong counts and junk lines with a reason', () => {
    expect(parseCube('LUT_1D_SIZE 4\n0 0 0\n').ok).toBe(false);
    expect(parseCube('0 0 0\n1 1 1\n').ok).toBe(false);
    const short = parseCube('LUT_3D_SIZE 2\n0 0 0\n1 1 1\n');
    expect(short.ok).toBe(false);
    if (!short.ok) expect(short.error).toMatch(/8 colour lines/);
    const junk = parseCube('LUT_3D_SIZE 2\n0 0 zero\n');
    expect(junk.ok).toBe(false);
    expect(parseCube('LUT_3D_SIZE 99\n').ok).toBe(false);
  });

  it('scales values written against a wider domain', () => {
    const lines = ['LUT_3D_SIZE 2', 'DOMAIN_MIN 0 0 0', 'DOMAIN_MAX 2 2 2'];
    for (let i = 0; i < 8; i++) lines.push('2 1 0');
    const r = parseCube(lines.join('\n'));
    expect(r.ok).toBe(true);
    if (r.ok) expect(Array.from(r.lut.data.slice(0, 3))).toEqual([1, 0.5, 0]);
  });

  it('keeps bytes through base64 for any length', () => {
    for (const n of [0, 1, 2, 3, 4, 5, 81]) {
      const b = new Uint8Array(n).map((_, i) => (i * 37) & 255);
      expect(Array.from(base64ToBytes(bytesToBase64(b)))).toEqual(Array.from(b));
    }
  });

  it('samples like the GPU: an identity table changes nothing, intensity mixes', () => {
    const id = parseCube(makeCube(5, identity));
    const w = parseCube(makeCube(17, warm));
    if (!id.ok || !w.ok) throw new Error('parse');
    const ib = new Uint8Array(id.lut.data.length).map((_, i) => Math.round(id.lut.data[i]! * 255));
    const out = lutSample(ib, 5, [0.3, 0.6, 0.9]);
    out.forEach((v, i) => expect(Math.abs(v - [0.3, 0.6, 0.9][i]!)).toBeLessThan(0.005));
    const wb = new Uint8Array(w.lut.data.length).map((_, i) => Math.round(w.lut.data[i]! * 255));
    const full = lutSample(wb, 17, [0.5, 0.5, 0.5]);
    expect(full[0]).toBeCloseTo(0.6, 1);
    expect(full[2]).toBeCloseTo(0.35, 1);
    const half = lutSample(wb, 17, [0.5, 0.5, 0.5], 0.5);
    expect(half[2]).toBeCloseTo(0.425, 1);
  });

  it('stores a table once per project, gives it to clips and takes it off them when removed', () => {
    const p = createProject();
    const r = parseCube(makeCube(4, warm, 'Warm'));
    if (!r.ok) throw new Error('parse');
    const a = addLut(p, 'warm.cube', r.lut);
    const again = addLut(p, 'copy.cube', r.lut);
    expect(again).toBe(a);
    expect(p.luts?.length).toBe(1);
    expect(lutById(p, a)?.name).toBe('warm.cube');
    expect(lutData(lutById(p, a)!).length).toBe(64 * 3);
    const c = addClip(p, createClip('video', { name: 'v', mediaId: 'm', duration: 3 }), { at: 0 });
    setClipLut(c, a, 0.4);
    expect(c.lut).toEqual({ id: a, intensity: 0.4 });
    setClipLut(c, a, 7);
    expect(c.lut?.intensity).toBe(1);
    expect(removeLut(p, a)).toBe(1);
    expect(c.lut).toBeUndefined();
    expect(p.luts).toBeUndefined();
  });

  it('stores big tables at 33 steps a side, looking the same', () => {
    const p = createProject();
    const r = parseCube(makeCube(65, warm));
    if (!r.ok) throw new Error('parse');
    const id = addLut(p, 'big', r.lut);
    const l = lutById(p, id)!;
    expect(l.size).toBe(33);
    const out = lutSample(lutData(l), 33, [0.5, 0.25, 0.8]);
    expect(out[0]).toBeCloseTo(0.6, 2);
    expect(out[2]).toBeCloseTo(0.56, 2);
  });

  it('gradeAt hands the table and intensity to the renderer', () => {
    const p = createProject();
    const r = parseCube(makeCube(3, warm));
    if (!r.ok) throw new Error('parse');
    const id = addLut(p, 'w', r.lut);
    const c = addClip(p, createClip('video', { name: 'v', mediaId: 'm', duration: 3 }), { at: 0 });
    expect(gradeAt(c, 0, p)?.lut ?? null).toBeNull();
    setClipLut(c, id, 0.75);
    const g = gradeAt(c, 0, p)?.lut;
    expect(g?.size).toBe(3);
    expect(g?.intensity).toBe(0.75);
    expect(g?.data.length).toBe(81);
  });
});
