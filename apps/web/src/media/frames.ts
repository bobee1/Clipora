import type { Input, VideoSample, VideoSampleSink } from 'mediabunny';
import type { Picture } from '../engine/compositor';
import { seekExact } from '../export/encode';

/** How far ahead a wanted time may be before the reader jumps there instead of decoding every frame in between. */
const JUMP_AHEAD = 3;
/** Frames are matched by start time; this absorbs rounding in stored times. */
const EPS = 1e-6;

/**
 * Reads a video file's frames in order with WebCodecs, decoding each frame once.
 *
 * Asking for times that only go forward (as export and the processing tools do) costs one decode per frame, where
 * seeking a video element costs a decode from the last keyframe for every frame. A time behind the current frame, or
 * far ahead of it, restarts reading from the nearest keyframe.
 *
 * `frameAt(t)` gives the frame a video element would show at currentTime t: the last frame starting at or before t,
 * or the first frame when t is before it.
 */
export class FrameReader {
  private iter: AsyncGenerator<VideoSample, void, unknown> | null = null;
  private cur: VideoSample | null = null;
  private next: VideoSample | null = null;
  private ended = false;
  /** The frame held is the file's first, shown early because t is before it. */
  private early = false;
  private rotated: OffscreenCanvas | null = null;
  private rotatedFor: VideoSample | null = null;
  private closed = false;
  /** Frames decoded so far, for checks. */
  decoded = 0;
  /** Times reading restarted from a keyframe, for checks. */
  restarts = 0;

  private constructor(
    private input: Input,
    private sink: VideoSampleSink,
    readonly width: number,
    readonly height: number,
    readonly duration: number,
  ) {}

  /** Opens a file; null when this browser can't decode it this way (the caller then seeks a video element). */
  static async open(blob: Blob): Promise<FrameReader | null> {
    if (typeof VideoDecoder === 'undefined') return null;
    let input: Input | null = null;
    try {
      // The file reader is loaded on first use, so it isn't part of the editor's first download.
      const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } = await import('mediabunny');
      input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) {
        input.dispose();
        return null;
      }
      const duration = await input.computeDuration();
      const sink = new VideoSampleSink(track);
      return new FrameReader(input, sink, track.displayWidth, track.displayHeight, duration);
    } catch {
      input?.dispose();
      return null;
    }
  }

  private async restart(t: number): Promise<void> {
    this.drop();
    this.restarts++;
    // Start a little before t: the iterator begins at a keyframe anyway, and this makes sure the frame showing at t
    // is among those read even when t falls inside a frame.
    this.iter = this.sink.samples(Math.max(0, t - 0.5));
    this.ended = false;
  }

  private drop(): void {
    void this.iter?.return(undefined);
    this.iter = null;
    this.cur?.close();
    this.next?.close();
    this.cur = null;
    this.next = null;
    this.early = false;
  }

  /** The frame showing at source time t, or null if the file has none. Valid until the next call. */
  async frameAt(t: number): Promise<VideoSample | null> {
    if (this.closed) return null;
    const curT = this.cur?.timestamp ?? -Infinity;
    if (!this.iter || (t < curT - EPS && !this.early) || t > curT + JUMP_AHEAD) {
      // A time inside the frame already held needs nothing new.
      if (this.cur && t >= curT - EPS && (this.next ? t < this.next.timestamp - EPS : this.ended)) return this.cur;
      await this.restart(t);
    }
    for (;;) {
      if (!this.next) {
        if (this.ended || !this.iter) break;
        const r = await this.iter.next();
        if (r.done) {
          this.ended = true;
          break;
        }
        this.decoded++;
        this.next = r.value;
      }
      if (this.next.timestamp <= t + EPS) {
        // The next frame has started by t: it replaces the one held.
        this.cur?.close();
        this.cur = this.next;
        this.next = null;
        this.early = false;
      } else {
        // Before the file's first frame, show the first frame, as a video element does.
        if (!this.cur) {
          this.cur = this.next;
          this.next = null;
          this.early = true;
        }
        break;
      }
    }
    return this.cur;
  }

  /** The frame at t as a picture for the compositor, turned upright if the file says it is rotated. */
  async pictureAt(t: number): Promise<Picture | null> {
    const s = await this.frameAt(t);
    if (!s) return null;
    if (!s.rotation && !s.flip) return { el: s.toCanvasImageSource(), w: s.displayWidth, h: s.displayHeight };
    if (this.rotatedFor !== s) {
      const w = s.displayWidth;
      const h = s.displayHeight;
      if (!this.rotated || this.rotated.width !== w || this.rotated.height !== h) this.rotated = new OffscreenCanvas(w, h);
      const ctx = this.rotated.getContext('2d')!;
      ctx.clearRect(0, 0, w, h);
      s.draw(ctx, 0, 0, w, h);
      this.rotatedFor = s;
    }
    return { el: this.rotated!, w: this.rotated!.width, h: this.rotated!.height };
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.drop();
    this.rotatedFor = null;
    this.input.dispose();
  }
}

/** Opens a reader for each file once and shares it between the callers that ask for the same key. */
export class ReaderPool {
  private readers = new Map<string, Promise<FrameReader | null>>();

  get(key: string, blob: Blob): Promise<FrameReader | null> {
    let r = this.readers.get(key);
    if (!r) {
      r = FrameReader.open(blob);
      this.readers.set(key, r);
    }
    return r;
  }

  async close(): Promise<void> {
    const all = [...this.readers.values()];
    this.readers.clear();
    for (const r of all) (await r)?.close();
  }
}

/**
 * A frame grabber for the tools that read a video frame by frame (proxies, processing, tracking): reads in order with
 * WebCodecs when it can, and otherwise seeks the given video element.
 */
export class FrameGrab {
  private constructor(
    private reader: FrameReader | null,
    private v: HTMLVideoElement,
  ) {}

  static async open(blob: Blob, v: HTMLVideoElement): Promise<FrameGrab> {
    return new FrameGrab(await FrameReader.open(blob), v);
  }

  /** True when frames come from WebCodecs, for checks. */
  get decoding(): boolean {
    return !!this.reader;
  }

  /** The frame showing at source time t. Draw it before the next call. */
  async at(t: number): Promise<Picture> {
    if (this.reader) {
      const p = await this.reader.pictureAt(t);
      if (p) return p;
    }
    await seekExact(this.v, t);
    return { el: this.v, w: this.v.videoWidth, h: this.v.videoHeight };
  }

  close(): void {
    this.reader?.close();
    this.reader = null;
  }
}
