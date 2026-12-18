/** The equalizer and balance as WebAudio nodes, the same on a live AudioContext and an OfflineAudioContext. */
import { EQ_BANDS, EQ_Q, bandKind, eqActive, panGains, type Clip } from '@clipora/core';

export interface EqChain {
  input: AudioNode;
  output: AudioNode;
}

/** Filters for each band that is moved, then the balance; null when the clip has neither. */
export function buildEqPan(ctx: BaseAudioContext, c: Clip): EqChain | null {
  const nodes: AudioNode[] = [];
  if (eqActive(c.eq)) {
    c.eq.gains.forEach((g, i) => {
      if (Math.abs(g) < 0.05) return;
      const f = ctx.createBiquadFilter();
      f.type = bandKind(i);
      f.frequency.value = Math.min(EQ_BANDS[i]!, ctx.sampleRate / 2 - 1);
      f.Q.value = EQ_Q;
      f.gain.value = g;
      nodes.push(f);
    });
  }
  const pan = c.pan ?? 0;
  let tail: AudioNode | null = null;
  if (Math.abs(pan) >= 0.005) {
    // Balance: a mono sound is first spread to both sides, then the far side is turned down.
    const up = ctx.createGain();
    up.channelCount = 2;
    up.channelCountMode = 'explicit';
    up.channelInterpretation = 'speakers';
    const split = ctx.createChannelSplitter(2);
    const merge = ctx.createChannelMerger(2);
    const [l, r] = panGains(pan);
    const gl = ctx.createGain();
    const gr = ctx.createGain();
    gl.gain.value = l;
    gr.gain.value = r;
    up.connect(split);
    split.connect(gl, 0).connect(merge, 0, 0);
    split.connect(gr, 1).connect(merge, 0, 1);
    nodes.push(up);
    tail = merge;
  }
  if (!nodes.length) return null;
  for (let i = 1; i < nodes.length; i++) nodes[i - 1]!.connect(nodes[i]!);
  return { input: nodes[0]!, output: tail ?? nodes[nodes.length - 1]! };
}
