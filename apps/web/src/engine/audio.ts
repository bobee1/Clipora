import { clipEnd, COMPOUND_DEPTH, hasKeys, innerScene, levelsLoudness, normalizeGain, soundBlend, sourceTime, speedAt, valueAt, voicePitch, type Clip, type Project, type SoundRoom } from '@clipora/core';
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
  const mainId = p.tracks.find((t) => t.kind === 'main')?.id;
  // The sound each main-track clip's file has beyond its ends, for running on under a transition. Clips whose sound
  // is rebuilt (pitch kept at another speed, a speed curve, a voice pitch) keep to their own length.
  const roomOf = (x: Clip): SoundRoom => {
    const none = { before: 0, after: 0 };
    if ((x.kind !== 'video' && x.kind !== 'audio') || x.muted || x.speedCurve || needsStretch(x) || voicePitch(x) !== 1) return none;
    const b = bufferFor(x);
    if (!b) return none;
    const sp = x.speed || 1;
    return { before: Math.max(0, x.inPoint / sp), after: Math.max(0, (b.duration - sourceTime(x, clipEnd(x))) / sp) };
  };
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
    // Across a transition the sound runs on past the cut (or starts before it) and cross-fades with the other clip.
    const blend = c.trackId === mainId ? soundBlend(p, c, roomOf) : null;
    const before = blend?.before ?? 0;
    const after = blend?.after ?? 0;
    if (c.muted || muted.has(c.trackId) || clipEnd(c) + after <= from || c.start - before >= until) continue;
    const raw = bufferFor(c);
    if (!raw) continue;
    const buf = cleanedFor(c, raw);
    // Clip-local time where the sound starts; below 0 while it plays early under a transition.
    const localStart = Math.max(-before, from - c.start);
    const startAt = when + (c.start + localStart - from);
    const span = Math.min(c.duration + after, until - c.start) - localStart;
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
      offset = Math.max(0, sourceTime(c, c.start + localStart));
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
    const animated = hasKeys(c.volume) || c.fadeIn > 0 || c.fadeOut > 0 || !!duck || !!blend;
    if (!animated) {
      g.gain.value = clipGain(c, localStart) * level;
    } else {
      const n = Math.max(2, Math.ceil(span * 100));
      const curve = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const dt = (span * i) / (n - 1);
        const lt = localStart + dt;
        // Past either end (under a transition) the volume holds its edge value.
        const own = clipGain(c, Math.min(c.duration, Math.max(0, lt)));
        curve[i] = own * level * (duck ? duckGainAt(duck, dt) : 1) * (blend ? blend.gain(c.start + lt) : 1);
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
