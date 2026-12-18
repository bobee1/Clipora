/**
 * Linked clips: with linking on, a clip on any other track belongs to the main-track clip under its start, and
 * moves with it. Moving, trimming, deleting or reordering main-track clips carries the text, stickers, overlays and
 * sound above and below them along, so they stay on the moment they were placed on.
 */
import { clipEnd, fits, placeOnFreeTrack, mainTrack } from './timeline';
import type { Id, Project } from './types';

const EPS = 1e-6;

export function linkOn(p: Project): boolean {
  return p.linkClips === true;
}

export function setLinkClips(p: Project, on: boolean): void {
  if (on) p.linkClips = true;
  else delete p.linkClips;
}

/** Each linked clip's main-track clip: the one whose span holds the clip's start. Locked tracks keep their clips. */
export function linkedTo(p: Project): Map<Id, Id> {
  const main = mainTrack(p);
  const locked = new Set(p.tracks.filter((t) => t.locked).map((t) => t.id));
  const mains = p.clips.filter((c) => c.trackId === main.id).sort((a, b) => a.start - b.start);
  const out = new Map<Id, Id>();
  for (const c of p.clips) {
    if (c.trackId === main.id || locked.has(c.trackId)) continue;
    const m = mains.find((x) => x.start <= c.start + EPS && c.start < clipEnd(x) - EPS);
    if (m) out.set(c.id, m.id);
  }
  return out;
}

/**
 * After an edit from `before` to `after`, moves each linked clip the edit didn't move itself by as much as its
 * main-track clip moved. A clip whose main-track clip was deleted moves with the next main-track clip that's left
 * (so it stays with the flow of the video), or stays put at the end. A clip that would now overlap another on its
 * track moves to a free track. Returns how many clips moved.
 */
export function followMain(before: Project, after: Project): number {
  if (!linkOn(after) || !linkOn(before)) return 0;
  const links = linkedTo(before);
  if (!links.size) return 0;
  const mainB = mainTrack(before);
  const mainA = mainTrack(after);
  const startA = new Map(after.clips.filter((c) => c.trackId === mainA.id).map((c) => [c.id, c.start]));
  const mainsB = before.clips.filter((c) => c.trackId === mainB.id).sort((a, b) => a.start - b.start);
  const delta = new Map<Id, number>();
  for (let i = 0; i < mainsB.length; i++) {
    const m = mainsB[i]!;
    const s = startA.get(m.id);
    if (s !== undefined) {
      delta.set(m.id, s - m.start);
      continue;
    }
    let d = 0;
    for (let j = i + 1; j < mainsB.length; j++) {
      const n = startA.get(mainsB[j]!.id);
      if (n !== undefined) {
        d = n - mainsB[j]!.start;
        break;
      }
    }
    delta.set(m.id, d);
  }
  const was = new Map(before.clips.map((c) => [c.id, c]));
  const moved: typeof after.clips = [];
  for (const c of after.clips) {
    const mId = links.get(c.id);
    if (!mId) continue;
    const old = was.get(c.id)!;
    // The edit moved this clip itself (or moved it to another track): leave it as the edit put it.
    if (Math.abs(old.start - c.start) > EPS || old.trackId !== c.trackId) continue;
    const d = delta.get(mId) ?? 0;
    if (Math.abs(d) <= EPS) continue;
    c.start = Math.max(0, Math.round((c.start + d) * 1e6) / 1e6);
    moved.push(c);
  }
  moved.sort((a, b) => a.start - b.start);
  for (const c of moved) if (!fits(after, c.trackId, c.start, clipEnd(c), [c.id])) placeOnFreeTrack(after, c, c.trackId);
  return moved.length;
}
