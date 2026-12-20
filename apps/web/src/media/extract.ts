import type { BufferTarget } from 'mediabunny';
import { wavFile } from '../export/encode';
import { SAMPLE_RATE } from './library';

/** "Beach day.mp4" becomes "Beach day (sound)". */
export function soundName(videoName: string): string {
  const base = videoName.replace(/\.[a-z0-9]{2,5}$/i, '').trim() || 'Video';
  return `${base} (sound)`;
}

export interface ExtractedSound {
  file: File;
  /** 'copied' keeps the video's own encoded sound, untouched; 'wav' had to decode it. */
  how: 'copied' | 'wav';
}

/**
 * Takes the sound out of a video file as an audio file. The sound is copied as it is, with no re-encoding, into an
 * .m4a, so it is exact and small; when the browser can't copy it, the decoded sound is written as a WAV instead.
 * Null when the video has no sound.
 */
export async function extractSound(video: Blob, videoName: string, decoded?: AudioBuffer): Promise<ExtractedSound | null> {
  const name = soundName(videoName);
  try {
    const { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } = await import('mediabunny');
    const input = new Input({ source: new BlobSource(video), formats: ALL_FORMATS });
    const track = await input.getPrimaryAudioTrack();
    if (!track) return null;
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    const conv = await Conversion.init({ input, output, video: { discard: true }, showWarnings: false });
    if (conv.isValid) {
      await conv.execute();
      const buf = (output.target as BufferTarget).buffer;
      if (buf && buf.byteLength > 0) return { file: new File([buf], `${name}.m4a`, { type: 'audio/mp4' }), how: 'copied' };
    }
  } catch {
    // fall through to decoding
  }
  let sound = decoded;
  if (!sound) {
    try {
      const ctx = new OfflineAudioContext(2, 1, SAMPLE_RATE);
      sound = await ctx.decodeAudioData(await video.arrayBuffer());
    } catch {
      return null;
    }
  }
  if (!sound || sound.length === 0) return null;
  return { file: new File([wavFile(sound)], `${name}.wav`, { type: 'audio/wav' }), how: 'wav' };
}
