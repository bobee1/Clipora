/**
 * Vocal isolation: splits a recording into the voice and everything else. The sound is turned into a spectrogram
 * (4096-point frames every 1024 samples at 44.1 kHz, as the separation model was trained), the model estimates how
 * loud the voice and the music are in each frequency band of each frame, and each band is shared between the two
 * by those estimates (a soft mask). The voice is rebuilt from its share; the music is the recording minus the
 * voice, so the two always add back up to the original.
 */

export const SEP_RATE = 44100;
export const SEP_N = 4096;
export const SEP_HOP = 1024;
/** Bands the model looks at (up to about 11 kHz); the bands above share the average of these. */
export const SEP_BINS = 1024;
/** Frames the model takes at once. */
export const SEP_SPLIT = 512;

const HALF = SEP_N / 2 + 1;

/** A periodic Hann window. */
export function hann(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

/** A radix-2 FFT for one length, with its tables worked out once. */
export function makeFft(n: number): (re: Float64Array, im: Float64Array, inverse?: boolean) => void {
  const bits = Math.round(Math.log2(n));
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = Math.sin((2 * Math.PI * i) / n);
  }
  return (re, im, inverse = false) => {
    for (let i = 0; i < n; i++) {
      const j = rev[i]!;
      if (i < j) {
        const tr = re[i]!;
        re[i] = re[j]!;
        re[j] = tr;
        const ti = im[i]!;
        im[i] = im[j]!;
        im[j] = ti;
      }
    }
    const sgn = inverse ? 1 : -1;
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1;
      const step = n / len;
      for (let i = 0; i < n; i += len) {
        for (let k = 0; k < half; k++) {
          const wr = cos[k * step]!;
          const wi = sgn * sin[k * step]!;
          const a = i + k;
          const b = a + half;
          const xr = re[b]! * wr - im[b]! * wi;
          const xi = re[b]! * wi + im[b]! * wr;
          re[b] = re[a]! - xr;
          im[b] = im[a]! - xi;
          re[a] = re[a]! + xr;
          im[a] = im[a]! + xi;
        }
      }
    }
    if (inverse) for (let i = 0; i < n; i++) (re[i] = re[i]! / n), (im[i] = im[i]! / n);
  };
}

/**
 * Runs the model on a block of magnitudes, laid out [channel 2][split 1][frame 512][band 1024], and gives back the
 * estimated voice and music magnitudes in the same layout.
 */
export type SeparationModel = (x: Float32Array) => Promise<{ voice: Float32Array; music: Float32Array }>;

/** Frames needed for a sound this long: enough that every sample sits under four frames. */
export const sepFrames = (len: number) => Math.ceil((len + SEP_N - SEP_HOP) / SEP_HOP);

/**
 * The voice in a stereo recording at 44.1 kHz (two channels of the same length; a mono sound is given twice).
 * `onProgress` gets the share done, 0 to 1. Stops early, returning null, when `stopped` says so.
 */
export async function separateVoice(
  chs: [Float32Array, Float32Array],
  model: SeparationModel,
  onProgress?: (x: number) => void,
  stopped?: () => boolean,
): Promise<[Float32Array, Float32Array] | null> {
  const len = chs[0].length;
  const pad = SEP_N - SEP_HOP;
  const frames = sepFrames(len);
  const win = hann(SEP_N);
  const fft = makeFft(SEP_N);
  const out: [Float32Array, Float32Array] = [new Float32Array(len), new Float32Array(len)];
  const wsum = new Float32Array(len);
  for (let f = 0; f < frames; f++) {
    const s0 = f * SEP_HOP - pad;
    for (let i = 0; i < SEP_N; i++) {
      const s = s0 + i;
      if (s >= 0 && s < len) wsum[s] = wsum[s]! + win[i]! * win[i]!;
    }
  }
  const re = new Float64Array(SEP_N);
  const im = new Float64Array(SEP_N);
  for (let f0 = 0; f0 < frames; f0 += SEP_SPLIT) {
    if (stopped?.()) return null;
    const nf = Math.min(SEP_SPLIT, frames - f0);
    // The spectrum of every frame in the block, both channels.
    const specRe = [new Float32Array(nf * HALF), new Float32Array(nf * HALF)];
    const specIm = [new Float32Array(nf * HALF), new Float32Array(nf * HALF)];
    const x = new Float32Array(2 * SEP_SPLIT * SEP_BINS);
    for (let ch = 0; ch < 2; ch++) {
      const d = chs[ch]!;
      for (let t = 0; t < nf; t++) {
        const s0 = (f0 + t) * SEP_HOP - pad;
        for (let i = 0; i < SEP_N; i++) {
          const s = s0 + i;
          re[i] = s >= 0 && s < len ? d[s]! * win[i]! : 0;
          im[i] = 0;
        }
        fft(re, im);
        const o = t * HALF;
        for (let k = 0; k < HALF; k++) {
          specRe[ch]![o + k] = re[k]!;
          specIm[ch]![o + k] = im[k]!;
        }
        const xo = (ch * SEP_SPLIT + t) * SEP_BINS;
        for (let k = 0; k < SEP_BINS; k++) x[xo + k] = Math.hypot(re[k]!, im[k]!);
      }
    }
    const est = await model(x);
    if (stopped?.()) return null;
    // Each band's voice share, then the voice frames back into sound.
    const eps = 1e-10;
    for (let ch = 0; ch < 2; ch++) {
      const dst = out[ch]!;
      for (let t = 0; t < nf; t++) {
        const xo = (ch * SEP_SPLIT + t) * SEP_BINS;
        const o = t * HALF;
        let avg = 0;
        for (let k = 0; k < SEP_BINS; k++) {
          const v = est.voice[xo + k]!;
          const m = est.music[xo + k]!;
          const mask = (v * v + eps / 2) / (v * v + m * m + eps);
          avg += mask;
          re[k] = specRe[ch]![o + k]! * mask;
          im[k] = specIm[ch]![o + k]! * mask;
        }
        avg /= SEP_BINS;
        for (let k = SEP_BINS; k < HALF; k++) {
          re[k] = specRe[ch]![o + k]! * avg;
          im[k] = specIm[ch]![o + k]! * avg;
        }
        // The other half of the spectrum mirrors the first, for a real signal.
        for (let k = HALF; k < SEP_N; k++) {
          re[k] = re[SEP_N - k]!;
          im[k] = -im[SEP_N - k]!;
        }
        fft(re, im, true);
        const s0 = (f0 + t) * SEP_HOP - pad;
        for (let i = 0; i < SEP_N; i++) {
          const s = s0 + i;
          if (s >= 0 && s < len) dst[s] = dst[s]! + re[i]! * win[i]!;
        }
      }
    }
    onProgress?.(Math.min(1, (f0 + nf) / frames));
  }
  for (let ch = 0; ch < 2; ch++) {
    const d = out[ch]!;
    for (let s = 0; s < len; s++) d[s] = wsum[s]! > 1e-8 ? d[s]! / wsum[s]! : 0;
  }
  return out;
}

/** The rest of the sound once the voice is taken out. */
export function minus(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i]! - (b[i] ?? 0);
  return out;
}
