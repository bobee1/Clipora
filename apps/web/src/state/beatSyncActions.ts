import {
  beatSync,
  clipById,
  clipsOnTrack,
  hasSound,
  mainTrack,
  musicBeats,
  placeOnBeats,
  splitOnBeats,
  type Clip,
  type Project,
} from '@clipora/core';
import { mediaDuration } from '../media/library';
import { edit, editor, toast } from './editor';

export type BeatMode = 'cut' | 'split' | 'place';

/** Sound clips beat sync can follow: anything with sound that isn't on the main track, music first. */
export function musicClips(p: Project): Clip[] {
  const main = mainTrack(p).id;
  return p.clips
    .filter((c) => hasSound(c) && c.trackId !== main)
    .sort((a, b) => Number(b.kind === 'audio') - Number(a.kind === 'audio') || Number(!!b.beats?.length) - Number(!!a.beats?.length) || a.start - b.start);
}

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** The clips a mode works on, from the selection: see the popover for the rules. */
export function beatTargets(p: Project, mode: BeatMode, selection: string[], scope: 'selected' | 'all'): string[] {
  const main = mainTrack(p).id;
  const sel = selection.map((id) => clipById(p, id)).filter((c): c is Clip => !!c);
  if (mode === 'place') return sel.filter((c) => c.trackId !== main).map((c) => c.id);
  if (mode === 'cut') {
    if (scope === 'all') return clipsOnTrack(p, main).map((c) => c.id);
    return sel.filter((c) => c.trackId === main).map((c) => c.id);
  }
  // Split: any picture clip that's selected (not the music itself).
  return sel.filter((c) => c.kind === 'video' || c.kind === 'image' || c.kind === 'color').map((c) => c.id);
}

/** Runs beat sync as one undoable step and says what happened. Returns true if anything changed. */
export function applyBeatSync(o: { mode: BeatMode; sourceId: string; every: number; scope: 'selected' | 'all' }): boolean {
  const s = editor.get();
  const p = s.project;
  const beats = musicBeats(p, o.sourceId);
  if (!beats.length) {
    toast('Find the beats in your music first');
    return false;
  }
  const ids = beatTargets(p, o.mode, s.selection, o.scope);
  if (!ids.length) {
    toast(o.mode === 'place' ? 'Select text, stickers or other clips above the main track to line up' : 'Select the clips to cut first');
    return false;
  }
  let msg = '';
  const changed = edit((d) => {
    if (o.mode === 'cut') {
      const r = beatSync(d, o.scope === 'all' ? null : ids, beats, o.every, mediaDuration);
      const parts = [`Cut ${plural(r.cut + r.shortened, 'clip')} to the beat`];
      if (r.shortened) parts.push(`${plural(r.shortened, 'video was', 'videos were')} too short for ${r.shortened === 1 ? 'its' : 'their'} beat, so ${r.shortened === 1 ? 'it ends' : 'they end'} on an earlier one`);
      if (r.left) parts.push(`${plural(r.left, 'clip')} past the last beat ${r.left === 1 ? 'was' : 'were'} left as ${r.left === 1 ? 'it was' : 'they were'}`);
      msg = r.cut + r.shortened ? parts.join('. ') : 'No beats fall after these clips start';
      return r.cut + r.shortened > 0;
    }
    if (o.mode === 'split') {
      const n = splitOnBeats(d, ids, beats, o.every);
      msg = n ? `Made ${plural(n, 'cut')} on the beat` : 'No beats fall inside the selected clips';
      return n > 0;
    }
    const n = placeOnBeats(d, ids, beats, o.every);
    msg = n ? `Lined up ${plural(n, 'clip')} on the beat` : 'Those clips already start on the beat';
    return n > 0;
  });
  if (msg) toast(msg);
  return changed;
}
