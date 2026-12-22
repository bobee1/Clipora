import { frameAt, multicamSoundOf, picTime, uid, type Clip, type MediaAsset, type MediaKind } from '@clipora/core';
import { animType, decodeAnimated, type AnimFrames } from './animated';
import { bumpMedia } from '../state/editor';
import { dropMatte, loadMatte } from '../engine/mattes';
import { dropFaces, loadFaces } from '../engine/faces';
import { dropBodies, loadBodies } from '../engine/poses';
import { dropMotion, loadMotion } from '../engine/stabilize';
import { dropDepth } from '../engine/zoom3d';

/** What the editor keeps in memory for each imported file. */
export interface RuntimeMedia {
  asset: MediaAsset;
  blob: Blob;
  url: string;
  /** Decoded sound, for playback, waveforms and export. */
  audio?: AudioBuffer;
  /** Loudness peaks, 100 per second, 0..1. */
  peaks?: Float32Array;
  image?: ImageBitmap;
  /** Every frame of an animated picture (GIF, WebP, APNG); `image` is its first frame. */
  anim?: AnimFrames;
  /** Film-strip sprite: frames side by side, each `frameW` x `frameH`. */
  strip?: { url: string; frames: number; frameW: number; frameH: number; times: number[] };
  /** Small poster for the asset panel. */
  poster?: string;
  audioState: 'none' | 'loading' | 'ready' | 'failed';
  /** A small copy of a heavy video for smooth playback in the editor (proxy media); export uses `url`. */
  proxy?: { url: string; w: number; h: number };
}

export const SAMPLE_RATE = 48000;

const lib = new Map<string, RuntimeMedia>();
/** Frames read while a new file was probed, handed to loadMedia so the file isn't read twice. */
const probed = new Map<string, AnimFrames>();

function closeAnim(m: RuntimeMedia): void {
  if (m.anim) for (const f of m.anim.frames) f.close();
  m.anim = undefined;
}

/** The picture an image clip shows at timeline time t: the right frame of an animated picture, else the still. */
export function clipPicture(m: RuntimeMedia, clip: Clip, t: number): { el: ImageBitmap; w: number; h: number } | null {
  if (m.anim && m.anim.frames.length) {
    const f = m.anim.frames[frameAt(m.anim.times, picTime(clip, t, m.anim.duration))]!;
    return { el: f, w: f.width, h: f.height };
  }
  return m.image ? { el: m.image, w: m.image.width, h: m.image.height } : null;
}

export function getMedia(id: string | undefined): RuntimeMedia | undefined {
  return id ? lib.get(id) : undefined;
}

/** The media a clip's sound comes from: its own, the voice or music part when vocal isolation is on, or for a
 * multi-camera clip the camera picked for the sound. */
export function soundMediaId(c: Clip): string | undefined {
  const mc = multicamSoundOf(c);
  if (mc) return mc.mediaId;
  return c.vocals ? (c.vocals.keep === 'voice' ? c.vocals.voice : c.vocals.music) : c.mediaId;
}

/** Seconds from a clip's own source time to the same moment in its sound's file (non-zero for a multi-camera
 * clip whose sound comes from another camera). */
export function soundShift(c: Clip): number {
  return multicamSoundOf(c)?.shift ?? 0;
}

/** Another camera's sound moved onto this camera's file times, kept while the files stay the same. */
const shiftedSounds = new Map<string, { src: AudioBuffer; out: AudioBuffer }>();

/** `src` moved so that its time τ + shift plays at τ, as long as `length` seconds; silence where it has nothing. */
function shiftSound(src: AudioBuffer, shift: number, length: number): AudioBuffer {
  const sr = src.sampleRate;
  const n = Math.max(1, Math.round(length * sr));
  const out = new AudioBuffer({ length: n, numberOfChannels: src.numberOfChannels, sampleRate: sr });
  const d = Math.round(shift * sr);
  for (let ch = 0; ch < src.numberOfChannels; ch++) {
    const from = src.getChannelData(ch);
    const to = out.getChannelData(ch);
    const a = Math.max(0, -d);
    const b = Math.min(n, from.length - d);
    if (b > a) to.set(from.subarray(a + d, b + d), a);
  }
  return out;
}

/** A clip's decoded sound, as it should be heard before its own effects. */
export function clipSound(c: Clip): AudioBuffer | undefined {
  const mc = multicamSoundOf(c);
  if (mc) {
    const src = getMedia(mc.mediaId)?.audio;
    const own = getMedia(c.mediaId);
    if (!src || !own) return undefined;
    const length = Math.max(own.asset.duration, own.audio?.duration ?? 0, src.duration - mc.shift);
    const key = `${mc.mediaId}|${c.mediaId}|${mc.shift.toFixed(5)}`;
    const hit = shiftedSounds.get(key);
    if (hit && hit.src === src) return hit.out;
    const out = shiftSound(src, mc.shift, length);
    shiftedSounds.set(key, { src, out });
    return out;
  }
  return getMedia(soundMediaId(c))?.audio;
}

