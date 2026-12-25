import { FRAME_ALPHA } from '../engine/canvas2d';
import { projectDuration, recommendedBitrate, repairAvcC, setAvcCColour, setSampleColour, sceneClips, sceneVisibleAt, sourceTime, type Clip, type Project } from '@clipora/core';
import { GifWriter } from './gif';
import { renderFrame, type FrameSource, type Picture } from '../engine/compositor';
import { zoom3dReady } from '../engine/zoom3d';
import { scheduleAudio } from '../engine/audio';
import { clipPicture, clipSound, getMedia, SAMPLE_RATE } from '../media/library';
import { ReaderPool } from '../media/frames';

export type VideoCodecId = 'h264' | 'hevc' | 'vp9' | 'av1';
export type Container = 'mp4' | 'webm' | 'mov';

export interface VideoChoice {
  config: VideoEncoderConfig;
  mux: 'avc' | 'hevc' | 'vp9' | 'av1';
  label: string;
  /** H.264 in its raw (Annex B) form, which an MP4 holds only after rewriting (see encodeVideo). */
  annexb?: boolean;
}
export interface AudioChoice {
  config: AudioEncoderConfig;
  mux: 'aac' | 'opus';
  label: string;
}

/** The video codecs the export window offers, and the file types each can go in. */
export const VIDEO_CODECS: { id: VideoCodecId; label: string; containers: Container[]; note: string }[] = [
  { id: 'h264', label: 'H.264', containers: ['mp4', 'mov'], note: 'Plays everywhere' },
  { id: 'hevc', label: 'HEVC', containers: ['mp4', 'mov'], note: 'Smaller files, newer devices' },
  { id: 'vp9', label: 'VP9', containers: ['webm', 'mp4'], note: 'Open format, good for the web' },
  { id: 'av1', label: 'AV1', containers: ['mp4', 'webm'], note: 'Smallest files, slowest to make' },
];

export function canExport(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

function codecStrings(id: VideoCodecId, big: boolean): string[] {
  switch (id) {
    case 'h264':
      return big ? ['avc1.640033', 'avc1.4d0033', 'avc1.420033'] : ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.42e01f'];
    case 'hevc':
      return big ? ['hev1.1.6.L153.90', 'hvc1.1.6.L153.90'] : ['hev1.1.6.L123.90', 'hvc1.1.6.L123.90', 'hev1.1.6.L120.90'];
    case 'vp9':
      return big ? ['vp09.00.51.08', 'vp09.00.41.08'] : ['vp09.00.41.08', 'vp09.00.10.08'];
    case 'av1':
      return big ? ['av01.0.12M.08', 'av01.0.08M.08'] : ['av01.0.08M.08', 'av01.0.04M.08'];
  }
}

/** The first codec string of this kind that this browser can encode at this size, or null. */
export async function pickVideoCodec(id: VideoCodecId, width: number, height: number, fps: number, bitrate: number): Promise<VideoChoice | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  const big = width * height > 1920 * 1088;
  const label = VIDEO_CODECS.find((c) => c.id === id)!.label;
  const mux: VideoChoice['mux'] = id === 'h264' ? 'avc' : id;
  for (const codec of codecStrings(id, big)) {
    const config: VideoEncoderConfig = { codec, width, height, bitrate, framerate: fps, latencyMode: 'quality' };
    if (id === 'h264') (config as VideoEncoderConfig & { avc?: { format: 'avc' } }).avc = { format: 'avc' };
    if (id === 'hevc') (config as VideoEncoderConfig & { hevc?: { format: 'hevc' } }).hevc = { format: 'hevc' };
    try {
      const s = await VideoEncoder.isConfigSupported(config);
      if (s.supported) return { config, mux, label };
    } catch {
      /* try the next */
    }
  }
  return null;
}

/** Picks the best codec this browser can encode at this size. H.264 first, for the widest playback support. */
export async function pickVideo(width: number, height: number, fps: number, bitrate?: number): Promise<VideoChoice | null> {
  const br = bitrate ?? recommendedBitrate(width, height, fps);
  for (const id of ['h264', 'vp9', 'av1'] as const) {
    const c = await pickVideoCodec(id, width, height, fps, br);
    if (c) return c;
  }
  return null;
}

/** Which video codecs this browser can encode at this size. */
export async function probeVideoCodecs(width: number, height: number, fps: number): Promise<Record<VideoCodecId, boolean>> {
  const out = {} as Record<VideoCodecId, boolean>;
  for (const c of VIDEO_CODECS) out[c.id] = !!(await pickVideoCodec(c.id, width, height, fps, recommendedBitrate(width, height, fps)));
  return out;
}

async function audioChoice(codec: 'mp4a.40.2' | 'opus', bitrate = 192000): Promise<AudioChoice | null> {
  if (typeof AudioEncoder === 'undefined') return null;
  const config: AudioEncoderConfig = { codec, sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate };
  try {
    const s = await AudioEncoder.isConfigSupported(config);
    if (s.supported) return codec === 'opus' ? { config, mux: 'opus', label: 'Opus' } : { config, mux: 'aac', label: 'AAC' };
  } catch {
    /* not here */
  }
  return null;
}

/** The sound codec for a file type: AAC first in MP4, Opus in WebM (the only one WebM files take here). */
export async function pickAudio(container: Container = 'mp4'): Promise<AudioChoice | null> {
  if (container === 'webm') return audioChoice('opus');
  // MOV: AAC, or plain samples (see encodeVideo); Opus in a MOV plays almost nowhere.
  if (container === 'mov') return audioChoice('mp4a.40.2');
  return (await audioChoice('mp4a.40.2')) ?? (await audioChoice('opus'));
}

