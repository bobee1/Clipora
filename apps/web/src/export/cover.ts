/** Draws the project's cover picture: a frame of the video or the user's picture, with its title. */
import { coverScene, type Project } from '@clipora/core';
import { getMedia } from '../media/library';
import { renderStill } from './encode';

function pictureSize(id: string): { w: number; h: number } | undefined {
  const m = getMedia(id);
  return m && m.asset.width > 0 && m.asset.height > 0 ? { w: m.asset.width, h: m.asset.height } : undefined;
}

export function coverSceneOf(p: Project) {
  return coverScene(p, pictureSize);
}

/** The cover as a picture file, `width` x `height`. */
export function renderCover(p: Project, width: number, height: number, type = 'image/jpeg'): Promise<Blob> {
  const s = coverSceneOf(p);
  return renderStill(s.project, s.t, width, height, type);
}

/** The cover ready to draw as an export's first frame. */
export async function coverBitmap(p: Project, width: number, height: number): Promise<ImageBitmap> {
  return createImageBitmap(await renderCover(p, width, height, 'image/png'));
}
