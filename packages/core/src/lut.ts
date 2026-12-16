import type { Clip, Id, Project, ProjectLut } from './types';
import { uid } from './time';

/**
 * LUTs: 3D colour lookup tables from .cube files, the format most editors and cameras export. A project keeps each
 * imported table once, as 8-bit RGB, and clips point at one with an intensity. The grading shader reads it as a 3D
 * texture with smooth blending between entries; lutSample below is the CPU copy used by tests.
 */
export const LUT_MIN_SIZE = 2;
export const LUT_MAX_SIZE = 65;
export const DEFAULT_LUT_INTENSITY = 1;
/** Bigger tables are resampled to this many steps a side when stored, which looks the same and keeps projects small. */
export const LUT_STORE_SIZE = 33;

export interface ParsedCube {
  title: string;
  size: number;
  /** size^3 entries of r, g, b (0..1 after the domain is applied), red changing fastest. */
  data: Float32Array;
}

export type CubeResult = { ok: true; lut: ParsedCube } | { ok: false; error: string };

/** Reads a .cube file. Only 3D tables are taken; the reason comes back when a file can't be used. */
export function parseCube(text: string): CubeResult {
  let title = '';
  let size = 0;
  let min = [0, 0, 0];
  let max = [1, 1, 1];
  const values: number[] = [];
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const head = line.split(/\s+/)[0]!.toUpperCase();
    if (head === 'TITLE') {
      const m = line.match(/^TITLE\s+"?(.*?)"?\s*$/i);
      title = (m?.[1] ?? '').trim();
      continue;
    }
    if (head === 'LUT_1D_SIZE') return { ok: false, error: 'This is a 1D LUT. Clipora takes 3D LUTs, which most editors export.' };
    if (head === 'LUT_3D_SIZE') {
      size = parseInt(line.split(/\s+/)[1] ?? '', 10);
      continue;
    }
    if (head === 'DOMAIN_MIN' || head === 'DOMAIN_MAX') {
      const v = line.split(/\s+/).slice(1, 4).map(Number);
      if (v.length !== 3 || v.some((x) => !Number.isFinite(x))) return { ok: false, error: `The file's ${head} line can't be read.` };
      if (head === 'DOMAIN_MIN') min = v;
      else max = v;
      continue;
    }
    if (head === 'LUT_3D_INPUT_RANGE' || head === 'LUT_1D_INPUT_RANGE') {
      const v = line.split(/\s+/).slice(1, 3).map(Number);
      if (v.length === 2 && v.every(Number.isFinite)) {
        min = [v[0]!, v[0]!, v[0]!];
        max = [v[1]!, v[1]!, v[1]!];
      }
      continue;
    }
    if (/^[A-Z_]+$/.test(head)) continue; // other keywords we don't need
    const nums = line.split(/\s+/).map(Number);
    if (nums.length !== 3 || nums.some((x) => !Number.isFinite(x))) return { ok: false, error: 'The file has a line that is not three numbers.' };
    values.push(nums[0]!, nums[1]!, nums[2]!);
  }
  if (!size) return { ok: false, error: 'The file has no LUT_3D_SIZE line, so it is not a 3D .cube LUT.' };
  if (size < LUT_MIN_SIZE || size > LUT_MAX_SIZE) return { ok: false, error: `The table is ${size} steps a side; Clipora takes ${LUT_MIN_SIZE} to ${LUT_MAX_SIZE}.` };
  const n = size * size * size;
  if (values.length !== n * 3) return { ok: false, error: `The file should have ${n} colour lines for its size and has ${values.length / 3}.` };
  // The output range is the domain's (a few tools write 0..1 values against a wider domain): scale it to 0..1.
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) {
    const ch = i % 3;
    const span = max[ch]! - min[ch]!;
    data[i] = Math.max(0, Math.min(1, span > 0 && (min[ch] !== 0 || max[ch] !== 1) ? (values[i]! - min[ch]!) / span : values[i]!));
  }
  return { ok: true, lut: { title, size, data } };
}

/** The same table at another size, by trilinear sampling. */
export function resampleCube(lut: ParsedCube, size: number): ParsedCube {
  if (size === lut.size) return lut;
  const src = lut.data;
  const n = lut.size;
  const out = new Float32Array(size * size * size * 3);
  const at = (r: number, g: number, b: number, ch: number) => src[((b * n + g) * n + r) * 3 + ch]!;
  let o = 0;
  for (let b = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++) {
        const f = [r, g, b].map((v) => (v / (size - 1)) * (n - 1));
        const i0 = f.map((v) => Math.min(n - 2, Math.floor(v)));
        const t = f.map((v, k) => v - i0[k]!);
        for (let ch = 0; ch < 3; ch++) {
          let v = 0;
          for (let dz = 0; dz < 2; dz++)
            for (let dy = 0; dy < 2; dy++)
              for (let dx = 0; dx < 2; dx++)
                v += (dx ? t[0]! : 1 - t[0]!) * (dy ? t[1]! : 1 - t[1]!) * (dz ? t[2]! : 1 - t[2]!) * at(i0[0]! + dx, i0[1]! + dy, i0[2]! + dz, ch);
          out[o++] = v;
        }
      }
  return { title: lut.title, size, data: out };
}