export class Cancelled extends Error {
  constructor() {
    super('cancelled');
  }
}

export interface EncodeJob {
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  /** Draws frame i into the context. */
  draw: (ctx: OffscreenCanvasRenderingContext2D, i: number, t: number) => Promise<void> | void;
  audio?: AudioBuffer | null;
  bitrate?: number;
  /** A keyframe every this many frames (two seconds' worth when not given). */
  keyEvery?: number;
  /** A codec to use instead of the automatic pick. */
  codec?: VideoCodecId;
  container?: Container;
  onProgress?: (fraction: number) => void;
  isCancelled?: () => boolean;
}

export interface EncodeResult {
  blob: Blob;
  video: string;
  audio: string | null;
  /** True if the timeline had sound but this browser could not encode it. */
  silent: boolean;
  container: Container;
}

interface AnyMuxer {
  addVideoChunk(chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata): void;
  addAudioChunk(chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata): void;
  finalize(): void | Promise<void>;
}

/** The MIME type of each video file type. */
export const CONTAINER_TYPES: Record<Container, string> = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' };

/** Added to a seek so a time right on a frame's start shows that frame and not the one before it (see player). */
export const FRAME_NUDGE = 2e-4;

/** The file writers load on first export, so they aren't part of the editor's first download. */
async function makeMuxer(
  container: Container,
  video: { mux: VideoChoice['mux']; width: number; height: number; fps: number } | null,
  audio: AudioChoice | null,
  /** MOV only: sound written as plain 16-bit samples, for a browser that can't make AAC. */
  pcm?: AudioBuffer | null,
  /** The video is raw H.264 (Annex B). */
  annexb = false,
): Promise<{ muxer: AnyMuxer; buffer: () => ArrayBuffer }> {
  if (container === 'mov') return bunnyMuxer('mov', video, audio, pcm ?? null);
  // MP4 is written with Mediabunny too: it takes raw H.264 and rewrites it into the MP4's own form, and it takes
  // frames that come out of the encoder out of display order (Firefox's H.264 encoder uses B-frames), which
  // mp4-muxer refuses with "Timestamps must be monotonically increasing".
  if (container === 'mp4') return bunnyMuxer('mp4', video, audio, null);
  void annexb;
  const { ArrayBufferTarget: WebmTarget, Muxer: WebmMuxer } = await import('webm-muxer');
  const target = new WebmTarget();
  const muxer = new WebmMuxer({
    target,
    video: video ? { codec: video.mux === 'av1' ? 'V_AV1' : 'V_VP9', width: video.width, height: video.height, frameRate: video.fps } : undefined,
    audio: audio ? { codec: 'A_OPUS', numberOfChannels: 2, sampleRate: SAMPLE_RATE } : undefined,
    firstTimestampBehavior: 'offset',
  });
  return { muxer: muxer as unknown as AnyMuxer, buffer: () => target.buffer };
}

/**
 * A QuickTime (.mov) or MP4 file, written with Mediabunny: the encoded video and AAC sound as they
 * come, or the sound as plain 16-bit samples added at the end. Mediabunny's calls are async, so packets are queued
 * in order.
 */
async function bunnyMuxer(
  kind: 'mov' | 'mp4',
  video: { mux: VideoChoice['mux']; width: number; height: number; fps: number } | null,
  audio: AudioChoice | null,
  pcm: AudioBuffer | null,
): Promise<{ muxer: AnyMuxer; buffer: () => ArrayBuffer }> {
  const mb = await import('mediabunny');
  const target = new mb.BufferTarget();
  const format = kind === 'mov' ? new mb.MovOutputFormat({ fastStart: 'in-memory' }) : new mb.Mp4OutputFormat({ fastStart: 'in-memory' });
  const output = new mb.Output({ format, target });
  const vsrc = video ? new mb.EncodedVideoPacketSource(video.mux) : null;
  if (vsrc) output.addVideoTrack(vsrc, { frameRate: video!.fps });
  const asrc = audio ? new mb.EncodedAudioPacketSource(audio.mux) : null;
  if (asrc) output.addAudioTrack(asrc);
  const psrc = !asrc && pcm ? new mb.AudioBufferSource({ codec: 'pcm-s16' }) : null;
  if (psrc) output.addAudioTrack(psrc);
  let chain: Promise<unknown> = output.start();
  let bt601: boolean | null = null;
  let full = false;
  const queue = (fn: () => Promise<unknown>) => {
    chain = chain.then(fn);
    // A failure is reported when the file is finished.
    chain.catch(() => {});
  };
  return {
    muxer: {
      addVideoChunk(c, m) {
        let p = mb.EncodedPacket.fromEncodedChunk(c);
        const meta = video?.mux === 'avc' ? fixAvcMeta(m) : m;
        queue(async () => {
          if (video?.mux !== 'avc') return vsrc!.add(p, meta);
          // Where the encoder used BT.601's sums but says BT.709 (Firefox), the file says BT.601: in the colour box,
          // and in every SPS (the set-up block's and those in key frames), which Firefox's own player goes by.
          if (meta?.decoderConfig && bt601 === null) {
            bt601 = await saysBt709ButIsBt601(meta.decoderConfig);
            full = !!meta.decoderConfig.colorSpace?.fullRange;
          }
          if (!bt601) return vsrc!.add(p, meta);
          if (p.type === 'key') {
            const data = setSampleColour(p.data, { ...BT601_COLOUR, fullRange: full });
            if (data) p = new mb.EncodedPacket(data, p.type, p.timestamp, p.duration, p.sequenceNumber);
          }
          return vsrc!.add(p, bt601Meta(meta));
        });
      },
      addAudioChunk(c, m) {
        const p = mb.EncodedPacket.fromEncodedChunk(c);
        queue(() => asrc!.add(p, m));
      },
      async finalize() {
        await chain;
        if (psrc && pcm) await psrc.add(pcm);
        await output.finalize();
      },
    },
    buffer: () => target.buffer!,
  };
}

