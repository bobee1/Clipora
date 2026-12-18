/**
 * Reads the frames of an animated picture (GIF, animated WebP, APNG) with the browser's ImageDecoder. Browsers
 * without it (or a file with one frame) get a still picture, as before.
 */
import { frameTimes } from '@clipora/core';

export interface AnimFrames {
  frames: ImageBitmap[];
  /** Start time of each frame within one loop, in seconds. */
  times: number[];
  /** Length of one loop. */
  duration: number;
  /** Size of the file's pictures (frames may be kept smaller to save memory). */
  width: number;
  height: number;
}

/** Pictures in memory for one file are kept under this many bytes; bigger ones are kept at a smaller size. */
const MAX_BYTES = 320 * 1024 * 1024;
const MAX_FRAMES = 2000;

interface DecodedFrame {
  image: VideoFrame;
}
interface Decoder {
  tracks: { ready: Promise<void>; selectedTrack: { animated: boolean; frameCount: number } | null };
  completed: Promise<void>;
  decode(o: { frameIndex: number; completeFramesOnly?: boolean }): Promise<DecodedFrame>;
  close(): void;
}
interface DecoderClass {
  new (init: { data: ArrayBuffer | ReadableStream; type: string }): Decoder;
  isTypeSupported(type: string): Promise<boolean>;
}

const TYPES: Record<string, string> = { gif: 'image/gif', webp: 'image/webp', png: 'image/png', apng: 'image/apng' };

/** The picture type to hand the decoder, from the file's type or name; null for kinds that can't move. */
export function animType(mime: string, name = ''): string | null {
  const m = (mime || '').toLowerCase();
  if (m === 'image/gif' || m === 'image/webp' || m === 'image/png' || m === 'image/apng') return m === 'image/apng' ? 'image/png' : m;
  if (m) return null;
  const ext = (name.split('.').pop() || '').toLowerCase();
  const t = TYPES[ext];
  return t === 'image/apng' ? 'image/png' : (t ?? null);
}

export function canDecodeAnimations(): boolean {
  return typeof (globalThis as unknown as { ImageDecoder?: unknown }).ImageDecoder === 'function';
}

/** All frames of an animated picture, or null when it has only one frame or can't be read this way. */
export async function decodeAnimated(blob: Blob, mime: string, name = ''): Promise<AnimFrames | null> {
  const type = animType(mime || blob.type, name);
  const D = (globalThis as unknown as { ImageDecoder?: DecoderClass }).ImageDecoder;
  if (!type || !D) return null;
  try {
    if (!(await D.isTypeSupported(type))) return null;
  } catch {
    return null;
  }
  const dec = new D({ data: await blob.arrayBuffer(), type });
  const frames: ImageBitmap[] = [];
  try {
    await dec.tracks.ready;
    await dec.completed;
    const track = dec.tracks.selectedTrack;
    if (!track || !track.animated || track.frameCount < 2) return null;
    const count = Math.min(MAX_FRAMES, track.frameCount);
    const delays: number[] = [];
    let width = 0;
    let height = 0;
    let scale = 1;
    for (let i = 0; i < count; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      try {
        if (i === 0) {
          width = image.displayWidth;
          height = image.displayHeight;
          scale = Math.min(1, Math.sqrt(MAX_BYTES / Math.max(1, count * width * height * 4)));
        }
        delays.push((image.duration ?? 0) / 1e6);
        const w = Math.max(1, Math.round(width * scale));
        const h = Math.max(1, Math.round(height * scale));
        frames.push(
          scale < 1
            ? await createImageBitmap(image, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' })
            : await createImageBitmap(image),
        );
      } finally {
        image.close();
      }
    }
    const { times, duration } = frameTimes(delays);
    return { frames, times, duration, width, height };
  } catch (e) {
    for (const f of frames) f.close();
    console.warn('Could not read the frames of an animated picture', e);
    return null;
  } finally {
    dec.close();
  }
}
