/**
 * Sound clean-up done ahead of playing: noise reduction (spectral gating with a noise print taken from the
 * quietest moments of the sound) and the loudness reading behind "Normalize loudness". Results are cached.
 */
import { clipEnd, effectiveDenoise, enhanceChannels, sourceTime, type Clip } from '@clipora/core';

const N = 1024;
const HOP = 256;

/** In-place radix-2 FFT on re/im of length N (a power of two). */
function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b]! * cr - im[b]! * ci;
        const xi = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - xr;
        im[b] = im[a]! - xi;
        re[a] = re[a]! + xr;
        im[a] = im[a]! + xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) (re[i] = re[i]! / n), (im[i] = im[i]! / n);
}

const WIN = (() => {
  const w = new Float64Array(N);
  for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  return w;
})();

/** The average spectrum of the quietest tenth of the sound: what is left when nobody speaks. */
function noisePrint(d: Float32Array): Float64Array {
  const frames = Math.max(1, Math.floor((d.length - N) / HOP));
  const energy: { f: number; e: number }[] = [];
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = 0; i < N; i += 4) e += d[f * HOP + i]! ** 2;
    energy.push({ f, e });
  }
  energy.sort((a, b) => a.e - b.e);
  const pick = energy.slice(0, Math.max(4, Math.round(frames * 0.1)));
  const prof = new Float64Array(N / 2 + 1);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (const { f } of pick) {
    for (let i = 0; i < N; i++) {
      re[i] = (d[f * HOP + i] ?? 0) * WIN[i]!;
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k <= N / 2; k++) prof[k] = prof[k]! + Math.hypot(re[k]!, im[k]!) / pick.length;
  }
  return prof;
}

function denoiseChannel(d: Float32Array, amount: number): Float32Array {
  const out = new Float32Array(d.length);
  if (d.length < N * 2) return Float32Array.from(d);
  const noise = noisePrint(d);
  const over = 1.5 + amount * 2.5; // how far above the noise floor a bin must be to pass untouched
  const floor = 0.03 + 0.97 * (1 - amount) ** 2; // how much of a noise-only bin is left
  const gains = new Float64Array(N / 2 + 1).fill(1);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const norm = new Float32Array(d.length);
  for (let o = -N + HOP; o < d.length; o += HOP) {
    for (let i = 0; i < N; i++) {
      const s = o + i;
      re[i] = (s >= 0 && s < d.length ? d[s]! : 0) * WIN[i]!;
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k <= N / 2; k++) {
      const mag = Math.hypot(re[k]!, im[k]!);
      const snr = mag / (noise[k]! * over + 1e-9);
      // Above the line: untouched. A little below it: eased in, so speech tails aren't chopped. Well below: held at the floor.
      const target = snr >= 1 ? 1 : snr > 0.7 ? floor + (1 - floor) * ((snr - 0.7) / 0.3) ** 2 : floor;
      // Opens quickly and closes slowly, which keeps the left-over noise from twittering.
      const g = (gains[k] = target > gains[k]! ? target : gains[k]! * 0.7 + target * 0.3);
      re[k] = re[k]! * g;
      im[k] = im[k]! * g;
      if (k > 0 && k < N / 2) {
        re[N - k] = re[k]!;
        im[N - k] = -im[k]!;
      }
    }
    fft(re, im, true);
    for (let i = 0; i < N; i++) {
      const s = o + i;
      if (s < 0 || s >= d.length) continue;
      out[s] = out[s]! + re[i]! * WIN[i]!;
      norm[s] = norm[s]! + WIN[i]! * WIN[i]!;
    }
  }
  for (let i = 0; i < d.length; i++) if (norm[i]! > 1e-6) out[i] = out[i]! / norm[i]!;
  return out;
}

const cleaned = new WeakMap<AudioBuffer, Map<number, AudioBuffer>>();

/** The buffer with its steady background noise turned down by `amount` (0 to 1). */
export function denoised(buf: AudioBuffer, amount: number): AudioBuffer {
  const a = Math.round(Math.min(1, Math.max(0, amount)) * 20) / 20;
  if (a <= 0) return buf;
  let m = cleaned.get(buf);
  if (!m) cleaned.set(buf, (m = new Map()));
  const hit = m.get(a);
  if (hit) return hit;
  const out = new AudioBuffer({ length: buf.length, numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate });
  for (let ch = 0; ch < buf.numberOfChannels; ch++) out.copyToChannel(denoiseChannel(buf.getChannelData(ch), a) as Float32Array<ArrayBuffer>, ch);
  if (m.size > 3) m.delete(m.keys().next().value!);
  m.set(a, out);
  return out;
}

const boosted = new WeakMap<AudioBuffer, Map<number, AudioBuffer>>();

/** The sound with Enhance voice applied at a strength (rounded to 5% steps and cached). */
export function enhanced(buf: AudioBuffer, strength: number): AudioBuffer {
  const a = Math.round(Math.min(1, Math.max(0, strength)) * 20) / 20;
  if (a <= 0) return buf;
  let m = boosted.get(buf);
  if (!m) boosted.set(buf, (m = new Map()));
  const hit = m.get(a);
  if (hit) return hit;
  const chans = Array.from({ length: buf.numberOfChannels }, (_, ch) => buf.getChannelData(ch));
  const done = enhanceChannels(chans, buf.sampleRate, a);
  const out = new AudioBuffer({ length: buf.length, numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate });
  done.forEach((d, ch) => out.copyToChannel(d as Float32Array<ArrayBuffer>, ch));
  if (m.size > 3) m.delete(m.keys().next().value!);
  m.set(a, out);
  return out;
}

/** The clip's sound after its clean-up: noise reduction (its own or Enhance voice's), then Enhance voice. */
export function cleanedFor(c: Clip, raw: AudioBuffer): AudioBuffer {
  const dn = effectiveDenoise(c);
  const b = dn ? denoised(raw, dn) : raw;
  return c.enhance ? enhanced(b, c.enhance) : b;
}

const loud = new WeakMap<AudioBuffer, Map<string, number>>();

/** RMS of the part of the buffer the clip plays. */
export function clipRms(c: Clip, buf: AudioBuffer): number {
  const a = Math.max(0, Math.floor(c.inPoint * buf.sampleRate));
  const b = Math.min(buf.length, Math.ceil(sourceTime(c, clipEnd(c)) * buf.sampleRate));
  const key = `${a}:${b}`;
  let m = loud.get(buf);
  if (!m) loud.set(buf, (m = new Map()));
  const hit = m.get(key);
  if (hit !== undefined) return hit;
  let sum = 0;
  let n = 0;
  const step = Math.max(1, Math.floor((b - a) / 400000));
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = a; i < b; i += step) {
      sum += d[i]! * d[i]!;
      n++;
    }
  }
  const r = n ? Math.sqrt(sum / n) : 0;
  m.set(key, r);
  return r;
}