/** The YUV sums each H.264 codec string's encoder really uses here, found once by encoding and decoding one colour. */
const measured = new Map<string, Promise<'bt601' | 'bt709' | null>>();
/** What the last such test saw, for the checks. */
export const matrixProbe: { codec?: string; y?: number; format?: string | null; full?: boolean; why?: string } = {};

/**
 * Which YUV sums this browser's encoder uses for a codec string: a 64x64 frame of rgb(200, 40, 40) is encoded and
 * decoded, and its brightness (Y) tells BT.601 (about 92, or 88 at full range) from BT.709 (about 80, or 74); where
 * the decoder gives RGB (Firefox), a green well above 40 tells that the encoder used BT.601 while the file says
 * BT.709. Null where that can't be told.
 */
export function encoderMatrix(codec: string): Promise<'bt601' | 'bt709' | null> {
  let p = measured.get(codec);
  if (!p) {
    p = (async () => {
      let frame: VideoFrame | null = null;
      try {
        const cv = new OffscreenCanvas(64, 64);
        const g = cv.getContext('2d')!;
        g.fillStyle = 'rgb(200,40,40)';
        g.fillRect(0, 0, 64, 64);
        let chunk: EncodedVideoChunk | null = null;
        let dc: VideoDecoderConfig | undefined;
        const enc = new VideoEncoder({ output: (c, m) => { chunk ??= c; dc ??= m?.decoderConfig; }, error: () => {} });
        enc.configure({ codec, width: 64, height: 64, bitrate: 1e6, framerate: 30, avc: { format: 'avc' } } as VideoEncoderConfig);
        const f = new VideoFrame(cv, { timestamp: 0 });
        enc.encode(f, { keyFrame: true });
        f.close();
        await Promise.race([enc.flush(), new Promise((r) => setTimeout(r, 5000))]);
        enc.close();
        if (!chunk || !dc) return ((matrixProbe.why = 'no chunk'), null);
        const dec = new VideoDecoder({ output: (v) => (frame ? v.close() : (frame = v)), error: () => {} });
        dec.configure(dc);
        dec.decode(chunk);
        await Promise.race([dec.flush(), new Promise((r) => setTimeout(r, 5000))]);
        dec.close();
        const fr = frame as VideoFrame | null;
        Object.assign(matrixProbe, { codec, format: fr?.format ?? null });
        if (!fr || !fr.format) return ((matrixProbe.why = 'no frame'), null);
        const buf = new Uint8Array(fr.allocationSize());
        const layout = await fr.copyTo(buf);
        if (/^(RGB|BGR)/.test(fr.format)) {
          // The decoder made RGB itself, by the sums the file names (BT.709 here): green well above 40 means the
          // encoder used BT.601's
          const at = layout[0]!.offset + 32 * layout[0]!.stride + 32 * 4;
          const [r, gr] = fr.format.startsWith('BGR') ? [buf[at + 2]!, buf[at + 1]!] : [buf[at]!, buf[at + 1]!];
          Object.assign(matrixProbe, { y: gr, why: `rgb ${r},${gr}` });
          return Math.abs(r - 200) > 15 ? null : gr - 40 > 8 ? 'bt601' : Math.abs(gr - 40) <= 6 ? 'bt709' : null;
        }
        if (!/^(I4|NV12)/.test(fr.format)) return ((matrixProbe.why = 'not YUV'), null);
        const y = buf[layout[0]!.offset + 32 * layout[0]!.stride + 32]!;
        const full = !!(dc.colorSpace?.fullRange ?? fr.colorSpace?.fullRange);
        const [y601, y709] = full ? [88, 74] : [92, 80];
        Object.assign(matrixProbe, { y, full, why: '' });
        return Math.abs(y - y601) < 5 ? 'bt601' : Math.abs(y - y709) < 5 ? 'bt709' : null;
      } catch (e) {
        matrixProbe.why = String(e);
        return null;
      } finally {
        (frame as VideoFrame | null)?.close();
      }
    })();
    measured.set(codec, p);
  }
  return p;
}

/** BT.709's primaries and transfer with BT.601's matrix: what Firefox's H.264 encoder makes. */
const BT601_COLOUR = { primaries: 1, transfer: 1, matrix: 6, fullRange: false };

/** Whether an encoder's output says BT.709 (or nothing) while its encoder used BT.601's sums (see encoderMatrix). */
export async function saysBt709ButIsBt601(dc: VideoDecoderConfig): Promise<boolean> {
  return (dc.colorSpace?.matrix ?? 'bt709') === 'bt709' && (await encoderMatrix(dc.codec)) === 'bt601';
}

/** The chunk's set-up saying BT.601: in its colour settings and in the SPS of its avcC block. */
function bt601Meta(m?: EncodedVideoChunkMetadata): EncodedVideoChunkMetadata | undefined {
  const dc = m?.decoderConfig;
  if (!m || !dc) return m;
  const d = dc.description;
  const bytes = d ? (d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength)) : null;
  const cs = dc.colorSpace ?? {};
  const desc = bytes ? setAvcCColour(bytes, { ...BT601_COLOUR, fullRange: !!cs.fullRange }) : null;
  return {
    ...m,
    decoderConfig: { ...dc, ...(desc ? { description: desc } : {}), colorSpace: { primaries: cs.primaries ?? 'bt709', transfer: cs.transfer ?? 'bt709', fullRange: cs.fullRange ?? false, matrix: 'smpte170m' } },
  };
}