export function allMedia(): RuntimeMedia[] {
  return [...lib.values()].sort((a, b) => a.asset.createdAt - b.asset.createdAt);
}

export function mediaDuration(id: string): number | undefined {
  return lib.get(id)?.asset.duration;
}

export function clearLibrary(): void {
  shiftedSounds.clear();
  for (const m of lib.values()) {
    URL.revokeObjectURL(m.url);
    if (m.strip) URL.revokeObjectURL(m.strip.url);
    if (m.proxy) URL.revokeObjectURL(m.proxy.url);
    m.image?.close();
    closeAnim(m);
    dropMatte(m.asset.id);
    dropFaces(m.asset.id);
    dropBodies(m.asset.id);
    dropMotion(m.asset.id);
    dropDepth(m.asset.id);
  }
  lib.clear();
  bumpMedia();
}

export function removeFromLibrary(id: string): void {
  const m = lib.get(id);
  if (!m) return;
  URL.revokeObjectURL(m.url);
  if (m.strip) URL.revokeObjectURL(m.strip.url);
  if (m.proxy) URL.revokeObjectURL(m.proxy.url);
  m.image?.close();
  closeAnim(m);
  dropMatte(id);
  dropFaces(id);
  dropBodies(id);
  dropMotion(id);
  dropDepth(id);
  lib.delete(id);
  bumpMedia();
}

export function kindOf(file: { type: string; name: string }): MediaKind | null {
  const t = file.type || '';
  if (t.startsWith('video/')) return 'video';
  if (t.startsWith('image/')) return 'image';
  if (t.startsWith('audio/')) return 'audio';
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (['mp4', 'mov', 'webm', 'mkv', 'm4v'].includes(ext)) return 'video';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif'].includes(ext)) return 'image';
  if (['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'flac', 'opus'].includes(ext)) return 'audio';
  return null;
}

function once(el: HTMLMediaElement, ev: string, ms = 15000): Promise<void> {
  return new Promise((resolve, reject) => {
    const ok = () => {
      done();
      resolve();
    };
    const bad = () => {
      done();
      reject(new Error(ev + ' failed'));
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error('timed out'));
    }, ms);
    function done() {
      clearTimeout(timer);
      el.removeEventListener(ev, ok);
      el.removeEventListener('error', bad);
    }
    el.addEventListener(ev, ok);
    el.addEventListener('error', bad);
  });
}

function seek(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    const fin = () => {
      v.removeEventListener('seeked', fin);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(fin, 3000);
    v.addEventListener('seeked', fin);
    v.currentTime = t;
  });
}

function drawCover(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, w: number, h: number) {
  const s = Math.max(w / sw, h / sh);
  ctx.drawImage(src, (w - sw * s) / 2, (h - sh * s) / 2, sw * s, sh * s);
}

function posterOf(src: CanvasImageSource, sw: number, sh: number): string {
  const c = document.createElement('canvas');
  c.width = 240;
  c.height = 135;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 240, 135);
  const s = Math.min(240 / sw, 135 / sh);
  ctx.drawImage(src, (240 - sw * s) / 2, (135 - sh * s) / 2, sw * s, sh * s);
  return c.toDataURL('image/jpeg', 0.75);
}

let decodeCtx: OfflineAudioContext | null = null;
async function decodeAudio(blob: Blob): Promise<AudioBuffer> {
  decodeCtx ??= new OfflineAudioContext(2, 1, SAMPLE_RATE);
  return decodeCtx.decodeAudioData(await blob.arrayBuffer());
}

export function peaksOf(buf: AudioBuffer, perSecond = 100): Float32Array {
  const n = Math.max(1, Math.ceil(buf.duration * perSecond));
  const out = new Float32Array(n);
  const chs: Float32Array[] = [];
  for (let i = 0; i < Math.min(2, buf.numberOfChannels); i++) chs.push(buf.getChannelData(i));
  const step = buf.sampleRate / perSecond;
  for (let i = 0; i < n; i++) {
    let m = 0;
    const a = Math.floor(i * step);
    const b = Math.min(chs[0]!.length, Math.floor((i + 1) * step));
    for (const ch of chs) for (let j = a; j < b; j += 3) {
      const v = Math.abs(ch[j]!);
      if (v > m) m = v;
    }
    out[i] = m;
  }
  return out;
}

