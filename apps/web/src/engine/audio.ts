import { clipEnd, hasKeys, sourceTime, speedAt, valueAt, type Clip, type Project } from '@clipora/core';
import { needsStretch, stretchedFor } from './stretch';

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

/**
 * Schedules every audible clip from timeline time `from`, starting at context time `when`.
 * Works on a live AudioContext (preview) and an OfflineAudioContext (export) alike.
 */
export function scheduleAudio(
  ctx: BaseAudioContext,
  dest: AudioNode,
  p: Project,
  from: number,
  when: number,
  bufferFor: (c: Clip) => AudioBuffer | undefined,
): Scheduled {
  const nodes: AudioBufferSourceNode[] = [];
  const muted = new Set(p.tracks.filter((t) => t.muted).map((t) => t.id));
  for (const c of p.clips) {
    if (c.kind !== 'audio' && c.kind !== 'video') continue;
    if (muted.has(c.trackId) || clipEnd(c) <= from) continue;
    const buf = bufferFor(c);
    if (!buf) continue;
    const localStart = Math.max(0, from - c.start);
    const startAt = when + Math.max(0, c.start - from);
    const span = c.duration - localStart;
    if (span <= 0) continue;
    const src = ctx.createBufferSource();
    let offset: number;
    let srcDur: number;
    if (needsStretch(c)) {
      // Rebuilt at timeline rate with its pitch kept: play it straight.
      const st = stretchedFor(c, buf);
      src.buffer = st;
      offset = localStart;
      srcDur = Math.min(span, st.duration - offset);
    } else {
      src.buffer = buf;
      offset = sourceTime(c, c.start + localStart);
      if (offset >= buf.duration) continue;
      srcDur = Math.min(sourceTime(c, clipEnd(c)) - offset, buf.duration - offset);
      if (c.speedCurve) {
        // The pitch follows the speed: the rate moves along the curve.
        const n = Math.max(2, Math.ceil(span * 60));
        const rates = new Float32Array(n);
        for (let i = 0; i < n; i++) rates[i] = speedAt(c, c.start + localStart + (span * i) / (n - 1));
        src.playbackRate.value = rates[0]!;
        src.playbackRate.setValueCurveAtTime(rates, startAt, span);
      } else src.playbackRate.value = c.speed;
    }
    if (srcDur <= 0) continue;
    const g = ctx.createGain();
    const animated = hasKeys(c.volume) || c.fadeIn > 0 || c.fadeOut > 0;
    if (!animated) {
      g.gain.value = clipGain(c, localStart);
    } else {
      const n = Math.max(2, Math.ceil(span * 100));
      const curve = new Float32Array(n);
      for (let i = 0; i < n; i++) curve[i] = clipGain(c, localStart + (span * i) / (n - 1));
      g.gain.value = curve[0]!;
      g.gain.setValueCurveAtTime(curve, startAt, span);
    }
    src.connect(g).connect(dest);
    src.start(startAt, offset);
    src.stop(startAt + span);
    nodes.push(src);
  }
  return {
    stop() {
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