/** The encoder's H.264 set-up block, repaired where Firefox doubles bytes in it (see repairAvcC). */
function fixAvcMeta(m?: EncodedVideoChunkMetadata): EncodedVideoChunkMetadata | undefined {
  const d = m?.decoderConfig?.description;
  if (!m || !d) return m;
  const bytes = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
  const fixed = repairAvcC(bytes);
  return fixed ? { ...m, decoderConfig: { ...m.decoderConfig!, description: fixed } } : m;
}

/** Feeds a sound buffer to an audio encoder up to a time, in 0.1 s pieces. */
function audioFeeder(aenc: AudioEncoder | null, audio: AudioBuffer | null) {
  const total = audio ? audio.length : 0;
  let pos = 0;
  return {
    total,
    until(sec: number) {
      if (!aenc || !audio) return;
      const end = Math.min(total, Math.round(sec * SAMPLE_RATE));
      while (pos < end) {
        const n = Math.min(4800, end - pos);
        const data = new Float32Array(n * 2);
        data.set(audio.getChannelData(0).subarray(pos, pos + n), 0);
        data.set(audio.getChannelData(Math.min(1, audio.numberOfChannels - 1)).subarray(pos, pos + n), n);
        const ad = new AudioData({
          format: 'f32-planar',
          sampleRate: SAMPLE_RATE,
          numberOfFrames: n,
          numberOfChannels: 2,
          timestamp: Math.round((pos / SAMPLE_RATE) * 1e6),
          data,
        });
        aenc.encode(ad);
        ad.close();
        pos += n;
      }
    },
  };
}

/** How long the video encoder may go without giving anything back before Clipora stops waiting for it. */
const STALL_MS = 20000;

/** Codecs whose encoder stalled in this session: with no codec asked for, they are skipped from then on. */
const stalledCodecs = new Set<string>();

/** The video encoder took frames and then gave nothing back (seen in iOS's web view with H.264, step 142). */
export class EncoderStalled extends Error {
  constructor(label: string) {
    super(`The ${label} encoder stopped responding. Try another codec.`);
  }
}

/**
 * Renders frames one by one and encodes them to a video file (MP4 unless asked for WebM) with WebCodecs. With no
 * codec asked for, it takes the first that works here (H.264, then VP9, then AV1), and moves on to the next if an
 * encoder that says it can stops responding.
 */
export async function encodeVideo(job: EncodeJob): Promise<EncodeResult> {
  const { width, height, fps } = job;
  const br = job.bitrate ?? recommendedBitrate(width, height, fps);
  const ids: VideoCodecId[] = job.codec ? [job.codec] : ['h264', 'vp9', 'av1'];
  let stalled: Error | null = null;
  for (const id of ids) {
    for (const vc of await videoForms(id, width, height, fps, br)) {
      const key = formKey(vc);
      if (stalledCodecs.has(key)) {
        stalled ??= new EncoderStalled(vc.label); // stalled before in this session
        continue;
      }
      // a quick try first, so a form that would stall costs a moment and not a whole export (step 142)
      if (!(await answers(vc))) {
        stalledCodecs.add(key);
        console.warn(`The ${vc.label} encoder (${key}) gave nothing back in a quick try. Trying the next form.`);
        stalled ??= new EncoderStalled(vc.label);
        continue;
      }
      try {
        return await encodeWith(vc, job);
      } catch (e) {
        if (!(e instanceof EncoderStalled)) throw e;
        stalledCodecs.add(key);
        console.warn(`${e.message} Trying the next form.`);
        stalled = e;
      }
    }
    if (job.codec && stalled) throw stalled;
  }
  if (stalled) throw stalled;
  throw new Error(
    job.codec
      ? `This browser can't make ${VIDEO_CODECS.find((c) => c.id === job.codec)!.label} video at ${width}×${height}. Pick another codec or size.`
      : 'This browser cannot encode video. Use a recent Chrome or Edge.',
  );
}

const formKey = (vc: VideoChoice): string => `${vc.config.codec}${vc.annexb ? ' raw' : ''} ${vc.config.width}x${vc.config.height}`;

/**
 * Every way this browser says it can encode this codec at this size, best first: each codec string in the usual
 * form, then for H.264 each in its raw form (Annex B), which iOS's web view makes when it stalls on the usual one.
 */
async function videoForms(id: VideoCodecId, width: number, height: number, fps: number, bitrate: number): Promise<VideoChoice[]> {
  if (typeof VideoEncoder === 'undefined') return [];
  const label = VIDEO_CODECS.find((c) => c.id === id)!.label;
  const mux: VideoChoice['mux'] = id === 'h264' ? 'avc' : id;
  const out: VideoChoice[] = [];
  const raw: VideoChoice[] = [];
  for (const codec of codecStrings(id, width * height > 1920 * 1088)) {
    const config: VideoEncoderConfig = { codec, width, height, bitrate, framerate: fps, latencyMode: 'quality' };
    if (id === 'hevc') (config as VideoEncoderConfig & { hevc?: { format: 'hevc' } }).hevc = { format: 'hevc' };
    const forms: [VideoEncoderConfig, boolean][] =
      id === 'h264'
        ? [
            [{ ...config, avc: { format: 'avc' } } as VideoEncoderConfig, false],
            [{ ...config, avc: { format: 'annexb' } } as VideoEncoderConfig, true],
          ]
        : [[config, false]];
    for (const [c, annexb] of forms) {
      try {
        if ((await VideoEncoder.isConfigSupported(c)).supported) (annexb ? raw : out).push({ config: c, mux, label, annexb: annexb || undefined });
      } catch {
        /* not this one */
      }
    }
  }
  return [...out, ...raw];
}

