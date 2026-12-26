import { isNativeApp } from '../platform/nativeApp';
import { bubbleRect, containRect, coverRect, recordingName, recordSize, type BubbleCorner, type RecordSource } from '@clipora/core';
import { startLiveEncoder, type LiveEncoder } from '../export/encode';
import { SAMPLE_RATE } from '../media/library';
import { player } from '../engine/player';
import { addMediaToTimeline, importFiles } from './actions';
import { createStore, useStore } from './createStore';
import { getPlayhead, toast } from './editor';

/** What the record panel remembers between visits. */
export interface RecordSettings {
  source: RecordSource;
  mic: boolean;
  corner: BubbleCorner;
  /** Teleprompter speed, 1 to 10 (68 to 230 words a minute). */
  speed: number;
  /** Teleprompter text size in pixels. */
  size: number;
  /** Teleprompter text flipped left to right, for a mirror rig. */
  mirror: boolean;
  /** The script moves only while the microphone hears speech. */
  voice: boolean;
}

export interface RecordState extends RecordSettings {
  phase: 'idle' | 'starting' | 'countdown' | 'recording' | 'saving';
  count: number;
  /** Seconds recorded so far. */
  elapsed: number;
  /** Sound level, 0 to 1. */
  level: number;
  /** The recording's size. */
  width: number;
  height: number;
  /** True when sound is being recorded. */
  sound: boolean;
}

const KEY = 'clipora.record';
const DEFAULTS: RecordSettings = { source: 'screen', mic: true, corner: 'br', speed: 5, size: 34, mirror: false, voice: false };

/** A script typed before scripts were kept with each project; the first project opened takes it. */
export let legacyScript = '';
export function takeLegacyScript(): string {
  const s = legacyScript;
  legacyScript = '';
  return s;
}