async function filmstrip(v: HTMLVideoElement, duration: number): Promise<RuntimeMedia['strip']> {
  const frameH = 72;
  const frameW = Math.max(32, Math.round((frameH * v.videoWidth) / v.videoHeight));
  const count = Math.max(2, Math.min(90, Math.ceil(duration / 1)));
  const c = document.createElement('canvas');
  c.width = frameW * count;
  c.height = frameH;
  const ctx = c.getContext('2d')!;
  const times: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = Math.min(duration - 0.05, (i + 0.5) * (duration / count));
    times.push(t);
    await seek(v, Math.max(0, t));
    ctx.drawImage(v, i * frameW, 0, frameW, frameH);
  }
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.7));
  return blob ? { url: URL.createObjectURL(blob), frames: count, frameW, frameH, times } : undefined;
}

/** Adds a stored file to the library and reads what the editor needs from it. */
export async function loadMedia(asset: MediaAsset, blob: Blob): Promise<RuntimeMedia> {
  const existing = lib.get(asset.id);
  if (existing) return existing;
  const m: RuntimeMedia = { asset, blob, url: URL.createObjectURL(blob), audioState: 'none' };
  lib.set(asset.id, m);
  bumpMedia();
  if (asset.kind === 'image' || asset.kind === 'video') {
    void loadMatte(asset.id);
    void loadFaces(asset.id);
    void loadBodies(asset.id);
    if (asset.kind === 'video') void loadMotion(asset.id);
  }
  try {
    if (asset.kind === 'image') {
      const pending = probed.get(asset.id);
      probed.delete(asset.id);
      const anim = pending ?? (animType(asset.mime, asset.name) ? await decodeAnimated(blob, asset.mime, asset.name) : null);
      if (anim) {
        m.anim = anim;
        if (!asset.anim) asset.anim = { frames: anim.frames.length, duration: anim.duration };
      } else if (asset.anim) delete asset.anim;
      m.image = await createImageBitmap(anim ? anim.frames[0]! : blob);
      m.poster = posterOf(m.image, m.image.width, m.image.height);
    } else if (asset.kind === 'video') {
      const v = document.createElement('video');
      v.muted = true;
      v.preload = 'auto';
      v.playsInline = true;
      v.src = m.url;
      if (v.readyState < 2) await once(v, 'loadeddata');
      await seek(v, Math.min(0.5, asset.duration / 3));
      m.poster = posterOf(v, v.videoWidth, v.videoHeight);
      bumpMedia();
      m.strip = await filmstrip(v, asset.duration);
      v.removeAttribute('src');
      v.load();
    }
  } catch (e) {
    console.warn('Could not read pictures from', asset.name, e);
  }
  bumpMedia();
  if (asset.kind === 'audio' || asset.hasAudio) {
    m.audioState = 'loading';
    decodeAudio(blob)
      .then((buf) => {
        m.audio = buf;
        m.peaks = peaksOf(buf);
        m.audioState = 'ready';
      })
      .catch(() => {
        m.audioState = 'failed';
        if (asset.kind === 'video') asset.hasAudio = false;
      })
      .finally(bumpMedia);
  }
  return m;
}

/** Reads a new file's size, length and kind. Throws if the browser can't open it. */
export async function probe(file: File): Promise<MediaAsset> {
  const kind = kindOf(file);
  if (!kind) throw new Error('not a video, photo or audio file');
  const asset: MediaAsset = {
    id: uid('m'),
    kind,
    name: file.name.replace(/\.[^.]+$/, ''),
    mime: file.type,
    size: file.size,
    duration: 0,
    width: 0,
    height: 0,
    hasAudio: false,
    createdAt: Date.now(),
  };
  const url = URL.createObjectURL(file);
  try {
    if (kind === 'image') {
      const bmp = await createImageBitmap(file);
      asset.width = bmp.width;
      asset.height = bmp.height;
      bmp.close();
      const anim = await decodeAnimated(file, file.type, file.name);
      if (anim) {
        asset.anim = { frames: anim.frames.length, duration: anim.duration };
        probed.set(asset.id, anim);
      }
    } else if (kind === 'video') {
      const v = document.createElement('video');
      v.muted = true;
      v.preload = 'metadata';
      v.src = url;
      await once(v, 'loadedmetadata');
      asset.duration = v.duration;
      asset.width = v.videoWidth;
      asset.height = v.videoHeight;
      if (!isFinite(asset.duration) || !asset.width) throw new Error('unreadable video');
      // Assume sound until decoding says otherwise.
      asset.hasAudio = true;
    } else {
      const a = document.createElement('audio');
      a.preload = 'metadata';
      a.src = url;
      await once(a, 'loadedmetadata');
      asset.duration = a.duration;
      if (!isFinite(asset.duration)) {
        const buf = await decodeAudio(file);
        asset.duration = buf.duration;
      }
      asset.hasAudio = true;
    }
  } finally {
    URL.revokeObjectURL(url);
  }
  return asset;
}
