/**
 * Fit a song to a length: finds the song's bars (from the music library's tempo, or from the beats heard in the file),
 * plans which whole bars to take out or play again, and lays the result out in one undo step.
 */
import { BEATS_PER_BAR, applyFit, clipById, detectBeats, gridFromBeats, musicById, planFit, videoLengthFrom, type Clip, type FitPlan, type Id } from '@clipora/core';
import { getMedia } from '../media/library';
import { edit, editor, toast } from './editor';

interface SongBars {
  bar: number;
  downbeat: number;
  buffer?: AudioBuffer;
}

const barsCache = new Map<string, SongBars | null>();

function mono(b: AudioBuffer): Float32Array {
  const out = new Float32Array(b.length);
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < d.length; i++) out[i]! += d[i]! / b.numberOfChannels;
  }
  return out;
}

/** The song's bar length and a downbeat, or null when no steady beat is heard. */
export function songBars(mediaId: string): SongBars | null {
  if (barsCache.has(mediaId)) return barsCache.get(mediaId)!;
  const m = getMedia(mediaId);
  if (!m) return null;
  let out: SongBars | null = null;
  const def = m.asset.music ? musicById(m.asset.music) : undefined;
  if (def) out = { bar: (BEATS_PER_BAR * 60) / def.bpm, downbeat: 0, buffer: m.audio };
  else if (m.audio) {
    const beats = detectBeats(mono(m.audio), m.audio.sampleRate, 1);
    const g = gridFromBeats(beats);
    // A steady beat has to run through most of the song, not just a few hits.
    if (g && beats.length >= (m.audio.duration / g.period) * 0.3) out = { bar: g.period * BEATS_PER_BAR, downbeat: g.phase, buffer: m.audio };
  }
  barsCache.set(mediaId, out);
  return out;
}

/** How alike the sound is just before and just after two places in the file: lower means a smoother join. */
function seamScore(b: AudioBuffer | undefined): (a: number, c: number) => number {
  if (!b) return () => 0;
  const d = b.getChannelData(0);
  const sr = b.sampleRate;
  const rms = (t0: number, t1: number) => {
    const i0 = Math.max(0, Math.round(t0 * sr));
    const i1 = Math.min(d.length, Math.round(t1 * sr));
    let s = 0;
    for (let i = i0; i < i1; i++) s += d[i]! * d[i]!;
    return Math.sqrt(s / Math.max(1, i1 - i0));
  };
  const w = 0.2;
  return (a, c) => {
    const before = Math.abs(rms(a - w, a) - rms(c - w, c));
    const after = Math.abs(rms(a, a + w) - rms(c, c + w));
    const ref = rms(a - w, a + w) + rms(c - w, c + w) + 1e-4;
    return (before + after) / ref;
  };
}

/** Whether the clip can be fitted, and why not. */
export function fitBlock(c: Clip): string | null {
  if (c.kind !== 'audio' || !c.mediaId) return 'Only sound clips can be fitted.';
  if (c.tts) return 'Speech made from text keeps its own length.';
  if (c.speedCurve || Math.abs(c.speed - 1) > 1e-6) return 'Set the speed back to 1x to fit the song.';
  return null;
}

/** The song as it can be fitted: from where the clip starts in the file to the end of the file. */
export function songSpan(c: Clip): { start: number; end: number } | null {
  const a = c.mediaId ? getMedia(c.mediaId)?.asset : undefined;
  if (!a) return null;
  return { start: c.inPoint, end: a.duration };
}

export function planFor(c: Clip, target: number): FitPlan | null {
  const span = songSpan(c);
  if (!span || !c.mediaId) return null;
  const bars = songBars(c.mediaId);
  if (!bars) return planFit(span.start, span.end, target, 0, 0);
  return planFit(span.start, span.end, target, bars.bar, bars.downbeat, seamScore(bars.buffer));
}

const s1 = (v: number) => `${v.toFixed(1)} s`;

/** Fits the clip's song to `target` seconds. Returns the plan used, or null when nothing changed. */
export function fitSong(clipId: Id, target: number): FitPlan | null {
  const c = clipById(editor.get().project, clipId);
  if (!c) return null;
  const why = fitBlock(c);
  if (why) {
    toast(why, 4000);
    return null;
  }
  const plan = planFor(c, target);
  if (!plan) return null;
  let ids: Id[] | null = null;
  edit((d) => !!(ids = applyFit(d, clipId, plan)), [clipId]);
  if (!ids) {
    toast('Something comes after this song on its track. Move it, or the song, to make room.', 5000);
    return null;
  }
  const what =
    plan.bars > 0
      ? `took out ${plan.bars} ${plan.bars === 1 ? 'bar' : 'bars'} from the middle`
      : plan.bars < 0
        ? `played ${-plan.bars} ${plan.bars === -1 ? 'bar' : 'bars'} of the middle twice`
        : plan.endFade > 0
          ? 'it ends early with a fade'
          : 'it plays as it is';
  const fade = plan.bars !== 0 && plan.endFade > 0 ? `, and it fades out over the last ${s1(plan.endFade)}` : '';
  const steady = songBars(c.mediaId!) ? '' : ' No steady beat was heard, so it just ends early.';
  toast(`Fitted to ${s1(plan.length)}: ${what}${fade}.${plan.bars === 0 ? steady : ''}`, 5000);
  return plan;
}

/** Fits the song to the rest of the video from where it starts. */
export function fitToVideo(clipId: Id): FitPlan | null {
  const p = editor.get().project;
  const c = clipById(p, clipId);
  if (!c) return null;
  return fitSong(clipId, videoLengthFrom(p, c.start));
}
