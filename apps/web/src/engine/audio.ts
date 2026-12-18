import { clipEnd, COMPOUND_DEPTH, hasKeys, innerScene, levelsLoudness, normalizeGain, sourceTime, speedAt, valueAt, voicePitch, type Clip, type Project } from '@clipora/core';
import { needsStretch, stretchedFor } from './stretch';
import { cleanedFor, clipRms } from './cleanup';
import { buildVoice } from './voice';
import { buildEqPan } from './equalizer';
import { duckAmountFor, duckGainAt, duckGains } from './ducking';

/** Gain of a clip at clip-local time lt: its volume curve times its fades. */
export function clipGain(c: Clip, lt: number): number {
  let g = valueAt(c.volume, lt);
  if (c.fadeIn > 0 && lt < c.fadeIn) g *= Math.max(0, lt / c.fadeIn);
  const rem = c.duration - lt;
  if (c.fadeOut > 0 && rem < c.fadeOut) g *= Math.max(0, rem / c.fadeOut);
  return Math.max(0, g);
}

export interface Scheduled {
  stop(): void;
}

/** A gain that follows a clip's volume and fades over `span` seconds from clip-local time `lt`, starting at `at`. */
function clipGainNode(ctx: BaseAudioContext, c: Clip, lt: number, span: number, at: number): GainNode {
  const g = ctx.createGain();
  if (!hasKeys(c.volume) && c.fadeIn <= 0 && c.fadeOut <= 0) {
    g.gain.value = clipGain(c, lt);
    return g;
  }
  const n = Math.max(2, Math.ceil(span * 100));
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) curve[i] = clipGain(c, lt + (span * i) / (n - 1));
  g.gain.value = curve[0]!;
  g.gain.setValueCurveAtTime(curve, at, span);
  return g;
}

/**
 * Schedules every audible clip from timeline time `from`, starting at context time `when`, and stops them at timeline
 * time `until`. Works on a live AudioContext (preview) and an OfflineAudioContext (export) alike.
 * A compound clip's contents play through one gain that follows the compound's own volume and fades.
 */
export function scheduleAudio(
  ctx: BaseAudioContext,
  dest: AudioNode,
  p: Project,
  from: number,
  when: number,
  bufferFor: (c: Clip) => AudioBuffer | undefined,
  until = Infinity,
  depth = 0,
): Scheduled {
  const nodes: AudioScheduledSourceNode[] = [];
  const inner: Scheduled[] = [];
  const muted = new Set(p.tracks.filter((t) => t.muted).map((t) => t.id));
  for (const c of p.clips) {
    if (c.kind === 'compound') {
      if (c.muted || muted.has(c.trackId) || clipEnd(c) <= from || c.start >= until || depth >= COMPOUND_DEPTH) continue;
      const lt = Math.max(0, from - c.start);
      const at = when + Math.max(0, c.start - from);
      const span = Math.min(clipEnd(c), until) - Math.max(from, c.start);
      if (span <= 0) continue;
      const g = clipGainNode(ctx, c, lt, span, at);
      g.connect(dest);
      inner.push(scheduleAudio(ctx, g, innerScene(p, c), Math.max(from, c.start), at, bufferFor, Math.min(clipEnd(c), until), depth + 1));
      continue;
    }
    if (c.kind !== 'audio' && c.kind !== 'video') continue;
    if (c.muted || muted.has(c.trackId) || clipEnd(c) <= from || c.start >= until) continue;
    const raw = bufferFor(c);
    if (!raw) continue;
    const buf = cleanedFor(c, raw);
    const localStart = Math.max(0, from - c.start);
    const startAt = when + Math.max(0, c.start - from);
    const span = Math.min(c.duration, until - c.start) - localStart;
    if (span <= 0) continue;
    const src = ctx.createBufferSource();
    const k = voicePitch(c);
    let offset: number;
    if (needsStretch(c) || k !== 1) {
      // Rebuilt to line up with the timeline at rate k, so the pitch is kept (k = 1) or moved by the voice effect.
      const st = stretchedFor(c, buf, k);
      src.buffer = st;
      src.playbackRate.value = k;
      offset = localStart * k;
      if (offset >= st.duration) continue;
    } else {
      src.buffer = buf;
      offset = sourceTime(c, c.start + localStart);
      if (offset >= buf.duration) continue;
      if (c.speedCurve) {
        // The pitch follows the speed: the rate moves along the curve.
        const n = Math.max(2, Math.ceil(span * 60));
        const rates = new Float32Array(n);
        for (let i = 0; i < n; i++) rates[i] = speedAt(c, c.start + localStart + (span * i) / (n - 1));
        src.playbackRate.value = rates[0]!;
        src.playbackRate.setValueCurveAtTime(rates, startAt, span);
      } else src.playbackRate.value = c.speed;
    }
    const g = ctx.createGain();
    const level = levelsLoudness(c) ? normalizeGain(clipRms(c, buf)) : 1;
    // Auto ducking: turned down while other clips speak.
    const amt = c.duck ? duckAmountFor(p, c, c.start + localStart, span, bufferFor) : null;
    const duck = amt ? duckGains(amt, c.duck!.db) : null;
    const animated = hasKeys(c.volume) || c.fadeIn > 0 || c.fadeOut > 0 || !!duck;
    if (!animated) {
      g.gain.value = clipGain(c, localStart) * level;
    } else {
      const n = Math.max(2, Math.ceil(span * 100));
      const curve = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const dt = (span * i) / (n - 1);
        curve[i] = clipGain(c, localStart + dt) * level * (duck ? duckGainAt(duck, dt) : 1);
      }
      g.gain.value = curve[0]!;
      g.gain.setValueCurveAtTime(curve, startAt, span);
    }
    // Equalizer and balance sit between the volume and the voice effect.
    const eq = buildEqPan(ctx, c);
    const out = eq ? eq.output : g;
    if (eq) g.connect(eq.input);
    if (c.voice) {
      const v = buildVoice(ctx, c.voice);
      src.connect(g);
      out.connect(v.input);
      v.output.connect(dest);
      for (const o of v.sources) {
        o.start(startAt);
        o.stop(startAt + span + v.tail);
        nodes.push(o);
      }
    } else {
      src.connect(g);
      out.connect(dest);
    }
    src.start(startAt, offset);
    src.stop(startAt + span);
    nodes.push(src);
  }
  return {
    stop() {
      for (const s of inner) s.stop();
      inner.length = 0;
      for (const n of nodes) {
        try {
          n.stop();
          n.disconnect();
        } catch {
          /* already stopped */
        }
      }
      nodes.length = 0;
    },
  };
}