export function lutBytes(lut: ParsedCube): Uint8Array {
  const out = new Uint8Array(lut.data.length);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(lut.data[i]! * 255);
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function bytesToBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (i + 1 < b.length ? B64[(n >> 6) & 63]! : '=') + (i + 2 < b.length ? B64[n & 63]! : '=');
  }
  return s;
}
export function base64ToBytes(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4) + 3);
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64.indexOf(clean[i]!) << 18) | (B64.indexOf(clean[i + 1] ?? 'A') << 12) | (B64.indexOf(clean[i + 2] ?? 'A') << 6) | B64.indexOf(clean[i + 3] ?? 'A');
    out[o++] = (n >> 16) & 255;
    out[o++] = (n >> 8) & 255;
    out[o++] = n & 255;
  }
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
  return out.slice(0, Math.max(0, o - pad));
}

const decoded = new Map<string, Uint8Array>();
/** The table's bytes, decoded once per stored string. */
export function lutData(l: ProjectLut): Uint8Array {
  let b = decoded.get(l.data);
  if (!b) {
    b = base64ToBytes(l.data);
    decoded.set(l.data, b);
    if (decoded.size > 24) decoded.delete(decoded.keys().next().value!);
  }
  return b;
}

/** Adds a table to the project, or finds the same table already there. Returns its id. */
export function addLut(p: Project, name: string, parsed: ParsedCube): Id {
  const lut = parsed.size > LUT_STORE_SIZE ? resampleCube(parsed, LUT_STORE_SIZE) : parsed;
  const data = bytesToBase64(lutBytes(lut));
  const same = p.luts?.find((l) => l.size === lut.size && l.data === data);
  if (same) return same.id;
  const id = uid('lut');
  p.luts = [...(p.luts ?? []), { id, name: name || lut.title || 'LUT', size: lut.size, data }];
  return id;
}

export const lutById = (p: Project, id: Id | undefined): ProjectLut | undefined => (id ? p.luts?.find((l) => l.id === id) : undefined);

/** Takes a table out of the project and off every clip that used it. Returns how many clips lost it. */
export function removeLut(p: Project, id: Id): number {
  let n = 0;
  for (const c of p.clips) {
    if (c.lut?.id === id) {
      delete c.lut;
      n++;
    }
  }
  p.luts = (p.luts ?? []).filter((l) => l.id !== id);
  if (!p.luts.length) delete p.luts;
  return n;
}

export function setClipLut(c: Clip, id: Id | null, intensity?: number): void {
  if (!id) {
    delete c.lut;
    return;
  }
  c.lut = { id, intensity: Math.max(0, Math.min(1, intensity ?? c.lut?.intensity ?? DEFAULT_LUT_INTENSITY)) };
}

/** One colour through a table with trilinear blending, as the GPU does it, then mixed by intensity. */
export function lutSample(bytes: Uint8Array, size: number, rgb: [number, number, number], intensity = 1): [number, number, number] {
  const f = rgb.map((v) => Math.max(0, Math.min(1, v)) * (size - 1));
  const i0 = f.map((v) => Math.min(size - 2, Math.floor(v)));
  const t = f.map((v, k) => v - i0[k]!);
  const at = (r: number, g: number, b: number, ch: number) => bytes[((b * size + g) * size + r) * 3 + ch]! / 255;
  const out: [number, number, number] = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    let v = 0;
    for (let dz = 0; dz < 2; dz++)
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const w = (dx ? t[0]! : 1 - t[0]!) * (dy ? t[1]! : 1 - t[1]!) * (dz ? t[2]! : 1 - t[2]!);
          v += w * at(i0[0]! + dx, i0[1]! + dy, i0[2]! + dz, ch);
        }
    out[ch] = rgb[ch]! + (v - rgb[ch]!) * intensity;
  }
  return out;
}

/** Writes a .cube file for a table made by a function, used for tests and for our own looks. */
export function makeCube(size: number, fn: (r: number, g: number, b: number) => [number, number, number], title = ''): string {
  const lines = [title ? `TITLE "${title}"` : '', `LUT_3D_SIZE ${size}`];
  for (let b = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++) {
        const o = fn(r / (size - 1), g / (size - 1), b / (size - 1));
        lines.push(o.map((v) => v.toFixed(6)).join(' '));
      }
  return lines.filter(Boolean).join('\n') + '\n';
}
