/**
 * Voice effects as small WebAudio graphs. The pitch part of Chipmunk, Deep and Monster is done by the time-stretch
 * (see stretch.ts); the graphs here add the colour: filters, distortion, echoes, rooms and wobble.
 * Works on a live AudioContext and an OfflineAudioContext alike.
 */
import type { ClipVoice } from '@clipora/core';

export interface VoiceChain {
  input: AudioNode;
  output: AudioNode;
  /** Oscillators and noise sources to start and stop with the clip. */
  sources: AudioScheduledSourceNode[];
  /** Seconds the effect rings on after the clip ends (echoes, rooms). */
  tail: number;
}

function shaper(ctx: BaseAudioContext, drive: number): WaveShaperNode {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }
  const ws = ctx.createWaveShaper();
  ws.curve = curve;
  ws.oversample = '2x';
  return ws;
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, freq: number, q = 0.707, gain = 0): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  f.gain.value = gain;
  return f;
}

function gain(ctx: BaseAudioContext, v: number): GainNode {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
}

function lfo(ctx: BaseAudioContext, freq: number, depth: number, target: AudioParam, sources: AudioScheduledSourceNode[]): void {
  const o = ctx.createOscillator();
  o.frequency.value = freq;
  const g = gain(ctx, depth);
  o.connect(g).connect(target);
  sources.push(o);
}

const halls = new WeakMap<BaseAudioContext, AudioBuffer>();
function hallImpulse(ctx: BaseAudioContext): AudioBuffer {
  let b = halls.get(ctx);
  if (b) return b;
  const sr = ctx.sampleRate;
  const len = Math.round(sr * 2.6);
  b = ctx.createBuffer(2, len, sr);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      d[i] = rnd() * Math.exp(-t * 2.4) * (t < 0.02 ? t / 0.02 : 1) * 0.5;
    }
  }
  halls.set(ctx, b);
  return b;
}

const crackles = new WeakMap<BaseAudioContext, AudioBuffer>();
function crackle(ctx: BaseAudioContext): AudioBuffer {
  let b = crackles.get(ctx);
  if (b) return b;
  const sr = ctx.sampleRate;
  b = ctx.createBuffer(1, sr * 2, sr);
  const d = b.getChannelData(0);
  let seed = 777;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < d.length; i++) {
    d[i] = (rnd() - 0.5) * 0.05;
    if (rnd() < 0.0006) d[i] = (rnd() - 0.5) * 1.2;
  }
  crackles.set(ctx, b);
  return b;
}

/** Builds the graph for a voice effect, mixing the effect in by its amount. */
export function buildVoice(ctx: BaseAudioContext, v: ClipVoice): VoiceChain {
  const a = Math.min(1, Math.max(0, v.amount));
  const input = gain(ctx, 1);
  const output = gain(ctx, 1);
  const sources: AudioScheduledSourceNode[] = [];
  let tail = 0;
  /** Sends input through `wet` (from its first to its last node), mixed with the dry sound. */
  const mix = (first: AudioNode, last: AudioNode, wetLevel: number, dryLevel: number) => {
    input.connect(gain(ctx, dryLevel)).connect(output);
    input.connect(first);
    last.connect(gain(ctx, wetLevel)).connect(output);
  };
  switch (v.id) {
    case 'chipmunk': {
      const f = filter(ctx, 'highshelf', 3000, 0.707, 3 * a);
      input.connect(f).connect(output);
      break;
    }
    case 'deep': {
      const f = filter(ctx, 'lowshelf', 220, 0.707, 5 * a);
      input.connect(f).connect(output);
      break;
    }
    case 'monster': {
      const f = filter(ctx, 'lowshelf', 180, 0.707, 7 * a);
      const s = shaper(ctx, 1 + a * 4);
      input.connect(f).connect(s).connect(gain(ctx, 0.8)).connect(output);
      break;
    }
    case 'robot': {
      // Ring modulation plus a short metallic comb.
      const ring = gain(ctx, 0);
      lfo(ctx, 55, 1, ring.gain, sources);
      const comb = ctx.createDelay(0.05);
      comb.delayTime.value = 0.009;
      const fb = gain(ctx, 0.55);
      ring.connect(comb).connect(fb).connect(comb);
      const sum = gain(ctx, 1);
      ring.connect(sum);
      comb.connect(sum);
      mix(ring, sum, a * 1.1, 1 - a);
      break;
    }
    case 'echo': {
      const d = ctx.createDelay(2);
      d.delayTime.value = 0.28;
      const fb = gain(ctx, 0.3 + 0.3 * a);
      d.connect(fb).connect(d);
      const lp = filter(ctx, 'lowpass', 4500);
      d.connect(lp);
      mix(d, lp, 0.75 * a, 1);
      tail = 2.5;
      break;
    }
    case 'hall': {
      const cv = ctx.createConvolver();
      cv.buffer = hallImpulse(ctx);
      mix(cv, cv, 0.9 * a, 1 - 0.35 * a);
      tail = 2.6;
      break;
    }
    case 'megaphone': {
      const hp = filter(ctx, 'highpass', 500 + 300 * a);
      const lp = filter(ctx, 'lowpass', 3600 - 600 * a);
      const pk = filter(ctx, 'peaking', 1800, 1.2, 6 * a);
      const s = shaper(ctx, 2 + 10 * a);
      hp.connect(lp).connect(pk).connect(s);
      const out = gain(ctx, 0.7);
      s.connect(out);
      mix(hp, out, a, 1 - a);
      break;
    }
    case 'telephone': {
      const hp = filter(ctx, 'highpass', 400, 0.9);
      const lp = filter(ctx, 'lowpass', 3000, 0.9);
      const s = shaper(ctx, 1.5 + 2 * a);
      hp.connect(lp).connect(s);
      mix(hp, s, a, 1 - a);
      break;
    }
    case 'radio': {
      const bp = filter(ctx, 'bandpass', 1300, 1.1);
      const s = shaper(ctx, 3 + 4 * a);
      bp.connect(s);
      const sum = gain(ctx, 1.4);
      s.connect(sum);
      const n = ctx.createBufferSource();
      n.buffer = crackle(ctx);
      n.loop = true;
      n.connect(gain(ctx, 0.5)).connect(sum);
      sources.push(n);
      mix(bp, sum, a, 1 - a);
      break;
    }
    case 'underwater': {
      const lp = filter(ctx, 'lowpass', 520, 1.5);
      lfo(ctx, 0.7, 180, lp.frequency, sources);
      const d = ctx.createDelay(0.05);
      d.delayTime.value = 0.008;
      lfo(ctx, 1.1, 0.003, d.delayTime, sources);
      lp.connect(d);
      mix(lp, d, a, 1 - a);
      break;
    }
    case 'vibrato': {
      const d = ctx.createDelay(0.05);
      d.delayTime.value = 0.006;
      lfo(ctx, 5.5, 0.0045 * a, d.delayTime, sources);
      input.connect(d).connect(output);
      break;
    }
    case 'tremolo': {
      const g = gain(ctx, 1 - 0.45 * a);
      lfo(ctx, 6, 0.45 * a, g.gain, sources);
      input.connect(g).connect(output);
      break;
    }
    default:
      input.connect(output);
  }
  return { input, output, sources, tail };
}
