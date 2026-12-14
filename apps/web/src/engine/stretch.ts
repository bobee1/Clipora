/**
 * Keeps the pitch of a sped-up or slowed-down clip: WSOLA (waveform-similarity overlap-add). The clip's sound is
 * rebuilt at normal rate from short overlapping grains of its source, each taken where the clip's time remap says,
 * nudged a little so its waveform lines up with the grain before. Works for a constant speed and for a speed curve,
 * since it follows `sourceTime` from core. Results are kept per source buffer and clip timing.
 */
import { sourceTime, type Clip } from '@clipora/core';

const cache = new WeakMap<AudioBuffer, Map<string, AudioBuffer>>();
const MAX_KEEP = 24;

function keyOf(c: Clip, k: number): string {
  return JSON.stringify([c.inPoint, c.duration, c.speed, c.speedCurve?.points ?? null, k]);
}

/** True when a clip's sound has to be stretched to keep its pitch. */
export function needsStretch(c: Clip): boolean {
  return c.pitch !== true && (!!c.speedCurve || Math.abs(c.speed - 1) > 1e-3);
}

/**
 * The clip's whole sound with its pitch kept, laid out so that played at `k` times normal rate it lines up with the
 * timeline (clip-local time t is at buffer time t * k). k = 1 keeps the pitch; k > 1 raises it, k < 1 lowers it.
 */
export function stretchedFor(c: Clip, src: AudioBuffer, k = 1): AudioBuffer {
  let m = cache.get(src);
  if (!m) cache.set(src, (m = new Map()));
  const key = keyOf(c, k);
  const hit = m.get(key);
  if (hit) return hit;
  const out = stretch(src, c, k);
  if (m.size >= MAX_KEEP) m.delete(m.keys().next().value!);
  m.set(key, out);
  return out;
}

function stretch(src: AudioBuffer, c: Clip, k: number): AudioBuffer {
  const sr = src.sampleRate;
  const chans = src.numberOfChannels;
  const N = 2 * Math.round((0.046 * sr) / 2); // grain, about 46 ms
  const H = N / 2;
  const tol = Math.round(0.012 * sr); // how far a grain may move to line up
  const outLen = Math.max(1, Math.ceil(c.duration * k * sr));
  const out = new AudioBuffer({ length: outLen, numberOfChannels: chans, sampleRate: sr });
  const inData: Float32Array[] = [];
  for (let ch = 0; ch < chans; ch++) inData.push(src.getChannelData(ch));
  const outData: Float32Array[] = [];
  for (let ch = 0; ch < chans; ch++) outData.push(out.getChannelData(ch));
  // A mono copy to line grains up with.
  const len = src.length;
  const mono = new Float32Array(len);
  for (let ch = 0; ch < chans; ch++) {
    const d = inData[ch]!;
    for (let i = 0; i < len; i++) mono[i]! += d[i]! / chans;
  }
  const win = new Float32Array(N);
  for (let n = 0; n < N; n++) win[n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / N);
  const L = H; // the overlap that is compared
  const corr = (a: number, b: number, step: number) => {
    let s = 0;
    for (let n = 0; n < L; n += step) {
      const i = a + n;
      const j = b + n;
      if (i < 0 || j < 0 || i >= len || j >= len) continue;
      s += mono[i]! * mono[j]!;
    }
    return s;
  };
  let prev = NaN;
  for (let o = -H; o < outLen; o += H) {
    const centre = sourceTime(c, c.start + (o + N / 2) / (sr * k)) * sr;
    const want = Math.round(centre - N / 2);
    let a = want;
    if (Number.isFinite(prev)) {
      const natural = prev + H;
      // Coarse search, then a fine one around the best.
      let best = -Infinity;
      for (let d = -tol; d <= tol; d += 8) {
        const v = corr(natural, want + d, 4);
        if (v > best) {
          best = v;
          a = want + d;
        }
      }
      const c0 = a;
      for (let d = -8; d <= 8; d++) {
        const v = corr(natural, c0 + d, 2);
        if (v > best) {
          best = v;
          a = c0 + d;
        }
      }
    }
    prev = a;
    for (let n = 0; n < N; n++) {
      const oi = o + n;
      if (oi < 0 || oi >= outLen) continue;
      const si = a + n;
      if (si < 0 || si >= len) continue;
      const w = win[n]!;
      for (let ch = 0; ch < chans; ch++) outData[ch]![oi]! += w * inData[ch]![si]!;
    }
  }
  return out;
}
