import {
  addClip,
  addTrack,
  clipById,
  clipEnd,
  constant,
  createClip,
  setVisualizer,
  soundClips,
  type Clip,
  type ClipVisualizer,
  type Project,
  type VisualizerStyle,
} from '@clipora/core';
import { edit, editor, getPlayhead, toast } from './editor';
import { prefs } from './prefs';
import { getMedia } from '../media/library';

export const hasSound = (id: string) => !!getMedia(id)?.audio || !!getMedia(id)?.asset.hasAudio;

/** Where a visualizer of this style sits to start: a strip low in the frame, or a ring in the middle. */
function startY(style: VisualizerStyle): number {
  return style === 'ring' ? 0 : 0.3;
}

/** The stretch of the project that has sound, from `at` on: from the playhead to the end of the last sound. */
function soundSpan(p: Project, at: number): number {
  const end = Math.max(0, ...soundClips(p, hasSound).map(clipEnd));
  return end > at + 0.5 ? end - at : 0;
}

/**
 * Adds a visualizer on an overlay track and selects it. With `follow`, it follows that clip's sound and covers it;
 * otherwise it follows all sound from the playhead (or `at`) to the end of the last sound, or a few seconds.
 */
export function addVisualizer(style: VisualizerStyle, opts: { at?: number; trackId?: string; newTrack?: boolean; follow?: string } = {}): void {
  const p = editor.get().project;
  const f = opts.follow ? clipById(p, opts.follow) : undefined;
  const at = f ? f.start : (opts.at ?? getPlayhead());
  const duration = f ? f.duration : soundSpan(p, at) || prefs().text;
  const clip = createClip('visualizer', { name: 'Visualizer', duration, visualizer: { style, ...(f ? { source: f.id } : {}) } });
  clip.transform.y = constant(startY(style));
  edit((d: Project) => {
    const trackId = opts.newTrack ? addTrack(d, 'overlay').id : opts.trackId;
    addClip(d, clip, { at, trackId, toMain: false });
  }, [clip.id]);
  editor.set({ inspectorTab: 'visualizer' });
  if (!soundClips(p, hasSound).length) toast('Add music or a video with sound for the visualizer to move with');
}

/** Changes one visualizer's settings, as one undo step. */
export function setVisualizerValue(id: string, patch: Partial<ClipVisualizer>): void {
  edit((d) => {
    const c = clipById(d, id);
    if (c) setVisualizer(c, patch);
  });
}

/** Changes the style; a ring and a strip have different shapes, so the clip moves to that style's usual place. */
export function setVisualizerStyle(id: string, style: VisualizerStyle): void {
  edit((d) => {
    const c = clipById(d, id);
    if (!c || c.kind !== 'visualizer' || c.visualizer?.style === style) return;
    const wasRing = c.visualizer?.style === 'ring';
    setVisualizer(c, { style });
    if (wasRing !== (style === 'ring') && c.transform.y.keys === undefined) c.transform.y = constant(startY(style));
  });
}

/** Lines the visualizer up with the sound it follows: the one clip, or all sound in the project. */
export function fitVisualizerToSound(id: string): void {
  const p = editor.get().project;
  const c = clipById(p, id);
  if (!c?.visualizer) return;
  const src = soundClips(p, hasSound).filter((x) => c.visualizer!.source === 'all' || x.id === c.visualizer!.source);
  if (!src.length) {
    toast('There is no sound for it to line up with');
    return;
  }
  const start = Math.min(...src.map((x) => x.start));
  const end = Math.max(...src.map(clipEnd));
  edit((d) => {
    const v = clipById(d, id);
    if (!v) return;
    const others = d.clips.filter((x) => x.trackId === v.trackId && x.id !== v.id);
    // Stay on this track if the stretch is free there; otherwise go to a new overlay track.
    if (others.some((x) => x.start < end - 1e-6 && clipEnd(x) > start + 1e-6)) v.trackId = addTrack(d, 'overlay').id;
    v.start = start;
    v.duration = end - start;
  });
}

/** Clips a visualizer can follow, for the Follow menu. */
export function followable(p: Project): Clip[] {
  return soundClips(p, hasSound);
}
