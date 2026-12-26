/** The Media panel's Collage: several photos or clips in one frame, added to the timeline or saved as a photo. */
import { buildCollage, createProject, type CollageItem, type CollageOptions, type Project } from '@clipora/core';
import { allMedia, getMedia } from '../media/library';
import { edit, editor, toast } from './editor';
import { player } from '../engine/player';
import { renderStill } from '../export/encode';
import { saveFile } from '../platform/downloads';
import { mediaSize } from '../ui/LayoutPanel';

/** Photos and videos that can go into a collage, oldest first. */
export function collageMedia() {
  return allMedia().filter((m) => (m.asset.kind === 'video' || m.asset.kind === 'image') && !m.asset.derived && !m.asset.placeholder);
}

/** The picked media as collage items, in the order picked. */
export function collageItems(ids: string[]): CollageItem[] {
  const out: CollageItem[] = [];
  for (const id of ids) {
    const m = getMedia(id);
    if (!m) continue;
    out.push({ mediaId: id, kind: m.asset.kind === 'video' ? 'video' : 'image', name: m.asset.name, duration: m.asset.kind === 'video' ? m.asset.duration : undefined });
  }
  return out;
}

/** Adds the collage at the end of the timeline. Returns true when it was added. */
export function makeCollage(o: CollageOptions): boolean {
  let at = 0;
  let pictures: string[] = [];
  let why = '';
  const done = edit((p) => {
    const r = buildCollage(p, o, mediaSize);
    if ('why' in r) {
      why = r.why;
      return false;
    }
    at = r.at;
    pictures = r.pictures;
  });
  if (!done) {
    if (why) toast(why);
    return false;
  }
  editor.set({ selection: pictures });
  player.seek(at + Math.min(o.duration - 0.1, o.stagger * (o.items.length - 1) + 0.6));
  toast(`Added the collage at ${at.toFixed(1)} s. The Layout tab changes its spacing and order.`);
  return true;
}

/** The collage on its own, in a project the size of the open one, as it looks once every picture is in. */
function collageProject(o: CollageOptions): { p: Project; t: number } | { why: string } {
  const cur = editor.get().project;
  const p = createProject('Collage', cur.ratio);
  p.width = cur.width;
  p.height = cur.height;
  p.fps = cur.fps;
  const r = buildCollage(p, { ...o, stagger: 0 }, mediaSize);
  if ('why' in r) return r;
  return { p, t: r.at + Math.min(o.duration - 0.05, 0.5) };
}

/** A small picture of the collage for the panel. */
export async function collagePreview(o: CollageOptions, width: number): Promise<Blob | null> {
  const c = collageProject(o);
  if ('why' in c) return null;
  const h = Math.max(2, Math.round((width * c.p.height) / c.p.width / 2) * 2);
  return renderStill(c.p, c.t, width, h, 'image/jpeg', 0.85);
}

/** Saves the collage as a PNG photo at the project's full size. */
export async function saveCollagePhoto(o: CollageOptions): Promise<string | null> {
  const c = collageProject(o);
  if ('why' in c) {
    toast(c.why);
    return null;
  }
  const name = `${(editor.get().project.name || 'Clipora').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Clipora'} collage.png`;
  try {
    const blob = await renderStill(c.p, c.t, c.p.width, c.p.height, 'image/png');
    const r = await saveFile(name, blob);
    if (r === 'saved' || r === 'downloaded') {
      toast(`Saved ${name}`);
      return name;
    }
    toast(r === 'declined' ? 'Saving was cancelled.' : r === 'busy' ? 'Another save is still open. Finish it, then try again.' : 'This page could not save the file.', 4000);
  } catch (e) {
    toast('Could not save the collage: ' + (e as Error).message, 5000);
  }
  return null;
}
