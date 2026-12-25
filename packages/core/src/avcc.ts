/**
 * Step 143: repairs the H.264 set-up block (the "avcC" a video file carries) that Firefox's encoder hands over. Its
 * picture settings (SPS) and their companion (PPS) come with their first byte twice, so a player reading them finds a
 * nonsense picture size (Firefox itself took a 1280x720 file for 16x160). Each doubled first byte is taken out, and the
 * two count bytes get their fixed top bits. Returns the repaired block, or null when it needs nothing.
 */
export function repairAvcC(desc: Uint8Array): Uint8Array | null {
  if (desc.length < 7 || desc[0]! !== 1) return null;
  const out: number[] = Array.from(desc.subarray(0, 6));
  let changed = false;
  out[4] = 0xfc | (desc[4]! & 3);
  out[5] = 0xe0 | (desc[5]! & 0x1f);
  if (out[4] !== desc[4]! || out[5] !== desc[5]!) changed = true;
  let o = 6;
  const copySets = (count: number, type: number): boolean => {
    for (let i = 0; i < count; i++) {
      if (o + 2 > desc.length) return false;
      const len = (desc[o]! << 8) | desc[o + 1]!;
      if (o + 2 + len > desc.length) return false;
      let nal = desc.subarray(o + 2, o + 2 + len);
      if (nal.length >= 2 && nal[0]! === nal[1]! && (nal[0]! & 0x80) === 0 && (nal[0]! & 0x1f) === type) {
        nal = nal.subarray(1);
        changed = true;
      }
      out.push(nal.length >> 8, nal.length & 0xff, ...nal);
      o += 2 + len;
    }
    return true;
  };
  if (!copySets(desc[5]! & 0x1f, 7)) return null;
  if (o >= desc.length) return null;
  const pps = desc[o]!;
  out.push(pps);
  o++;
  if (!copySets(pps, 8)) return null;
  // the rest (the High profile's colour settings) as it is
  out.push(...desc.subarray(o));
  return changed ? new Uint8Array(out) : null;
}