/** Results of the quick try, per form, for this session. */
const tried = new Map<string, boolean>();

/** Whether this form's encoder gives anything back for a few frames within a few seconds. */
async function answers(vc: VideoChoice): Promise<boolean> {
  const key = formKey(vc);
  const known = tried.get(key);
  if (known !== undefined) return known;
  let got = 0;
  let enc: VideoEncoder | null = null;
  let ok = false;
  try {
    enc = new VideoEncoder({ output: () => got++, error: () => {} });
    enc.configure(vc.config);
    const w = vc.config.width;
    const h = vc.config.height;
    const canvas = new OffscreenCanvas(w, h);
    const x = canvas.getContext('2d', { alpha: false })!;
    for (let i = 0; i < 3; i++) {
      x.fillStyle = `hsl(${i * 90}, 60%, 45%)`;
      x.fillRect(0, 0, w, h);
      const f = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / (vc.config.framerate || 30)) });
      enc.encode(f, { keyFrame: i === 0 });
      f.close();
    }
    let timer = 0;
    ok = await Promise.race([
      enc.flush().then(() => got > 0, () => false),
      new Promise<boolean>((r) => (timer = setTimeout(() => r(false), 5000) as unknown as number)),
    ]).finally(() => clearTimeout(timer));
  } catch {
    ok = false;
  } finally {
    try {
      if (enc && enc.state !== 'closed') enc.close();
    } catch {
      /* ignore */
    }
  }
  tried.set(key, ok);
  return ok;
}

async function encodeWith(vc: VideoChoice, job: EncodeJob): Promise<EncodeResult> {
  const { width, height, fps, frameCount } = job;
  const container = job.container ?? 'mp4';
  const ac = job.audio ? await pickAudio(container) : null;
  // A MOV without AAC takes the sound as plain samples, which QuickTime and editors read everywhere.
  const pcm = container === 'mov' && job.audio && !ac ? job.audio : null;
  const { muxer, buffer } = await makeMuxer(container, { mux: vc.mux, width, height, fps }, ac, pcm, !!vc.annexb);
  let failure: Error | null = null;
  let heard = performance.now();
  let pieces = 0;
  const venc = new VideoEncoder({
    output: (chunk, meta) => {
      heard = performance.now();
      pieces++;
      muxer.addVideoChunk(chunk, meta);
    },
    error: (e) => (failure = e as Error),
  });
  venc.configure(vc.config);
  let aenc: AudioEncoder | null = null;
  if (ac) {
    aenc = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => (failure = e as Error),
    });
    aenc.configure(ac.config);
  }
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: FRAME_ALPHA })!;
  const feed = audioFeeder(aenc, job.audio ?? null);
  const close = () => {
    try {
      if (venc.state !== 'closed') venc.close();
      if (aenc && aenc.state !== 'closed') aenc.close();
    } catch {
      /* ignore */
    }
  };
  try {
    const keyEvery = job.keyEvery ?? Math.round(fps * 2);
    for (let i = 0; i < frameCount; i++) {
      if (job.isCancelled?.()) throw new Cancelled();
      if (failure) throw failure;
      const t = i / fps;
      await job.draw(ctx, i, t);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(t * 1e6), duration: Math.round(1e6 / fps) });
      venc.encode(frame, { keyFrame: i % keyEvery === 0 });
      frame.close();
      feed.until((i + 1) / fps);
      while (venc.encodeQueueSize > 6) {
        await new Promise((r) => setTimeout(r, 2));
        if (failure) throw failure;
        if (performance.now() - heard > STALL_MS) throw new EncoderStalled(vc.label);
      }
      if (i % 3 === 0) {
        job.onProgress?.((i + 1) / frameCount);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    feed.until(feed.total / SAMPLE_RATE);
    heard = performance.now();
    let timer = 0;
    const flushed = await Promise.race([
      venc.flush().then(() => true),
      // a flush that hears nothing back for as long as a stall allows has stalled too
      new Promise<boolean>((r) => {
        const look = () => (performance.now() - heard > STALL_MS ? r(false) : (timer = setTimeout(look, 500) as unknown as number));
        look();
      }),
    ]).finally(() => clearTimeout(timer));
    if (!flushed || (pieces === 0 && frameCount > 0)) throw new EncoderStalled(vc.label);
    if (aenc) await aenc.flush();
    if (failure) throw failure;
    close();
    await muxer.finalize();
    job.onProgress?.(1);
    return {
      blob: new Blob([buffer()], { type: CONTAINER_TYPES[container] }),
      video: vc.label,
      audio: ac ? ac.label : pcm ? 'PCM' : null,
      silent: !!job.audio && !ac && !pcm,
      container,
    };
  } catch (e) {
    close();
    throw e;
  }
}

/** Renders frames and encodes them to an MP4 file, picking the codec automatically. */
export function encodeMp4(job: EncodeJob): Promise<EncodeResult> {
  return encodeVideo({ ...job, codec: undefined, container: 'mp4' });
}

// ---------- sound only ----------

export type AudioFormat = 'wav' | 'mp3' | 'flac' | 'aac' | 'opus';
export const AUDIO_FORMATS: { id: AudioFormat; label: string; ext: string; note: string }[] = [
  { id: 'wav', label: 'WAV', ext: 'wav', note: 'Full quality, large file' },
  { id: 'mp3', label: 'MP3', ext: 'mp3', note: 'Plays everywhere' },
  { id: 'flac', label: 'FLAC', ext: 'flac', note: 'Full quality, about half the size of WAV' },
  { id: 'aac', label: 'AAC', ext: 'm4a', note: 'Small, for phones and Apple devices' },
  { id: 'opus', label: 'Opus', ext: 'webm', note: 'Smallest, for the web' },
];

