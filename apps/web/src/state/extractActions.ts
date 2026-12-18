import type { MediaAsset } from '@clipora/core';
import { extractSound } from '../media/extract';
import { allMedia, getMedia, kindOf } from '../media/library';
import { app, importFiles } from './actions';
import { toast } from './editor';

/** The audio file already taken out of a video in this project, if any. */
export function extractedFrom(videoId: string): MediaAsset | undefined {
  return allMedia().find((m) => m.asset.kind === 'audio' && m.asset.fromVideo === videoId)?.asset;
}

/** Videos in this project that have sound to take out. */
export function videosWithSound(): MediaAsset[] {
  return allMedia()
    .map((m) => m.asset)
    .filter((a) => a.kind === 'video' && a.hasAudio && !a.derived && !a.placeholder);
}

async function keep(file: File, fromVideo?: string): Promise<MediaAsset | undefined> {
  const [a] = await importFiles([file], {
    quiet: true,
    busy: 'Taking out the sound',
    tweak: (asset) => {
      if (fromVideo) asset.fromVideo = fromVideo;
    },
  });
  return a;
}

/**
 * Extract audio from video files picked on the device: only their sound is added, to Your audio. The video itself
 * isn't imported.
 */
export async function extractFromFiles(files: File[]): Promise<MediaAsset[]> {
  const out: MediaAsset[] = [];
  for (const f of files) {
    if (kindOf(f) !== 'video') {
      toast(`${f.name} isn't a video. Pick a video to take its sound.`, 5000);
      continue;
    }
    app.set({ busy: 'Taking out the sound' });
    let got;
    try {
      got = await extractSound(f, f.name);
    } finally {
      app.set({ busy: null });
    }
    if (!got) {
      toast(`${f.name} has no sound to take out.`, 5000);
      continue;
    }
    const a = await keep(got.file);
    if (a) out.push(a);
  }
  if (out.length) toast(out.length === 1 ? `Sound saved as ${out[0]!.name}` : `Sound taken out of ${out.length} videos`);
  return out;
}

/** Extract audio from a video already in the project. A second time gives back the one made before. */
export async function extractFromMedia(videoId: string): Promise<MediaAsset | undefined> {
  const done = extractedFrom(videoId);
  if (done) {
    toast(`Its sound is already in Your audio as ${done.name}`);
    return done;
  }
  const m = getMedia(videoId);
  if (!m || m.asset.kind !== 'video') return undefined;
  app.set({ busy: 'Taking out the sound' });
  let got;
  try {
    got = await extractSound(m.blob, m.asset.name, m.audio);
  } finally {
    app.set({ busy: null });
  }
  if (!got) {
    toast(`${m.asset.name} has no sound to take out.`, 5000);
    return undefined;
  }
  const a = await keep(got.file, videoId);
  if (a) toast(`Sound saved as ${a.name}`);
  return a;
}
