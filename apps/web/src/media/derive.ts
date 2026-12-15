import { canExport, encodeMp4, seekExact } from '../export/encode';
import { getMedia, SAMPLE_RATE } from './library';

/** Opens a muted video element on a media file and waits until it can show frames. */
export async function openVideo(url: string): Promise<HTMLVideoElement> {
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  v.playsInline = true;
  v.src = url;
  if (v.readyState < 2)
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The video took too long to open')), 15000);
      v.addEventListener('loadeddata', () => (clearTimeout(timer), resolve()), { once: true });
      v.addEventListener('error', () => (clearTimeout(timer), reject(new Error('The video could not be opened'))), { once: true });
    });
  return v;
}

export function closeVideo(v: HTMLVideoElement): void {
  v.removeAttribute('src');
  v.load();
}

/** Size to draw a source at: its own size, at most 1920 on the long side, even numbers for the encoder. */
function outSize(w: number, h: number): [number, number] {
  const k = Math.min(1, 1920 / Math.max(w, h));
  return [Math.max(2, Math.round((w * k) / 2) * 2), Math.max(2, Math.round((h * k) / 2) * 2)];
}

/** One frame of a video file, at source time t, as a PNG file. */
export async function grabFrame(mediaId: string, t: number, name: string): Promise<File> {
  const m = getMedia(mediaId);
  if (!m) throw new Error('The video is not loaded');
  const v = await openVideo(m.url);
  try {
    await seekExact(v, Math.max(0, Math.min(t, Math.max(0, v.duration - 0.001))));
    const [w, h] = outSize(v.videoWidth, v.videoHeight);
    const c = new OffscreenCanvas(w, h);
    c.getContext('2d')!.drawImage(v, 0, 0, w, h);
    const blob = await c.convertToBlob({ type: 'image/png' });
    return new File([blob], name + '.png', { type: 'image/png' });
  } finally {
    closeVideo(v);
  }
}

/** Waits for a file's sound to finish decoding, if it has any. */
async function soundOf(mediaId: string): Promise<AudioBuffer | null> {
  for (let i = 0; i < 300; i++) {
    const m = getMedia(mediaId);
    if (!m || m.audioState === 'none' || m.audioState === 'failed') return null;
    if (m.audioState === 'ready') return m.audio ?? null;
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
}

/** The part of a sound from `from` to `to` seconds, played backwards. */
export function reverseSound(buf: AudioBuffer, from: number, to: number): AudioBuffer {
  const a = Math.max(0, Math.floor(from * buf.sampleRate));
  const b = Math.min(buf.length, Math.ceil(to * buf.sampleRate));
  const n = Math.max(1, b - a);
  const out = new AudioBuffer({ length: n, numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate });
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const src = buf.getChannelData(ch);
    const dst = out.getChannelData(ch);
    for (let i = 0; i < n; i++) dst[i] = src[b - 1 - i] ?? 0;
  }
  return out;
}

/**
 * Renders the part of a video file from `from` to `to` seconds backwards, picture and sound, into a new MP4 file.
 * The new file starts at the original's `to` and ends at its `from`.
 */
export async function reverseVideo(
  mediaId: string,
  from: number,
  to: number,
  fps: number,
  name: string,
  onProgress?: (f: number) => void,
  isCancelled?: () => boolean,
): Promise<File> {
  const m = getMedia(mediaId);
  if (!m) throw new Error('The video is not loaded');
  if (!canExport()) throw new Error('This browser cannot make video files. Use a recent Chrome or Edge.');
  const sound = await soundOf(mediaId);
  const audio = sound && sound.sampleRate === SAMPLE_RATE ? reverseSound(sound, from, to) : null;
  const v = await openVideo(m.url);
  try {
    to = Math.min(to, v.duration);
    const len = Math.max(1 / fps, to - from);
    const [w, h] = outSize(v.videoWidth, v.videoHeight);
    const r = await encodeMp4({
      width: w,
      height: h,
      fps,
      frameCount: Math.max(1, Math.round(len * fps)),
      audio,
      onProgress,
      isCancelled,
      draw: async (ctx, i) => {
        // Frame i shows the source frame that ended i frames before `to`.
        await seekExact(v, Math.max(from, Math.min(to - 0.001, to - (i + 0.5) / fps)));
        ctx.drawImage(v, 0, 0, w, h);
      },
    });
    return new File([r.blob], name + '.mp4', { type: 'video/mp4' });
  } finally {
    closeVideo(v);
  }
}
