/**
 * The cover: the picture apps show before a video plays. It is a frame of the video or a picture of the user's, with
 * an optional title in plain letters or a word art style. It is drawn by turning it into a tiny project of its own
 * (the picture, then the title), so the cover looks exactly like the editor's own text.
 */
import { defaultTransform, createClip, defaultText } from './project';
import { constant } from './keyframes';
import { coverScale } from './reframe';
import { applyWordArt } from './wordart';
import { coverTime, tidyCover } from './export';
import type { Clip, CoverTitle, Project } from './types';

export const COVER_TITLE_DEFAULT: CoverTitle = { text: '', look: null, font: 'Inter', size: 150, y: 0.5 };
export const COVER_SIZE_MIN = 60;
export const COVER_SIZE_MAX = 320;

/** Uses one of the user's pictures as the cover (null goes back to a frame of the video). */
export function setCoverPicture(p: Project, mediaId: string | null): void {
  const c = { ...(p.cover ?? { t: 0 }) };
  if (mediaId) c.mediaId = mediaId;
  else delete c.mediaId;
  p.cover = c;
  tidyCover(p);
}

/** Sets the title over the cover; null or an empty text takes it off. */
export function setCoverTitle(p: Project, title: Partial<CoverTitle> | null): void {
  const c = { ...(p.cover ?? { t: 0 }) };
  if (title === null) delete c.title;
  else {
    const t: CoverTitle = { ...COVER_TITLE_DEFAULT, ...c.title, ...title };
    t.size = Math.round(Math.min(COVER_SIZE_MAX, Math.max(COVER_SIZE_MIN, t.size)));
    t.y = Math.round(Math.min(0.92, Math.max(0.08, t.y)) * 1000) / 1000;
    if (t.text.trim() || title.text === undefined) c.title = t;
    else delete c.title;
  }
  p.cover = c;
  tidyCover(p);
}

/** Shows the cover as the first frame of exports, or not. */
export function setCoverFirst(p: Project, on: boolean): void {
  const c = { ...(p.cover ?? { t: 0 }) };
  if (on) c.first = true;
  else delete c.first;
  p.cover = c;
  tidyCover(p);
}

/** True when the cover is more than a frame of the video as it is. */
export function coverIsDesigned(p: Project): boolean {
  return !!(p.cover?.mediaId || p.cover?.title?.text.trim());
}

/**
 * The cover as a project to draw at time `t`: the video itself at the cover frame (or the user's picture filling
 * the frame), with the title on top. `size` gives a picture's size in pixels; a picture it can't size is left out.
 */
export function coverScene(p: Project, size: (mediaId: string) => { w: number; h: number } | undefined): { project: Project; t: number } {
  const c = p.cover;
  const q: Project = JSON.parse(JSON.stringify(p)) as Project;
  let t = coverTime(p);
  const main = q.tracks.find((x) => x.kind === 'main') ?? q.tracks[0];
  const pic = c?.mediaId ? size(c.mediaId) : undefined;
  if (c?.mediaId && pic && main) {
    const clip = createClip('image', { mediaId: c.mediaId, duration: 1 });
    clip.trackId = main.id;
    clip.transform.scale = constant(coverScale(q, clip, pic.w, pic.h));
    q.clips = [clip];
    q.tracks = [main];
    t = 0;
  }
  const title = c?.title;
  if (title?.text.trim()) {
    // a track of its own on top, so the title is above everything
    const track = { id: 'cover-title', kind: 'overlay' as const, locked: false, hidden: false, muted: false };
    q.tracks.unshift(track);
    const style = { ...defaultText(title.text), font: title.font, size: title.size };
    applyWordArt(style, title.look);
    const text: Clip = createClip('text', { text: style, start: t, duration: 1 });
    text.start = Math.max(0, t - 0.5);
    text.trackId = track.id;
    text.transform = defaultTransform();
    text.transform.y = constant(title.y - 0.5);
    delete text.anim;
    q.clips.push(text);
  }
  return { project: q, t };
}
