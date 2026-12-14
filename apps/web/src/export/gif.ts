/**
 * A small animated GIF writer. Frames use one fixed 252-colour palette (6 red × 7 green × 6 blue levels)
 * with ordered dithering, so every frame shares the global colour table and the file streams frame by frame.
 */

const R = 6;
const G = 7;
const B = 6;

function palette(): Uint8Array {
  const out = new Uint8Array(256 * 3);
  let i = 0;
  for (let r = 0; r < R; r++)
    for (let g = 0; g < G; g++)
      for (let b = 0; b < B; b++) {
        out[i++] = Math.round((r * 255) / (R - 1));
        out[i++] = Math.round((g * 255) / (G - 1));
        out[i++] = Math.round((b * 255) / (B - 1));
      }
  return out;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16 - 0.5);

/** Maps RGBA pixels to palette indexes with a 4×4 ordered dither. */
export function quantize(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  const sr = (R - 1) / 255;
  const sg = (G - 1) / 255;
  const sb = (B - 1) / 255;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const d = BAYER[(y & 3) * 4 + (x & 3)]!;
      const r = Math.min(R - 1, Math.max(0, Math.round(rgba[p * 4]! * sr + d)));
      const g = Math.min(G - 1, Math.max(0, Math.round(rgba[p * 4 + 1]! * sg + d)));
      const b = Math.min(B - 1, Math.max(0, Math.round(rgba[p * 4 + 2]! * sb + d)));
      out[p] = (r * G + g) * B + b;
    }
  }
  return out;
}

class Bytes {
  private buf = new Uint8Array(1 << 16);
  length = 0;
  private grow(n: number) {
    if (this.length + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.length + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
  }
  byte(b: number) {
    this.grow(1);
    this.buf[this.length++] = b & 255;
  }
  word(w: number) {
    this.byte(w);
    this.byte(w >> 8);
  }
  str(s: string) {
    for (const c of s) this.byte(c.charCodeAt(0));
  }
  bytes(a: Uint8Array) {
    this.grow(a.length);
    this.buf.set(a, this.length);
    this.length += a.length;
  }
  result(): Uint8Array {
    return this.buf.slice(0, this.length);
  }
}

/** LZW-compresses palette indexes as a GIF image data block (8-bit colour, without the minimum code size byte). */
function lzw(indexes: Uint8Array, out: Bytes): void {
  const minSize = 8;
  const clear = 1 << minSize;
  const eoi = clear + 1;
  let size = minSize + 1;
  let next = eoi + 1;
  let dict = new Map<number, number>();
  const block: number[] = [];
  let acc = 0;
  let bits = 0;
  const emit = (code: number) => {
    acc |= code << bits;
    bits += size;
    while (bits >= 8) {
      block.push(acc & 255);
      acc >>>= 8;
      bits -= 8;
      if (block.length === 255) {
        out.byte(255);
        out.bytes(Uint8Array.from(block));
        block.length = 0;
      }
    }
  };
  emit(clear);
  let prefix = indexes[0]!;
  for (let i = 1; i < indexes.length; i++) {
    const k = indexes[i]!;
    const key = (prefix << 8) | k;
    const hit = dict.get(key);
    if (hit !== undefined) {
      prefix = hit;
      continue;
    }
    emit(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      if (next > 1 << size && size < 12) size++;
    } else {
      emit(clear);
      dict = new Map();
      size = minSize + 1;
      next = eoi + 1;
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (bits > 0) block.push(acc & 255);
  for (let i = 0; i < block.length; i += 255) {
    const part = block.slice(i, i + 255);
    out.byte(part.length);
    out.bytes(Uint8Array.from(part));
  }
  out.byte(0);
}

export class GifWriter {
  private out = new Bytes();
  constructor(
    private width: number,
    private height: number,
    loop = true,
  ) {
    const o = this.out;
    o.str('GIF89a');
    o.word(width);
    o.word(height);
    o.byte(0xf7); // global colour table, 8 bits, 256 entries
    o.byte(0);
    o.byte(0);
    o.bytes(palette());
    if (loop) {
      o.byte(0x21);
      o.byte(0xff);
      o.byte(11);
      o.str('NETSCAPE2.0');
      o.byte(3);
      o.byte(1);
      o.word(0);
      o.byte(0);
    }
  }

  /** Adds one frame of RGBA pixels shown for this many hundredths of a second. */
  addFrame(rgba: Uint8ClampedArray, delayCs: number): void {
    const o = this.out;
    o.byte(0x21);
    o.byte(0xf9);
    o.byte(4);
    o.byte(0);
    o.word(Math.max(2, Math.round(delayCs)));
    o.byte(0);
    o.byte(0);
    o.byte(0x2c);
    o.word(0);
    o.word(0);
    o.word(this.width);
    o.word(this.height);
    o.byte(0);
    o.byte(8);
    lzw(quantize(rgba, this.width, this.height), o);
  }

  finish(): Blob {
    this.out.byte(0x3b);
    return new Blob([this.out.result()], { type: 'image/gif' });
  }
}
