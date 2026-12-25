/**
 * Step 143: the colours an H.264 stream says it was made with, written into its picture settings (SPS). Firefox's
 * encoder turns pictures into YUV with BT.601's sums but leaves the SPS without colour settings, so players take
 * BT.709 for HD video and show reds and blues with too much green; Firefox's own player reads only the SPS for this,
 * not the MP4's colour box. setSpsColour writes the colour settings into the SPS's video usability information
 * (VUI), adding them where they are missing. Nothing else in the stream changes.
 */

export interface SpsColour {
  /** H.264's numbers: primaries and transfer 1 for BT.709; matrix 1 for BT.709, 6 for BT.601 (SMPTE 170M). */
  primaries: number;
  transfer: number;
  matrix: number;
  fullRange: boolean;
}

/** The NAL unit without its emulation-prevention bytes (00 00 03 becomes 00 00). */
function unescape(nal: Uint8Array): Uint8Array {
  const out: number[] = [];
  let zeros = 0;
  for (const b of nal) {
    if (zeros >= 2 && b === 3) {
      zeros = 0;
      continue;
    }
    out.push(b);
    zeros = b === 0 ? zeros + 1 : 0;
  }
  return new Uint8Array(out);
}

/** The bytes with emulation prevention added back (00 00 0x, x <= 3, becomes 00 00 03 0x). */
function escape(rbsp: number[]): Uint8Array {
  const out: number[] = [];
  let zeros = 0;
  for (const b of rbsp) {
    if (zeros >= 2 && b <= 3) {
      out.push(3);
      zeros = 0;
    }
    out.push(b);
    zeros = b === 0 ? zeros + 1 : 0;
  }
  return new Uint8Array(out);
}

class Bits {
  pos = 0;
  constructor(private b: number[]) {}
  u1(): number {
    if (this.pos >= this.b.length) throw new Error('end of SPS');
    return this.b[this.pos++]!;
  }
  u(n: number): number {
    let v = 0;
    for (let i = 0; i < n; i++) v = v * 2 + this.u1();
    return v;
  }
  ue(): number {
    let z = 0;
    while (this.u1() === 0) if (++z > 31) throw new Error('bad SPS');
    return 2 ** z - 1 + this.u(z);
  }
  se(): number {
    const k = this.ue();
    return k & 1 ? (k + 1) / 2 : -k / 2;
  }
}

const HIGH = new Set([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135]);

/** Where the VUI's video_signal_type_present_flag is, in bits from the NAL header, or null without a VUI. */
function signalFlagAt(r: Bits): number | null {
  r.u(8); // NAL header
  const profile = r.u(8);
  r.u(16); // constraint flags, level
  r.ue(); // seq_parameter_set_id
  if (HIGH.has(profile)) {
    const chroma = r.ue();
    if (chroma === 3) r.u1();
    r.ue();
    r.ue();
    r.u1();
    if (r.u1()) {
      for (let i = 0; i < (chroma !== 3 ? 8 : 12); i++) {
        if (!r.u1()) continue;
        const size = i < 6 ? 16 : 64;
        let last = 8, next = 8;
        for (let j = 0; j < size; j++) {
          if (next !== 0) next = (last + r.se() + 256) % 256;
          last = next === 0 ? last : next;
        }
      }
    }
  }
  r.ue(); // log2_max_frame_num_minus4
  const poc = r.ue();
  if (poc === 0) r.ue();
  else if (poc === 1) {
    r.u1();
    r.se();
    r.se();
    const n = r.ue();
    for (let i = 0; i < n; i++) r.se();
  }
  r.ue(); // max_num_ref_frames
  r.u1();
  r.ue(); // width in macroblocks
  r.ue(); // height
  if (!r.u1()) r.u1(); // frame_mbs_only, mb_adaptive
  r.u1(); // direct_8x8
  if (r.u1()) for (let i = 0; i < 4; i++) r.ue(); // cropping
  if (!r.u1()) return null; // no VUI
  if (r.u1() && r.u(8) === 255) r.u(32); // aspect ratio
  if (r.u1()) r.u1(); // overscan
  return r.pos;
}