/** Which sound formats this browser can write. WAV, MP3 and FLAC always work (Clipora carries its own encoders). */
export async function probeAudioFormats(): Promise<Record<AudioFormat, boolean>> {
  return { wav: true, mp3: true, flac: true, aac: !!(await audioChoice('mp4a.40.2')), opus: !!(await audioChoice('opus')) };
}

/**
 * MP3 or FLAC, written with Mediabunny. Browsers can't make either themselves, so Clipora's own encoders (LAME for
 * MP3, libFLAC for FLAC, both built to WebAssembly) are loaded the first time they are needed.
 */
async function encodeLosslessOrMp3(buf: AudioBuffer, format: 'mp3' | 'flac', bitrate: number): Promise<Blob> {
  const mb = await import('mediabunny');
  if (!(await mb.canEncodeAudio(format, { numberOfChannels: 2, sampleRate: buf.sampleRate }).catch(() => false))) {
    if (format === 'mp3') (await import('@mediabunny/mp3-encoder')).registerMp3Encoder();
    else (await import('@mediabunny/flac-encoder')).registerFlacEncoder();
  }
  // Always stereo, as the other sound files are.
  let stereo = buf;
  if (buf.numberOfChannels !== 2) {
    stereo = new AudioBuffer({ length: buf.length, numberOfChannels: 2, sampleRate: buf.sampleRate });
    stereo.copyToChannel(buf.getChannelData(0), 0);
    stereo.copyToChannel(buf.getChannelData(Math.min(1, buf.numberOfChannels - 1)), 1);
  }
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: format === 'mp3' ? new mb.Mp3OutputFormat() : new mb.FlacOutputFormat(), target });
  const src = new mb.AudioBufferSource(format === 'mp3' ? { codec: 'mp3', bitrate } : { codec: 'flac', bitrate: mb.QUALITY_HIGH });
  output.addAudioTrack(src);
  await output.start();
  await src.add(stereo);
  await output.finalize();
  return new Blob([target.buffer!], { type: format === 'mp3' ? 'audio/mpeg' : 'audio/flac' });
}

/** A 16-bit stereo WAV file of the buffer. */
export function wavFile(buf: AudioBuffer): Blob {
  const n = buf.length;
  const ch = 2;
  const bytes = 44 + n * ch * 2;
  const out = new ArrayBuffer(bytes);
  const v = new DataView(out);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, bytes - 8, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, ch, true);
  v.setUint32(24, buf.sampleRate, true);
  v.setUint32(28, buf.sampleRate * ch * 2, true);
  v.setUint16(32, ch * 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * ch * 2, true);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(Math.min(1, buf.numberOfChannels - 1));
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (const s of [L[i]!, R[i]!]) {
      const x = Math.max(-1, Math.min(1, s));
      v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([out], { type: 'audio/wav' });
}

/** Encodes sound alone to an MP3, FLAC, AAC (.m4a) or Opus (.webm) file. */
export async function encodeAudioFile(buf: AudioBuffer, format: 'mp3' | 'flac' | 'aac' | 'opus', bitrate = 192000): Promise<Blob> {
  if (format === 'mp3' || format === 'flac') return encodeLosslessOrMp3(buf, format, bitrate);
  const ac = await audioChoice(format === 'aac' ? 'mp4a.40.2' : 'opus', bitrate);
  if (!ac) throw new Error(`This browser can't write ${format === 'aac' ? 'AAC' : 'Opus'} sound. WAV always works.`);
  const container: Container = format === 'aac' ? 'mp4' : 'webm';
  const { muxer, buffer } = await makeMuxer(container, null, ac);
  let failure: Error | null = null;
  const aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => (failure = e as Error) });
  aenc.configure(ac.config);
  const feed = audioFeeder(aenc, buf);
  feed.until(feed.total / SAMPLE_RATE);
  await aenc.flush();
  aenc.close();
  if (failure) throw failure;
  await muxer.finalize();
  return new Blob([buffer()], { type: format === 'aac' ? 'audio/mp4' : 'audio/webm' });
}

/** Mixes every audible clip into one stereo buffer, exactly as preview plays it. */
export async function mixProjectAudio(p: Project, from = 0, to = projectDuration(p)): Promise<AudioBuffer | null> {
  const len = Math.max(1, Math.ceil((to - from) * SAMPLE_RATE));
  const octx = new OfflineAudioContext(2, len, SAMPLE_RATE);
  const s = scheduleAudio(octx, octx.destination, p, from, 0, clipSound);
  const any = sceneClips(p).some(({ clip: c }) => (c.kind === 'audio' || c.kind === 'video') && clipSound(c));
  if (!any) {
    s.stop();
    return null;
  }
  return octx.startRendering();
}