function loadSettings(): RecordSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<RecordSettings> & { prompt?: unknown };
    if (typeof s.prompt === 'string') legacyScript = s.prompt.slice(0, 20000);
    return {
      source: s.source === 'camera' || s.source === 'both' ? s.source : 'screen',
      mic: s.mic !== false,
      corner: (['tl', 'tr', 'bl', 'br'] as const).includes(s.corner as BubbleCorner) ? (s.corner as BubbleCorner) : 'br',
      speed: Math.max(1, Math.min(10, Number(s.speed) || DEFAULTS.speed)),
      size: Math.max(20, Math.min(72, Number(s.size) || DEFAULTS.size)),
      mirror: s.mirror === true,
      voice: s.voice === true,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export const recorder = createStore<RecordState>({ ...loadSettings(), phase: 'idle', count: 0, elapsed: 0, level: 0, width: 0, height: 0, sound: false });
export const useRecorder = <T,>(sel: (s: RecordState) => T) => useStore(recorder, sel);

export function setRecordSettings(patch: Partial<RecordSettings>): void {
  recorder.set(patch);
  const s = recorder.get();
  const keep: RecordSettings = { source: s.source, mic: s.mic, corner: s.corner, speed: s.speed, size: s.size, mirror: s.mirror, voice: s.voice };
  try {
    localStorage.setItem(KEY, JSON.stringify(keep));
  } catch {
    /* private mode */
  }
}

export const FPS = 30;

/** The newest picture from a live video track. */
interface Live {
  track: MediaStreamTrack;
  frame: VideoFrame | null;
  /** Used when the browser can't hand over frames directly. */
  video: HTMLVideoElement | null;
  stop: () => void;
}

function watchTrack(track: MediaStreamTrack): Live {
  const live: Live = { track, frame: null, video: null, stop: () => {} };
  const Processor = (window as unknown as { MediaStreamTrackProcessor?: new (o: { track: MediaStreamTrack }) => { readable: ReadableStream<VideoFrame> } }).MediaStreamTrackProcessor;
  if (Processor) {
    const reader = new Processor({ track }).readable.getReader();
    let on = true;
    void (async () => {
      while (on) {
        const r = await reader.read().catch(() => ({ done: true, value: undefined }));
        if (r.done || !r.value) break;
        if (!on) {
          r.value.close();
          break;
        }
        live.frame?.close();
        live.frame = r.value;
      }
    })();
    live.stop = () => {
      on = false;
      void reader.cancel().catch(() => {});
      live.frame?.close();
      live.frame = null;
    };
  } else {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.srcObject = new MediaStream([track]);
    void v.play().catch(() => {});
    live.video = v;
    live.stop = () => {
      v.pause();
      v.srcObject = null;
    };
  }
  return live;
}

function liveSize(l: Live | null): { w: number; h: number } {
  if (!l) return { w: 0, h: 0 };
  if (l.frame) return { w: l.frame.displayWidth, h: l.frame.displayHeight };
  if (l.video) return { w: l.video.videoWidth, h: l.video.videoHeight };
  return { w: 0, h: 0 };
}
function liveImage(l: Live | null): CanvasImageSource | null {
  if (!l) return null;
  if (l.frame) return l.frame as unknown as CanvasImageSource;
  if (l.video && l.video.videoWidth) return l.video;
  return null;
}

let streams: MediaStream[] = [];
let screen: Live | null = null;
let camera: Live | null = null;
let audio: { ctx: AudioContext; an: AnalyserNode; node: ScriptProcessorNode } | null = null;
let enc: LiveEncoder | null = null;
let ticker: Worker | null = null;
let t0 = 0;
let at = 0;
let session = 0;
let takes = 0;
/** The canvas the recording is drawn on; the recording window shows it. */
export let liveCanvas: HTMLCanvasElement | null = null;

function cleanup(): void {
  ticker?.terminate();
  ticker = null;
  screen?.stop();
  camera?.stop();
  screen = camera = null;
  if (audio) {
    audio.node.onaudioprocess = null;
    void audio.ctx.close().catch(() => {});
  }
  audio = null;
  for (const s of streams) s.getTracks().forEach((t) => t.stop());
  streams = [];
  enc?.abort();
  enc = null;
}

/** A timer in a worker, so frames keep coming while the person is in another tab (the browser slows page timers there). */
function startTicker(fn: () => void): void {
  const every = Math.round(1000 / FPS);
  const src = `let id=setInterval(()=>postMessage(Date.now()),${every});onmessage=()=>clearInterval(id);`;
  const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  ticker = new Worker(url);
  URL.revokeObjectURL(url);
  // On a slow machine drawing a frame can take longer than the gap between ticks. Ticks that waited in the queue
  // are dropped, so they don't pile up and freeze the page (the Stop button stays usable).
  ticker.onmessage = (e: MessageEvent<number>) => {
    if (Date.now() - e.data > every * 1.5) return;
    fn();
  };
}

function draw(ctx: CanvasRenderingContext2D, s: RecordState): void {
  const { width: W, height: H } = s;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const main = s.source === 'camera' ? camera : screen;
  const img = liveImage(main);
  if (img) {
    const { w, h } = liveSize(main);
    const r = s.source === 'camera' ? coverRect(w, h, { x: 0, y: 0, w: W, h: H }) : containRect(w, h, { x: 0, y: 0, w: W, h: H });
    ctx.drawImage(img, r.x, r.y, r.w, r.h);
  }
  if (s.source === 'both') {
    const cam = liveImage(camera);
    if (cam) {
      const b = bubbleRect(W, H, s.corner);
      const { w, h } = liveSize(camera);
      const r = coverRect(w, h, b);
      ctx.save();
      ctx.beginPath();
      ctx.arc(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(cam, r.x, r.y, r.w, r.h);
      ctx.restore();
      ctx.lineWidth = Math.max(2, b.w * 0.025);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.arc(b.x + b.w / 2, b.y + b.h / 2, b.w / 2 - ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

async function firstFrame(l: Live, my: number): Promise<boolean> {
  const until = performance.now() + 8000;
  while (performance.now() < until) {
    if (session !== my) return false;
    if (liveSize(l).w > 0) return true;
    await new Promise((r) => setTimeout(r, 30));
  }
  return liveSize(l).w > 0;
}

const failMsg = (what: string) => `Clipora couldn't use the ${what}. Allow it in the browser and try again.`;

/** Asks for the screen, camera and microphone as chosen, shows the recording window, counts down, then records. */
export async function startRecording(): Promise<void> {
  const s0 = recorder.get();
  if (s0.phase !== 'idle') return;
  const md = navigator.mediaDevices;
  if (!md?.getUserMedia || typeof VideoEncoder === 'undefined') {
    toast('This browser can’t record. Use a recent Chrome or Edge.', 5000);
    return;
  }
  const my = ++session;
  recorder.set({ phase: 'starting', elapsed: 0, level: 0, count: 0 });
  player.pause();
  at = getPlayhead();
  const fail = (msg: string) => {
    if (session === my) {
      cleanup();
      recorder.set({ phase: 'idle' });
      toast(msg, 5000);
    }
  };
  const src = isNativeApp() ? 'camera' : s0.source; // the phone apps can't record the screen
  const wantScreen = src !== 'camera';
  const wantCam = src !== 'screen';
  let screenStream: MediaStream | null = null;
  if (wantScreen) {
    if (!md.getDisplayMedia) return fail('This browser can’t record the screen. Try Camera instead.');
    try {
      screenStream = await md.getDisplayMedia({ video: { frameRate: FPS }, audio: true });
    } catch {
      return fail(failMsg('screen'));
    }
    if (session !== my) return void screenStream.getTracks().forEach((t) => t.stop());
    streams.push(screenStream);
  }
  let userStream: MediaStream | null = null;
  if (wantCam || s0.mic) {
    try {
      userStream = await md.getUserMedia({
        video: wantCam ? { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: FPS } } : false,
        audio: s0.mic ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false,
      });
    } catch {
      return fail(failMsg(wantCam && s0.mic ? 'camera and microphone' : wantCam ? 'camera' : 'microphone'));
    }
    if (session !== my) return void userStream.getTracks().forEach((t) => t.stop());
    streams.push(userStream);
  }
  const sv = screenStream?.getVideoTracks()[0];
  const cv = userStream?.getVideoTracks()[0];
  if (sv) {
    screen = watchTrack(sv);
    // Ending the share from the browser's own bar stops and keeps the recording.
    sv.addEventListener('ended', () => {
      if (session === my) void stopRecording();
    });
  }
  if (cv) camera = watchTrack(cv);
  const main = s0.source === 'camera' ? camera : screen;
  if (!main || !(await firstFrame(main, my))) return fail(`Clipora got no picture from the ${s0.source === 'camera' ? 'camera' : 'screen'}.`);
  if (camera && camera !== main) await firstFrame(camera, my);
  if (session !== my) return;
  const { w, h } = liveSize(main);
  const size = recordSize(w, h);

  // Sound: the microphone and the shared screen's sound, mixed at the project's sample rate.
  const soundTracks = [...(screenStream?.getAudioTracks() ?? []), ...(userStream?.getAudioTracks() ?? [])];
  if (soundTracks.length) {
    const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
    const mix = ctx.createGain();
    for (const t of soundTracks) ctx.createMediaStreamSource(new MediaStream([t])).connect(mix);
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    mix.connect(an);
    const node = ctx.createScriptProcessor(4096, 2, 2);
    mix.connect(node);
    const sink = ctx.createGain();
    sink.gain.value = 0;
    node.connect(sink).connect(ctx.destination);
    node.onaudioprocess = (e) => {
      if (recorder.get().phase !== 'recording' || !enc) return;
      const ib = e.inputBuffer;
      const L = new Float32Array(ib.getChannelData(0));
      const R = new Float32Array(ib.getChannelData(Math.min(1, ib.numberOfChannels - 1)));
      enc.sound(L, R);
    };
    void ctx.resume();
    audio = { ctx, an, node };
  }
  try {
    enc = await startLiveEncoder(size.width, size.height, FPS, !!audio);
  } catch (e) {
    return fail((e as Error).message);
  }
  if (session !== my) return;
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  liveCanvas = canvas;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  recorder.set({ phase: 'countdown', count: 3, width: size.width, height: size.height, sound: enc.hasSound });
  const buf = new Float32Array(1024);
  let n = 0;
  let shareEnded = false;
  startTicker(() => {
    const s = recorder.get();
    // A share the browser ended without telling (no ended event) stops and keeps the recording too
    if (s.phase === 'recording' && !shareEnded && sv?.readyState === 'ended' && session === my) {
      shareEnded = true;
      void stopRecording();
      return;
    }
    draw(ctx, s);
    if (s.phase === 'recording' && enc) {
      const t = (performance.now() - t0) / 1000;
      enc.frame(canvas, t);
      if (++n % 3 === 0) {
        let level = 0;
        if (audio) {
          audio.an.getFloatTimeDomainData(buf);
          for (const v of buf) level = Math.max(level, Math.abs(v));
        }
        recorder.set({ elapsed: t, level: Math.min(1, level * 1.4) });
      } else if (Math.floor(t) !== Math.floor(s.elapsed)) {
        // A new second shows at once, even on a slow device where ticks come far apart.
        recorder.set({ elapsed: t });
      }
    }
  });
  for (let c = 3; c > 0; c--) {
    recorder.set({ count: c });
    await new Promise((r) => setTimeout(r, 1000));
    if (session !== my) return;
  }
  t0 = performance.now();
  recorder.set({ phase: 'recording', elapsed: 0 });
}

/** Stops, writes the file and puts it on the timeline where the playhead was. During the countdown it cancels. */
export async function stopRecording(): Promise<void> {
  const s = recorder.get();
  if (s.phase === 'countdown' || s.phase === 'starting') return cancelRecording();
  if (s.phase !== 'recording' || !enc) return;
  const my = session;
  recorder.set({ phase: 'saving' });
  const e = enc;
  enc = null;
  ticker?.terminate();
  ticker = null;
  let blob: Blob;
  try {
    blob = await e.finish();
  } catch (err) {
    cleanup();
    recorder.set({ phase: 'idle' });
    toast(`The recording couldn't be saved: ${(err as Error).message}`, 6000);
    return;
  }
  cleanup();
  if (session !== my) return;
  const name = recordingName(s.source, ++takes);
  const file = new File([blob], `${name}.mp4`, { type: 'video/mp4' });
  try {
    const [asset] = await importFiles([file]);
    if (asset) {
      addMediaToTimeline(asset.id, at);
      player.seek(at);
    }
  } finally {
    liveCanvas = null;
    recorder.set({ phase: 'idle', elapsed: 0, level: 0 });
  }
}

export function cancelRecording(): void {
  session++;
  cleanup();
  liveCanvas = null;
  recorder.set({ phase: 'idle', elapsed: 0, level: 0, count: 0 });
}