const toBits = (n: number, len: number) => Array.from({ length: len }, (_, i) => (n >> (len - 1 - i)) & 1);

/**
 * The SPS (a whole NAL unit, header byte first) with these colour settings in its VUI, or null if it has no VUI,
 * already says them, or can't be read.
 */
export function setSpsColour(nal: Uint8Array, c: SpsColour): Uint8Array | null {
  try {
    const bytes = unescape(nal);
    const bits: number[] = [];
    for (const b of bytes) for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1);
    const stop = bits.lastIndexOf(1);
    if (stop < 0) return null;
    const body = bits.slice(0, stop);
    const r = new Bits(body);
    const at = signalFlagAt(r);
    if (at === null) return null;
    const desc = [...toBits(c.primaries, 8), ...toBits(c.transfer, 8), ...toBits(c.matrix, 8)];
    let out: number[];
    if (body[at] === 0) {
      // no video signal type: format 5 (unspecified), the range, and the colours
      out = [...body.slice(0, at), 1, ...toBits(5, 3), c.fullRange ? 1 : 0, 1, ...desc, ...body.slice(at + 1)];
    } else {
      const range = at + 4;
      const has = at + 5;
      if (body[has] === 1) {
        const now = body.slice(has + 1, has + 25);
        if (now.join('') === desc.join('') && body[range] === (c.fullRange ? 1 : 0)) return null;
        out = [...body.slice(0, range), c.fullRange ? 1 : 0, 1, ...desc, ...body.slice(has + 25)];
      } else {
        out = [...body.slice(0, range), c.fullRange ? 1 : 0, 1, ...desc, ...body.slice(has + 1)];
      }
    }
    out.push(1);
    while (out.length % 8) out.push(0);
    const rb: number[] = [];
    for (let i = 0; i < out.length; i += 8) rb.push(parseInt(out.slice(i, i + 8).join(''), 2));
    return escape(rb);
  } catch {
    return null;
  }
}

/** An avcC block with the colours of each SPS in it set (see setSpsColour), or null if none changed. */
export function setAvcCColour(desc: Uint8Array, c: SpsColour): Uint8Array | null {
  if (desc.length < 7 || desc[0] !== 1) return null;
  const out: number[] = Array.from(desc.subarray(0, 6));
  let o = 6;
  let changed = false;
  const n = desc[5]! & 0x1f;
  for (let i = 0; i < n; i++) {
    if (o + 2 > desc.length) return null;
    const len = (desc[o]! << 8) | desc[o + 1]!;
    if (o + 2 + len > desc.length) return null;
    let nal = desc.subarray(o + 2, o + 2 + len);
    const fixed = setSpsColour(nal, c);
    if (fixed) {
      nal = fixed;
      changed = true;
    }
    out.push(nal.length >> 8, nal.length & 0xff, ...nal);
    o += 2 + len;
  }
  out.push(...desc.subarray(o));
  return changed ? new Uint8Array(out) : null;
}

/** A frame of NAL units with 4-byte lengths, with the colours of each SPS in it set, or null if none changed. */
export function setSampleColour(data: Uint8Array, c: SpsColour): Uint8Array | null {
  const parts: Uint8Array[] = [];
  let o = 0;
  let changed = false;
  while (o + 4 <= data.length) {
    const len = ((data[o]! << 24) | (data[o + 1]! << 16) | (data[o + 2]! << 8) | data[o + 3]!) >>> 0;
    if (o + 4 + len > data.length) return null;
    let nal = data.subarray(o + 4, o + 4 + len);
    if ((nal[0]! & 0x1f) === 7) {
      const fixed = setSpsColour(nal, c);
      if (fixed) {
        nal = fixed;
        changed = true;
      }
    }
    parts.push(new Uint8Array([nal.length >>> 24, (nal.length >> 16) & 255, (nal.length >> 8) & 255, nal.length & 255]), nal);
    o += 4 + len;
  }
  if (!changed || o !== data.length) return null;
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let w = 0;
  for (const p of parts) {
    out.set(p, w);
    w += p.length;
  }
  return out;
}