export function seekExact(v: HTMLVideoElement, t: number): Promise<void> {
  if (v.readyState >= 2 && !v.seeking && Math.abs(v.currentTime - t) < 1e-4) return Promise.resolve();
  return new Promise((resolve) => {
    const fin = () => {
      v.removeEventListener('seeked', fin);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(fin, 5000);
    v.addEventListener('seeked', fin);
    v.currentTime = t;
  });
}

/**
 * Picture source for export. Each video clip's frames are read in order with WebCodecs, one decode per frame; a file
 * the browser can't read that way falls back to its own video element, seeked exactly before each frame.
 */
class ExportSource implements FrameSource {
  private videos = new Map<string, HTMLVideoElement>();
  private readers = new ReaderPool();
  private pictures = new Map<string, Picture>();
  /** Clips read with WebCodecs and clips that fell back to seeking, for checks. */
  /** How the export read its video, and where its time went (milliseconds reading frames and drawing them). */
  readonly stats = { decoded: 0, seeked: 0, readMs: 0, drawMs: 0, totalMs: 0 };

  async prepare(p: Project, t: number): Promise<void> {
    const jobs: Promise<void>[] = [];
    this.pictures.clear();
    for (const sc of sceneClips(p)) {
      const c = sc.clip;
      if (c.kind !== 'video' || !sceneVisibleAt(sc, t)) continue;
      jobs.push(this.prepareClip(c, t));
    }
    await Promise.all(jobs);
  }

  private async prepareClip(c: Clip, t: number): Promise<void> {
    const m = getMedia(c.mediaId);
    if (!m) return;
    const reader = await this.readers.get(c.id, m.blob);
    // Outside the clip (during a transition) the source may run out: hold its first or last frame.
    if (reader) {
      const end = Math.max(0, reader.duration - 1e-3);
      const pic = await reader.pictureAt(Math.max(0, Math.min(sourceTime(c, t) + FRAME_NUDGE, end)));
      if (pic) {
        this.pictures.set(c.id, pic);
        this.stats.decoded++;
        return;
      }
    }
    const v = await this.video(c);
    if (v) {
      this.stats.seeked++;
      await seekExact(v, Math.max(0, Math.min(sourceTime(c, t) + FRAME_NUDGE, Math.max(0, v.duration - 0.001))));
    }
  }

  private async video(c: Clip): Promise<HTMLVideoElement | null> {
    const m = getMedia(c.mediaId);
    if (!m) return null;
    let v = this.videos.get(c.id);
    if (!v) {
      v = document.createElement('video');
      v.muted = true;
      v.preload = 'auto';
      v.playsInline = true;
      v.src = m.url;
      this.videos.set(c.id, v);
      if (v.readyState < 1)
        await new Promise<void>((r) => {
          const done = () => r();
          v!.addEventListener('loadedmetadata', done, { once: true });
          v!.addEventListener('error', done, { once: true });
        });
    }
    return v;
  }

  picture(clip: Clip, t: number): Picture | null {
    const m = getMedia(clip.mediaId);
    if (!m) return null;
    if (clip.kind === 'image') return clipPicture(m, clip, t);
    const pic = this.pictures.get(clip.id);
    if (pic) return pic;
    const v = this.videos.get(clip.id);
    if (!v || v.readyState < 2) return null;
    return { el: v, w: v.videoWidth, h: v.videoHeight };
  }

  dispose(): void {
    for (const v of this.videos.values()) {
      v.removeAttribute('src');
      v.load();
    }
    this.videos.clear();
    this.pictures.clear();
    void this.readers.close();
  }
}

/** How the last export read its video frames: frames decoded in order, and frames found by seeking (for checks). */
export let lastExportReading = { decoded: 0, seeked: 0, readMs: 0, drawMs: 0, totalMs: 0 };

export interface ExportOptions {
  width: number;
  height: number;
  fps: number;
  /** Video bit rate in bits per second; missing uses the recommended rate. */
  bitrate?: number;
  /** Missing picks the best codec this browser has. */
  codec?: VideoCodecId;
  container?: Container;
  /** Sound already mixed for this export; missing mixes it here. Null makes a silent file. */
  audio?: AudioBuffer | null;
  onStage?: (stage: string) => void;
  onProgress?: (fraction: number) => void;
  isCancelled?: () => boolean;
  /** Drawn as the first frame in place of the video's own (the cover, when it is set to show first). */
  firstFrame?: ImageBitmap | null;
}

/** Exports the whole project to a video file (MP4 unless WebM is asked for). */
export async function exportProject(p: Project, o: ExportOptions): Promise<EncodeResult> {
  const duration = projectDuration(p);
  if (duration <= 0) throw new Error('The timeline is empty');
  await document.fonts?.ready;
  // Photos with 3D zoom need their depth before the first frame is drawn.
  await zoom3dReady(p, o.onStage);
  let audio = o.audio;
  if (audio === undefined) {
    o.onStage?.('Mixing sound');
    audio = await mixProjectAudio(p);
  }
  o.onStage?.('Rendering video');
  const src = new ExportSource();
  lastExportReading = src.stats;
  const started = performance.now();
  try {
    return await encodeVideo({
      width: o.width,
      height: o.height,
      fps: o.fps,
      frameCount: Math.max(1, Math.round(duration * o.fps)),
      audio,
      bitrate: o.bitrate,
      codec: o.codec,
      container: o.container,
      onProgress: o.onProgress,
      isCancelled: o.isCancelled,
      draw: async (ctx, i, t) => {
        if (i === 0 && o.firstFrame) {
          ctx.drawImage(o.firstFrame, 0, 0, o.width, o.height);
          return;
        }
        const a = performance.now();
        await src.prepare(p, t);
        const b = performance.now();
        renderFrame(ctx, p, t, o.width, o.height, src);
        src.stats.readMs += b - a;
        src.stats.drawMs += performance.now() - b;
      },
    });
  } finally {
    src.stats.totalMs = performance.now() - started;
    src.dispose();
  }
}

/** One frame of the project as a picture file (JPEG unless another type is asked for). */
export async function renderStill(p: Project, t: number, width: number, height: number, type = 'image/jpeg', quality = 0.92): Promise<Blob> {
  await document.fonts?.ready;
  await zoom3dReady(p);
  const src = new ExportSource();
  try {
    await src.prepare(p, t);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { alpha: FRAME_ALPHA })!;
    renderFrame(ctx, p, t, width, height, src);
    return await canvas.convertToBlob({ type, quality });
  } finally {
    src.dispose();
  }
}

