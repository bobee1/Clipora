/**
 * Auto ducking on the sound side: where each clip has sound (read once per buffer and kept), and the gain curve that
 * turns a ducking clip down while the others speak. Sound effects from the library don't count as speech.
 */
import { DUCK_HOP, duckAmount, duckGains, soundActivity, type Activity, type Clip, type Project } from '@clipora/core';
import { getMedia } from '../media/library';
import { denoised } from './cleanup';

const cache = new WeakMap<AudioBuffer, Activity>();

/** Where a buffer has sound, from all its channels mixed down. */
export function bufferActivity(buf: AudioBuffer): Activity {
  let a = cache.get(buf);
  if (a) return a;
  const n = buf.length;
  const mono = new Float32Array(n);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) mono[i] += d[i]! / buf.numberOfChannels;
  }
  a = soundActivity(mono, buf.sampleRate, DUCK_HOP);
  cache.set(buf, a);
  return a;
}

export const isSpeechSource = (c: Clip) => !getMedia(c.mediaId)?.asset.sfx;

/** The activity of a trigger clip as it is heard: after noise reduction when that is on. */
export function clipActivity(c: Clip, bufferFor: (c: Clip) => AudioBuffer | undefined): Activity | undefined {
  const raw = bufferFor(c);
  if (!raw) return undefined;
  return bufferActivity(c.denoise ? denoised(raw, c.denoise) : raw);
}

/**
 * How far down a ducking clip is (0 to 1) from timeline time `from` for `span` seconds, in DUCK_HOP steps.
 * Null when the clip doesn't duck or nothing it listens to has sound in that range.
 */
export function duckAmountFor(
  p: Project,
  c: Clip,
  from: number,
  span: number,
  bufferFor: (c: Clip) => AudioBuffer | undefined = (x) => getMedia(x.mediaId)?.audio,
): Float32Array | null {
  if (!c.duck) return null;
  const amt = duckAmount(p, c, (t) => clipActivity(t, bufferFor), from, span, DUCK_HOP, isSpeechSource);
  return amt.some((v) => v > 0) ? amt : null;
}

/** The ducking gain at a point inside the range duckAmountFor read, blending between its steps. */
export function duckGainAt(gains: Float32Array, dt: number): number {
  const x = dt / DUCK_HOP;
  const i = Math.max(0, Math.min(gains.length - 1, Math.floor(x)));
  const j = Math.min(gains.length - 1, i + 1);
  const f = Math.max(0, Math.min(1, x - i));
  return gains[i]! * (1 - f) + gains[j]! * f;
}

export { duckGains };
