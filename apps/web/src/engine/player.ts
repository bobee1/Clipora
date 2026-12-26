import { FRAME_ALPHA } from './canvas2d';
import { FRAME_NUDGE } from '../export/encode';
import { projectDuration, sceneClips, sceneSoon, sceneVisibleAt, sourceTime, speedAt, type Clip, type Project } from '@clipora/core';
import { editor, getPlayhead, onPlayhead, setPlayhead } from '../state/editor';
import { clipPicture, clipSound, getMedia } from '../media/library';
import { previewUrl } from '../media/proxy';
import { renderFrame, type FrameSource, type Picture } from './compositor';
import { scheduleAudio, type Scheduled } from './audio';
import { getSkim, onSkim, setSkim } from '../state/skim';

/**
 * Preview playback. One <video> element per video clip plays in sync with an AudioContext clock;
 * sound is played from decoded buffers so it is sample-accurate, the same way export mixes it.
 */
class Player {
  private canvas: HTMLCanvasElement | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private audio: AudioContext | null = null;
  private master: GainNode | null = null;
  /** After the meters: silences the speakers without silencing the meters. */
  private out: GainNode | null = null;
  private meterTaps: [AnalyserNode, AnalyserNode] | null = null;
  private meterBuf: [Float32Array, Float32Array] | null = null;
  private scheduled: Scheduled | null = null;
  private videos = new Map<string, HTMLVideoElement>();
  private dirty = true;
  private startT = 0;
  private t0 = 0;
  private raf = 0;
  private lastProject: Project | null = null;
  private lastMediaVersion = -1;
  private pending = false;
  /** A clip's video is still opening for the first time (no picture yet), so the last frame is held a little longer. */
  private opening = false;
  private drawn = false;
  private holdSince = 0;

  attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    this.ctx2d = canvas.getContext('2d', { alpha: FRAME_ALPHA });
    this.drawn = false;
    this.dirty = true;
    if (!this.raf) this.raf = requestAnimationFrame(this.loop);
  }

  detach(canvas: HTMLCanvasElement): void {
    if (this.canvas === canvas) {
      this.canvas = null;
      this.ctx2d = null;
    }
  }

  constructor() {
    onPlayhead(() => {
      this.dirty = true;
    });
    onSkim(() => {
      this.dirty = true;
    });
    editor.subscribe(() => {
      const s = editor.get();
      if (s.project !== this.lastProject) {
        this.lastProject = s.project;
        this.dirty = true;
        if (s.playing) this.restartAudio();
      }
      if (s.mediaVersion !== this.lastMediaVersion) {
        this.lastMediaVersion = s.mediaVersion;
        this.dirty = true;
      }
    });
  }

  invalidate(): void {
    this.dirty = true;
  }

  private shownWidth = 0;

  /** The player's on-screen width in CSS pixels, which sets how sharp the preview is drawn. */
  setShownWidth(w: number): void {
    if (w !== this.shownWidth) {
      this.shownWidth = w;
      this.dirty = true;
    }
  }

  private ensureAudio(): AudioContext {
    if (!this.audio) {
      this.audio = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
      this.master = this.audio.createGain();
      // Two channels always, so a mono clip shows on both meters, as it is heard on both speakers.
      this.master.channelCount = 2;
      this.master.channelCountMode = 'explicit';
      this.master.channelInterpretation = 'speakers';
      this.out = this.audio.createGain();
      this.out.gain.value = this.outputMuted ? 0 : 1;
      this.master.connect(this.out);
      this.out.connect(this.audio.destination);
      const split = this.audio.createChannelSplitter(2);
      this.master.connect(split);
      const tap = (i: number) => {
        const a = this.audio!.createAnalyser();
        a.fftSize = 2048;
        split.connect(a, i);
        return a;
      };
      this.meterTaps = [tap(0), tap(1)];
      this.meterBuf = [new Float32Array(2048), new Float32Array(2048)];
    }
    return this.audio;
  }

  private outputMuted = false;

  /** Silences the preview's sound without stopping it, e.g. while a voice-over is recorded. */
  setOutputMuted(m: boolean): void {
    this.outputMuted = m;
    if (this.out) this.out.gain.value = m ? 0 : 1;
  }

  /** The last stretch of sound sent to the speakers, left and right, for the level meters; null before any sound. */
  meterSamples(): [Float32Array, Float32Array] | null {
    if (!this.meterTaps || !this.meterBuf) return null;
    this.meterTaps[0].getFloatTimeDomainData(this.meterBuf[0] as Float32Array<ArrayBuffer>);
    this.meterTaps[1].getFloatTimeDomainData(this.meterBuf[1] as Float32Array<ArrayBuffer>);
    return this.meterBuf;
  }

  isPlaying(): boolean {
    return editor.get().playing;
  }

  /**
   * Opens the sound card ahead of the first Play. Firefox takes about a third of a second to start an AudioContext,
   * and the browsers only let one start in a click or key press, so the editor calls this on the first one.
   */
  warmAudio(): void {
    const ac = this.ensureAudio();
    if (ac.state === 'suspended') void ac.resume().catch(() => undefined);
  }

  play(): void {
    const p = editor.get().project;
    const d = projectDuration(p);
    if (d <= 0) return;
    if (getPlayhead() >= d - 1 / p.fps) setPlayhead(0);
    setSkim(null);
    const ac = this.ensureAudio();
    void ac.resume();
    this.startT = getPlayhead();
    this.t0 = ac.currentTime + 0.06;
    this.wallFrom = null;
    this.heardAt = { audio: ac.currentTime, wall: performance.now() / 1000 };
    editor.set({ playing: true });
    this.restartAudio();
  }

  pause(): void {
    if (!editor.get().playing) return;
    editor.set({ playing: false });
    // Stop on the frame that is showing, so a cut made after pausing lands exactly on it.
    const fps = editor.get().project.fps;
    setPlayhead(Math.floor(getPlayhead() * fps + 1e-6) / fps);
    this.scheduled?.stop();
    this.scheduled = null;
    for (const v of this.videos.values()) v.pause();
    this.dirty = true;
  }

  private stopRange: (() => void) | null = null;

  /** Plays from t0 and stops at t1, for previewing a stretch such as an animation. */
  playRange(t0: number, t1: number): void {
    this.stopRange?.();
    this.pause();
    setPlayhead(Math.max(0, t0));
    this.play();
    const off = onPlayhead((t) => {
      if (!editor.get().playing) return done();
      if (t >= t1) {
        this.pause();
        setPlayhead(t1);
        done();
      }
    });
    const done = () => {
      off();
      if (this.stopRange === done) this.stopRange = null;
    };
    this.stopRange = done;
  }

  toggle(): void {
    if (editor.get().playing) this.pause();
    else this.play();
  }

  /** Jumps while playing keeps playing from the new point. */
  seek(t: number): void {
    setPlayhead(t);
    if (editor.get().playing) {
      this.startT = getPlayhead();
      this.t0 = (this.audio?.currentTime ?? 0) + 0.04;
      if (this.wallFrom) this.wallFrom = { t: this.startT, wall: performance.now() / 1000 };
      this.restartAudio();
      for (const v of this.videos.values()) v.pause();
    }
  }

  private restartAudio(): void {
    this.scheduled?.stop();
    if (!this.audio || !this.master) return;
    const now = this.clock();
    this.startT = now;
    this.t0 = this.audio.currentTime + 0.04;
    if (this.wallFrom) this.wallFrom = { t: now, wall: performance.now() / 1000 };
    this.scheduled = scheduleAudio(this.audio, this.master, editor.get().project, now, this.t0, clipSound);
  }

  /** The sound card's clock and when it last moved, to tell when it has stopped (see clock). */
  private heardAt = { audio: -1, wall: 0 };
  /** While the sound card's clock stands still: the time and the moment the wall clock took over. */
  private wallFrom: { t: number; wall: number } | null = null;

  /**
   * Where playing has got to. The sound card's clock leads, so picture and sound stay together; but where it stands
   * still while playing (no sound output, as on a computer with no speakers or with its sound device busy, where
   * Firefox's never moves), the wall clock carries on from there, so the video still plays.
   */
  private clock(): number {
    if (!editor.get().playing || !this.audio) return getPlayhead();
    const wall = performance.now() / 1000;
    const a = this.audio.currentTime;
    if (a !== this.heardAt.audio) {
      this.heardAt = { audio: a, wall };
      if (this.wallFrom) {
        // the sound card's clock moves again: it leads from here, with the sound started again at the picture
        this.startT = this.wallFrom.t + (wall - this.wallFrom.wall);
        this.t0 = a;
        this.wallFrom = null;
        queueMicrotask(() => editor.get().playing && this.restartAudio());
      }
    } else if (!this.wallFrom && (this.audio.state !== 'running' || wall - this.heardAt.wall > 0.5)) {
      // A sound card still starting up (Firefox takes about a third of a second to open one) or stopped: the
      // picture goes on by the wall clock, and the sound joins it once the card's clock moves
      this.wallFrom = { t: this.startT + Math.max(0, a - this.t0), wall };
    }
    if (this.wallFrom) return this.wallFrom.t + (wall - this.wallFrom.wall);
    return this.startT + Math.max(0, a - this.t0);
  }

  private video(c: Clip): HTMLVideoElement | null {
    let v = this.videos.get(c.id);
    const m = getMedia(c.mediaId);
    if (!m) return null;
    // With proxies on, a heavy video plays from its small copy; when the copy arrives (or proxies go off) the
    // element is swapped and the next frame seeks it to the playhead.
    const url = previewUrl(m);
    if (v && (v.dataset.media !== m.asset.id || v.src !== url)) {
      v.pause();
      v.removeAttribute('src');
      this.videos.delete(c.id);
      v = undefined;
    }
    if (!v) {
      v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      v.crossOrigin = 'anonymous';
      v.dataset.media = m.asset.id;
      v.src = url;
      v.addEventListener('seeked', () => (this.dirty = true));
      v.addEventListener('loadeddata', () => (this.dirty = true));
      this.videos.set(c.id, v);
    }
    return v;
  }

  private syncVideos(p: Project, t: number, playing: boolean): void {
    const live = new Set<string>();
    this.pending = false;
    this.opening = false;
    // Clips inside compound clips play too, each with its own element named by its path ("outer/inner").
    const all = sceneClips(p);
    for (const sc of all) {
      const c = sc.clip;
      if (c.kind !== 'video') continue;
      const active = sceneVisibleAt(sc, t);
      const soon = !active && sceneSoon(sc, t, 1.5);
      if (!active && !soon) continue;
      const v = this.video(c);
      if (!v) continue;
      live.add(c.id);
      const raw = sourceTime(c, t);
      const end = isFinite(v.duration) && v.duration > 0 ? v.duration - 0.001 : Infinity;
      // During a transition a clip can be shown before its start or after its source runs out: hold that edge frame.
      const hold = active && (raw < 0 || raw > end - 0.05);
      const target = active ? Math.max(0, Math.min(raw, end)) : c.inPoint;
      if (active && (v.seeking || v.readyState < 2)) this.pending = true;
      if (active && v.readyState < 2 && !v.error) this.opening = true;
      if (active && playing && !hold) {
        const sp = speedAt(c, t);
        const rate = Math.min(16, Math.max(0.0625, Math.round(sp * 100) / 100));
        if (v.paused) {
          // A clip coming up was parked on its first frame: start it from there without another seek.
          if (Math.abs(v.currentTime - target) > 0.1 * Math.max(1, sp)) v.currentTime = target;
          if (Math.abs(v.playbackRate - rate) > 0.005) v.playbackRate = rate;
          void v.play().catch(() => {});
        } else {
          // The sound clock leads; the picture follows it. A big gap is a jump, a small one is closed by playing the
          // video a little faster or slower, so pictures and sound stay within a frame of each other without stutter.
          const drift = v.currentTime - target;
          if (Math.abs(drift) > 0.25 * Math.max(1, sp)) {
            v.currentTime = target;
            v.playbackRate = rate;
          } else {
            const fix = Math.abs(drift) < 0.012 ? 0 : Math.max(-0.1, Math.min(0.1, drift * 1.5));
            const want = Math.min(16, Math.max(0.0625, rate * (1 - fix)));
            if (Math.abs(v.playbackRate - want) > 0.004) v.playbackRate = want;
          }
        }
      } else {
        if (!v.paused) v.pause();
        // A small threshold: processed copies can hold several frames per project frame.
        // Frame times are stored to the microsecond, so a time right on a frame's start can land just before it and
        // show the frame before. A nudge well under any frame's length always lands inside the wanted frame.
        const at = Math.min(target + FRAME_NUDGE, end);
        if (!v.seeking && Math.abs(v.currentTime - at) > 1e-4) v.currentTime = at;
      }
      // A seek started just now counts too, so this frame holds the last picture instead of drawing a stale one.
      if (active && v.seeking) this.pending = true;
    }
    for (const [id, v] of this.videos) {
      if (live.has(id)) continue;
      if (!v.paused) v.pause();
      if (!all.some((x) => x.clip.id === id)) {
        v.removeAttribute('src');
        v.load();
        this.videos.delete(id);
      }
    }
  }

  /** The element the preview plays a clip from: its address and picture size (for checks). */
  videoInfo(clipId: string): { src: string; w: number; h: number; ready: boolean } | null {
    const v = this.videos.get(clipId);
    return v ? { src: v.src, w: v.videoWidth, h: v.videoHeight, ready: v.readyState >= 2 } : null;
  }

  readonly source: FrameSource = {
    picture: (clip: Clip, t: number): Picture | null => {
      const m = getMedia(clip.mediaId);
      if (!m) return null;
      if (clip.kind === 'image') return clipPicture(m, clip, t);
      const v = this.videos.get(clip.id);
      if (!v || v.readyState < 2) return null;
      return { el: v, w: v.videoWidth, h: v.videoHeight };
    },
  };

  private loop = (): void => {
    this.raf = requestAnimationFrame(this.loop);
    const s = editor.get();
    const p = s.project;
    let t = getPlayhead();
    if (s.playing) {
      t = this.clock();
      const d = projectDuration(p);
      if (t >= d) {
        setPlayhead(d);
        this.pause();
        t = d;
      } else setPlayhead(t);
      this.dirty = true;
    } else {
      // The preview axis: the frame under the pointer on the timeline, while the playhead stays where it is.
      const k = getSkim();
      if (k !== null) t = Math.min(k, Math.max(0, projectDuration(p) - 1 / p.fps));
    }
    this.syncVideos(p, t, s.playing);
    if (!this.dirty || !this.canvas || !this.ctx2d) return;
    const c = this.canvas;
    // While a video is still seeking it has no picture to give; drawing then would flash black. Keep the last frame on
    // screen until the new one is ready (for up to half a second, or a little longer while a newly added video opens, so a
    // file that never loads can't freeze the view).
    const now = performance.now();
    if (this.pending && this.drawn) {
      if (!this.holdSince) this.holdSince = now;
      if (now - this.holdSince < (this.opening ? 2500 : 500)) return;
    }
    this.holdSince = 0;
    this.dirty = s.playing;
    // The preview renders at the size it is shown at on this screen (counting the screen's pixel density), between
    // half and the full project size: sharp in a big or full-screen player, light in a small one.
    const k = Math.max(0.5, Math.min(1, (this.shownWidth * (window.devicePixelRatio || 1)) / p.width));
    const W = Math.max(2, Math.round((p.width * k) / 2) * 2);
    const H = Math.max(2, Math.round((p.height * k) / 2) * 2);
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    renderFrame(this.ctx2d, p, t, c.width, c.height, this.source);
    this.drawn = true;
    // While a seek is pending, keep drawing so the frame appears as soon as it is ready.
    if (this.pending) this.dirty = true;
  };
}

export const player = new Player();