export interface GifOptions {
  width: number;
  height: number;
  /** Frames per second; GIFs keep to whole hundredths of a second, so 10, 12.5, 20 or 25 play exactly. */
  fps?: number;
  onProgress?: (fraction: number) => void;
  isCancelled?: () => boolean;
}

/** Exports the whole project as a looping animated GIF, without sound. */
export async function exportGif(p: Project, o: GifOptions): Promise<Blob> {
  const duration = projectDuration(p);
  if (duration <= 0) throw new Error('The timeline is empty');
  await document.fonts?.ready;
  await zoom3dReady(p);
  const fps = o.fps ?? 10;
  const frames = Math.max(1, Math.round(duration * fps));
  const canvas = new OffscreenCanvas(o.width, o.height);
  const ctx = canvas.getContext('2d', { alpha: FRAME_ALPHA, willReadFrequently: true })!;
  const gif = new GifWriter(o.width, o.height);
  const src = new ExportSource();
  try {
    let shown = 0;
    for (let i = 0; i < frames; i++) {
      if (o.isCancelled?.()) throw new Cancelled();
      const t = i / fps;
      await src.prepare(p, t);
      renderFrame(ctx, p, t, o.width, o.height, src);
      // Whole hundredths that add up to the real time, so long GIFs don't drift.
      const until = Math.round(((i + 1) * 100) / fps);
      gif.addFrame(ctx.getImageData(0, 0, o.width, o.height).data, until - shown);
      shown = until;
      if (i % 2 === 0) {
        o.onProgress?.((i + 1) / frames);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    o.onProgress?.(1);
    return gif.finish();
  } finally {
    src.dispose();
  }
}

/** Output size for a target short side, keeping the project's shape. Sizes are even, as encoders need. */
export function exportSize(p: Project, shortSide: number): [number, number] {
  const k = shortSide / Math.min(p.width, p.height);
  let w = Math.round((p.width * k) / 2) * 2;
  let h = Math.round((p.height * k) / 2) * 2;
  const max = 4096;
  if (Math.max(w, h) > max) {
    const s = max / Math.max(w, h);
    w = Math.round((w * s) / 2) * 2;
    h = Math.round((h * s) / 2) * 2;
  }
  return [w, h];
}

// ---------- live recording ----------

export interface LiveEncoder {
  /** Encodes what the canvas shows now, stamped at `t` seconds from the start. */
  frame(canvas: HTMLCanvasElement | OffscreenCanvas, t: number): void;
  /** Encodes a piece of stereo sound at SAMPLE_RATE that follows the last one. */
  sound(left: Float32Array, right: Float32Array): void;
  /** True when the sound could be encoded. */
  readonly hasSound: boolean;
  finish(): Promise<Blob>;
  abort(): void;
}

/** An MP4 written while it is being recorded: frames and sound go to the encoders as they arrive, so the file can be seeked at once. */
export async function startLiveEncoder(width: number, height: number, fps: number, withSound: boolean): Promise<LiveEncoder> {
  const vc = await pickVideo(width, height, fps);
  if (!vc) throw new Error('This browser cannot encode video. Use a recent Chrome or Edge.');
  const ac = withSound ? await pickAudio('mp4') : null;
  const { muxer, buffer } = await makeMuxer('mp4', { mux: vc.mux, width, height, fps }, ac);
  let failure: Error | null = null;
  const guard = (add: () => void) => {
    if (failure) return;
    try {
      add();
    } catch (e) {
      failure = e as Error;
    }
  };
  const venc = new VideoEncoder({ output: (c, m) => guard(() => muxer.addVideoChunk(c, m)), error: (e) => (failure = e as Error) });
  venc.configure({ ...vc.config, latencyMode: 'realtime' });
  let aenc: AudioEncoder | null = null;
  if (ac) {
    aenc = new AudioEncoder({ output: (c, m) => guard(() => muxer.addAudioChunk(c, m)), error: (e) => (failure = e as Error) });
    aenc.configure(ac.config);
  }
  const frameDur = Math.round(1e6 / fps);
  let frames = 0;
  let lastT = -1;
  let samples = 0;
  let done = false;
  const keyEvery = Math.round(fps * 2);
  const close = () => {
    try {
      if (venc.state !== 'closed') venc.close();
      if (aenc && aenc.state !== 'closed') aenc.close();
    } catch {
      /* closed already */
    }
  };
  return {
    hasSound: !!ac,
    frame(canvas, t) {
      if (done || failure) return;
      // Stamps must rise; a frame that comes too soon after the last is skipped, and the encoder queue is kept short.
      const ts = Math.round(t * 1e6);
      if (ts <= lastT || venc.encodeQueueSize > 8) return;
      const f = new VideoFrame(canvas, { timestamp: ts, duration: frameDur });
      venc.encode(f, { keyFrame: frames % keyEvery === 0 });
      f.close();
      frames++;
      lastT = ts;
    },
    sound(left, right) {
      if (done || failure || !aenc) return;
      const n = left.length;
      const data = new Float32Array(n * 2);
      data.set(left, 0);
      data.set(right, n);
      const ad = new AudioData({ format: 'f32-planar', sampleRate: SAMPLE_RATE, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((samples / SAMPLE_RATE) * 1e6), data });
      aenc.encode(ad);
      ad.close();
      samples += n;
    },
    async finish() {
      done = true;
      try {
        await venc.flush();
        if (aenc) await aenc.flush();
        if (failure) throw failure;
        if (!frames) throw new Error('Nothing was recorded.');
        close();
        await muxer.finalize();
        return new Blob([buffer()], { type: 'video/mp4' });
      } catch (e) {
        close();
        throw e;
      }
    },
    abort() {
      done = true;
      close();
    },
  };
}
