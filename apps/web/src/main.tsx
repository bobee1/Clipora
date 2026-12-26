import './platform/storageGuard';
import { startUpdates } from './state/updates';
import { meterReading } from './ui/SoundMeters';
import { brandState, loadBrand } from './state/brandActions';
import { StrictMode } from 'react';
import { blendPixel, sourceTime, type BlendMode } from '@clipora/core';
import { drawTemplate, TEMPLATES } from './texttemplates/library';
import { renderSfx, SFX } from './media/sfx';
import { sfxState } from './state/sfxActions';
import { musicState } from './state/musicActions';
import { stockState } from './state/stockActions';
import { shortsJob } from './state/shortsActions';
import { drawStock, makeStockFile } from './media/stock';
import { renderTrack } from './media/music';
import { musicById, STOCK } from '@clipora/core';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './ui/App';
import { BUILD, browserGaps, crashTest } from './ui/Safety';
import { loadFonts } from './fonts';
import { requestPersistence } from './storage/db';
import { warmDownloads } from './platform/downloads';
import { nativeInfo } from './platform/nativeApp';
import { offline, refreshOffline, startOffline } from './platform/offline';
import { installStore, startFileLaunch, startInstall } from './platform/install';
import { bumpMedia, editor, getPlayhead, rootProject, toast } from './state/editor';
import { dubber, dubJob } from './state/dubActions';
import { app, importFiles } from './state/actions';
import { captionJob, captionsFromWords, speechProbe } from './state/speechActions';
import { ttsJob, ttsPrefs } from './state/ttsActions';
import { allMedia, getMedia } from './media/library';
import { extractFromMedia } from './state/extractActions';
import { player } from './engine/player';
import { encodeMp4, encoderMatrix, matrixProbe, exportProject, exportSize, lastExportReading, mixProjectAudio, renderStill } from './export/encode';
import { coverBitmap, renderCover } from './export/cover';
import { seekExact } from './export/encode';
import { STICKERS } from './stickers/library';
import { drawSticker } from './stickers/render';
import { cutoutJob } from './state/cutoutActions';
import { reframeJob } from './state/reframeActions';
import { faceJob } from './state/retouchActions';
import { faceStats, facesAt, peopleAt, putFaceFrame } from './engine/faces';
import { BODY_POINT_NAMES, BODY_SIZE, FACE_POINT_NAMES, FACE_SIZE } from '@clipora/core';
import { bodyAt, bodyStats, putBodyFrame } from './engine/poses';
import { processJob, stabilizeJob } from './state/motionActions';
import { trackJob, trackUi } from './state/trackActions';
import { sceneJob } from './state/sceneActions';
import { recorder } from './state/recordActions';
import { autoColor } from './state/autoColorActions';
import { loadMyFonts, myFonts } from './state/fontActions';
import { translateCaptions, translator } from './state/translateActions';
import { clickCutout, cutoutUi, objectModel } from './state/cutoutActions';
import { forgetVocalParts, isolate, separator, splitVoice, stopVocals, vocalsJob } from './state/vocalsActions';
import { stabilizeAt, stepCount } from './engine/stabilize';
import * as zoom3d from './engine/zoom3d';
import { eraseJob, eraseModel } from './engine/erase';
import { eraseUi } from './state/eraseActions';
import { deleteProxies, proxies, proxyReport, setProxies, startProxies } from './media/proxy';

void loadFonts();
void requestPersistence();
void nativeInfo(); // the phone apps' version and device, for Settings and the save notes
warmDownloads();
startOffline();
startInstall(() => toast('Clipora is installed. Open it from your home screen, Dock or Start menu.', 6000));
startFileLaunch((f) => import('./state/projectFile').then((m) => m.openProjectFile(f)));
startUpdates();

// A small handle for debugging in the browser console and for automated tests.
(window as unknown as { __clipora: unknown }).__clipora = {
  /** Working offline (step 122): the state, and asking the service worker again. */
  offline: () => offline.get(),
  /** Installing as an app (step 130): the state, for checks. */
  install: installStore,
  offlineRefresh: refreshOffline,
  crash: () => crashTest.set({ armed: true }),
  build: BUILD,
  browserGaps,
  tts: ttsJob,
  ttsPrefs,
  editor,
  app,
  getPlayhead,
  meters: () => meterReading.channels,
  seek: (t: number) => player.seek(t),
  player,
  /** The remove-background job: phase, progress and clip. */
  cutout: cutoutJob,
  /** AI remove: the job, the brush settings, and the filler (the model, or a stand-in for quick checks). */
  erase: { job: eraseJob, ui: eraseUi, model: eraseModel },
  /** 3D zoom: the depth job, and a way to put a known depth map in place (tests). */
  zoom3d: {
    job: zoom3d.depthJob,
    put: (mediaId: string, w: number, h: number, data: number[] | Uint8Array, save = true) => zoom3d.putDepth(mediaId, w, h, Uint8Array.from(data), save),
    get: (mediaId: string) => zoom3d.depthFor(mediaId),
    ensure: (mediaId: string, retry = false) => zoom3d.ensureDepth(mediaId, retry).then((m) => (m ? { w: m.w, h: m.h } : null)),
    error: (mediaId: string) => zoom3d.depthError(mediaId),
    forget: (mediaId: string) => zoom3d.forgetDepth(mediaId),
    gpu: () => zoom3d.zoom3dOnGpu(),
  },
  /** The auto reframe job. */
  reframe: reframeJob,
  /** The face-finding job for retouch, and how many frames of a media file have faces. */
  faces: faceJob,
  /** Stabilize's motion measuring, and the processing job for smooth slow motion and motion blur. */
  stabilize: stabilizeJob,
  processing: processJob,
  /** Motion tracking: the job, and the drawn box and choices. */
  tracking: trackJob,
  trackUi,
  /** Split scenes. */
  scenes: sceneJob,
  /** Recording the screen or camera. */
  recorder,
  /** Auto adjust and colour match. */
  autoColor,
  /** Fonts added from the person's own files. */
  fonts: myFonts,
  /** Proxy media: the switch, the job, and what's ready. */
  proxies,
  setProxies,
  deleteProxies,
  proxyReport,
  mediaProxy: (id: string) => getMedia(id)?.proxy,
  exportReading: () => ({ ...lastExportReading }),
  /** Reads a finished file back (size, frames, picture, sound) with the app's own file reader. */
  debug: {
    /** A text clip's box as drawn (step 131): its size after scale and its centre, in project pixels. */
    textBox: (id: string) =>
      import('./engine/compositor').then(({ baseSize }) => {
        const p = editor.get().project;
        const c = p.clips.find((x) => x.id === id)!;
        const b = baseSize(p, c, null);
        const s = c.transform.scale.value;
        return { w: b.w * s, h: b.h * s, cx: c.transform.x.value * p.width, cy: c.transform.y.value * p.height, W: p.width, H: p.height };
      }),
    fitText: () => import('./state/fitActions').then((m) => m.fitTextNow()),
    readMedia: (blob: Blob, t: number) => import('./media/readBack').then((m) => m.readMedia(blob, t)),
    /** Where a clip's source is at timeline time t, as the app computes it. */
    sourceTime: (id: string, t: number) => {
      const c = editor.get().project.clips.find((x) => x.id === id);
      return c ? sourceTime(c, t) : null;
    },
  },
  /** Translate captions; `translator.run` can be swapped for a stand-in. */
  translator,
  translateCaptions,
  /** Vocal isolation; `separator.run` can be swapped for a stand-in. */
  separator,
  isolate,
  splitVoice,
  stopVocals,
  vocalsJob,
  forgetVocalParts,
  /** Smart cutout; `objectModel.run` can be swapped for a stand-in. */
  objectModel,
  clickCutout,
  cutoutUi,
  stabilizeAt,
  stepCount,
  /** A media file's playable address, for tests that read a file's own frames. */
  mediaUrl: (id: string) => getMedia(id)?.url,
  /** Every imported file, for tests. */
  media: () => allMedia().map((m) => ({ asset: m.asset })),
  /** Extract audio from a project video. */
  extractFromMedia,
  faceStats,
  bodyStats,
  /** The body found in a photo, as named points [x, y, how surely seen], or null. */
  bodyPoints: (mediaId: string) => {
    const b = bodyAt(mediaId, 0, false);
    return b ? Object.fromEntries(BODY_POINT_NAMES.map((n, i) => [n, [b[i * 3], b[i * 3 + 1], b[i * 3 + 2]]])) : null;
  },
  /** Puts a body on a photo by hand (named points [x, y, seen]), for checks that bring their own. */
  putBody: (mediaId: string, pts: Record<string, [number, number, number]>) => {
    const b = new Float32Array(BODY_SIZE);
    BODY_POINT_NAMES.forEach((n, i) => b.set(pts[n] ?? [0, 0, 0], i * 3));
    putBodyFrame(mediaId, 0, [b], false);
    bumpMedia();
  },
  /** Puts several bodies on a photo by hand, each as named points [x, y, seen]. */
  putBodies: (mediaId: string, list: Record<string, [number, number, number]>[]) => {
    putBodyFrame(
      mediaId,
      0,
      list.map((pts) => {
        const b = new Float32Array(BODY_SIZE);
        BODY_POINT_NAMES.forEach((n, i) => b.set(pts[n] ?? [0, 0, 0], i * 3));
        return b;
      }),
      false,
    );
    bumpMedia();
  },
  /** Puts faces on a photo by hand, each as named points [x, y] (shares of the picture). */
  putFaces: (mediaId: string, list: Record<string, [number, number]>[]) => {
    putFaceFrame(
      mediaId,
      0,
      list.map((pts) => {
        const f = new Float32Array(FACE_SIZE);
        FACE_POINT_NAMES.forEach((n, i) => f.set(pts[n] ?? [0, 0], i * 2));
        return f;
      }),
      false,
    );
    bumpMedia();
  },
  /** The people found in a clip's media and the person numbers at a source time. */
  peopleAt: (mediaId: string, t: number, video: boolean) => peopleAt(mediaId, t, video).ids,
  /** The faces found in a photo, each as named points (shares of the picture), for the makeup checks. */
  facePoints: (mediaId: string) => facesAt(mediaId, 0, false).map((f) => Object.fromEntries(FACE_POINT_NAMES.map((n, i) => [n, [f[i * 2], f[i * 2 + 1]]]))),
  /** Captions: the auto-caption job, and the step after the speech model, for tests that bring their own words. */
  captions: captionJob,
  captionsFromWords,
  speechProbe: (bytes: number[]) => speechProbe(Uint8Array.from(bytes)),
  /** Every sticker drawn in a grid at time t, as a PNG data URL: for checking the library by eye. */
  stickerSheet: (t: number, moving = true) => {
    const cols = 10, cell = 120;
    const cv = document.createElement('canvas');
    cv.width = cols * cell;
    cv.height = Math.ceil(STICKERS.length / cols) * cell;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#3a3d4a';
    g.fillRect(0, 0, cv.width, cv.height);
    STICKERS.forEach((s, i) => {
      g.save();
      g.translate((i % cols) * cell + cell / 2, Math.floor(i / cols) * cell + cell / 2);
      const a = s.aspect ?? 1;
      const k = cell * 0.7;
      drawSticker(g, s, t, a >= 1 ? k : k * a, a >= 1 ? k / a : k, moving, s.tint ?? '#fff');
      g.restore();
    });
    return cv.toDataURL('image/png');
  },
  /** Loudness, brightness and stereo spread of a sound effect, in tenths of its length, for checks. */
  sfxStats: async (id: string, fresh = false) => {
    const b = await renderSfx(id, fresh);
    const L = b.getChannelData(0), R = b.getChannelData(1);
    const parts = 10, n = Math.floor(b.length / parts);
    let peak = 0, side = 0, mid = 0;
    const rms: number[] = [], zcr: number[] = [];
    for (let k = 0; k < parts; k++) {
      let e = 0, z = 0;
      for (let i = k * n; i < (k + 1) * n; i++) {
        const v = (L[i]! + R[i]!) / 2;
        e += v * v;
        if (i > k * n && Math.sign(L[i]!) !== Math.sign(L[i - 1]!)) z++;
        peak = Math.max(peak, Math.abs(L[i]!), Math.abs(R[i]!));
        side += (L[i]! - R[i]!) ** 2;
        mid += (L[i]! + R[i]!) ** 2;
      }
      rms.push(Math.sqrt(e / n));
      zcr.push((z / n) * b.sampleRate / 2);
    }
    let bad = 0;
    for (let i = 0; i < b.length; i++) if (!Number.isFinite(L[i]!) || !Number.isFinite(R[i]!)) bad++;
    let tail = 0;
    for (let i = b.length - 24; i < b.length; i++) tail = Math.max(tail, Math.abs(L[i]!), Math.abs(R[i]!));
    return { duration: b.duration, rate: b.sampleRate, peak, rms, zcr, stereo: Math.sqrt(side / Math.max(1e-9, mid)), bad, tail };
  },
  sfxIds: () => SFX.map((d) => d.id),
  sfxBuffer: (id: string) => renderSfx(id),
  sfxFresh: (id: string) => (window as unknown as { __clipora: { sfxStats: (id: string, f: boolean) => unknown } }).__clipora.sfxStats(id, true),
  sfxDefs: () => SFX.map((d) => ({ id: d.id, duration: d.duration })),
  sfxPlaying: () => sfxState.get().playing,
  /** The music library: a fresh render of a track (timed), with its loudness. */
  musicStats: async (id: string) => {
    const t0 = performance.now();
    const def = musicById(id)!;
    const b = await renderTrack(def);
    const ms = performance.now() - t0;
    let peak = 0, sum = 0, diff = 0, nan = 0;
    const L = b.getChannelData(0), R = b.getChannelData(1);
    for (let i = 0; i < L.length; i++) {
      const l = L[i]!, r = R[i]!;
      if (!Number.isFinite(l) || !Number.isFinite(r)) nan++;
      peak = Math.max(peak, Math.abs(l), Math.abs(r));
      sum += l * l + r * r;
      diff += (l - r) * (l - r);
    }
    return { ms, duration: b.duration, peak, rms: Math.sqrt(sum / (2 * L.length)), side: Math.sqrt(diff / L.length), nan };
  },
  musicState: () => musicState.get(),
  /** The library: a frame of a clip drawn at 320x180 (average and spread of its brightness, colour count). */
  stockFrame: (id: string, t: number) => {
    const c = new OffscreenCanvas(320, 180);
    const x = c.getContext('2d')!;
    drawStock(id, x, 320, 180, t);
    const d = x.getImageData(0, 0, 320, 180).data;
    let sum = 0, sq = 0, sat = 0;
    const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) {
      const v = (d[i]! + d[i + 1]! + d[i + 2]!) / 3;
      sum += v;
      sq += v * v;
      sat += Math.max(d[i]!, d[i + 1]!, d[i + 2]!) - Math.min(d[i]!, d[i + 1]!, d[i + 2]!);
    }
    const mean = sum / n;
    return { mean, spread: Math.sqrt(Math.max(0, sq / n - mean * mean)), colour: sat / n };
  },
  /** How much two frames of a library clip differ (0 to 255 on average). */
  stockDiff: (id: string, a: number, b: number) => {
    const grab = (t: number) => {
      const c = new OffscreenCanvas(320, 180);
      const x = c.getContext('2d')!;
      drawStock(id, x, 320, 180, t);
      return x.getImageData(0, 0, 320, 180).data;
    };
    const A = grab(a), B = grab(b);
    let s = 0;
    for (let i = 0; i < A.length; i += 4) s += (Math.abs(A[i]! - B[i]!) + Math.abs(A[i + 1]! - B[i + 1]!) + Math.abs(A[i + 2]! - B[i + 2]!)) / 3;
    return s / (A.length / 4);
  },
  stockState: () => stockState.get(),
  stockDefs: () => STOCK.map((d) => ({ id: d.id, duration: d.duration, seamless: d.seamless, kind: d.kind })),
  stockFile: async (id: string) => (await makeStockFile(id)).size,
  shortsState: () => shortsJob.get(),
  brandState: () => brandState(),
  /** Average colour of the cover picture, [r, g, b]. */
  coverMean: async () => {
    const p = editor.get().project;
    const [w, h] = exportSize(p, 180);
    return meanRgb(await createImageBitmap(await renderCover(p, w, h, 'image/png')), w, h);
  },
  /** Exports a small video as Export does, and returns the average colour of its first and second frames and of frame 0 of the timeline. */
  /** Which YUV sums this browser's encoder uses for a codec string, and what the test saw (step 143). */
  encoderMatrix: async (codec: string) => ({ matrix: await encoderMatrix(codec), probe: { ...matrixProbe } }),
  exportFirstFrames: async () => {
    const p = editor.get().project;
    const [w, h] = exportSize(p, 180);
    const r = await exportProject(p, { width: w, height: h, fps: 30, audio: null, firstFrame: p.cover?.first ? await coverBitmap(p, w, h) : null });
    const v = document.createElement('video');
    v.muted = true;
    v.src = URL.createObjectURL(r.blob);
    await new Promise((ok, bad) => ((v.onloadeddata = ok), (v.onerror = bad)));
    await seekExact(v, 0.5 / 30);
    const first = meanRgb(v, w, h);
    await seekExact(v, 1.5 / 30);
    const second = meanRgb(v, w, h);
    URL.revokeObjectURL(v.src);
    const timeline = meanRgb(await createImageBitmap(await renderStill(p, 0, w, h, 'image/png')), w, h);
    return { first, second, timeline };
  },
  /**
   * Makes and imports a long test video: a still, quiet scene, with loud moving parts in `hot` ([from, to] seconds)
   * and a change of scene at each of `cuts`. Returns the new media id.
   */
  makeLongVideo: async (seconds: number, hot: [number, number][], cuts: number[] = []) => {
    const W = 320, H = 180, FPS = 10, SR = 48000;
    const isHot = (t: number) => hot.some(([a, b]) => t >= a && t < b);
    const sceneOf = (t: number) => cuts.filter((c) => t >= c).length;
    const audio = new AudioBuffer({ length: Math.round(seconds * SR), numberOfChannels: 2, sampleRate: SR });
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let c = 0; c < 2; c++) {
      const d = audio.getChannelData(c);
      for (let i = 0; i < d.length; i++) {
        const t = i / SR;
        d[i] = isHot(t) ? 0.35 * Math.sin(2 * Math.PI * 220 * t) + 0.2 * rnd() : 0.004 * rnd();
      }
    }
    const r = await encodeMp4({
      width: W,
      height: H,
      fps: FPS,
      frameCount: Math.round(seconds * FPS),
      audio,
      draw: (ctx, i) => {
        const t = i / FPS;
        const hue = (sceneOf(t) * 67) % 360;
        ctx.fillStyle = `hsl(${hue} 35% 22%)`;
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = `hsl(${(hue + 180) % 360} 40% 45%)`;
        ctx.fillRect(W * 0.1, H * 0.6, W * 0.3, H * 0.3);
        if (isHot(t)) {
          for (let k = 0; k < 4; k++) {
            const x = W * (0.5 + 0.4 * Math.sin(t * (3 + k) + k));
            const y = H * (0.5 + 0.35 * Math.cos(t * (4 + k) + k * 2));
            ctx.fillStyle = `hsl(${(k * 90 + t * 120) % 360} 90% 60%)`;
            ctx.beginPath();
            ctx.arc(x, y, 22, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      },
    });
    const [a] = await importFiles([new File([r.blob], 'Long talk.mp4', { type: 'video/mp4' })], { quiet: true });
    return a?.id ?? null;
  },
  mediaCount: () => allMedia().length,
  mediaAsset: (id: string) => getMedia(id)?.asset,
  /** Every text template drawn at time `t`, as a contact sheet, for checking by eye. */
  templateSheet: (t: number) => {
    const cols = 4, cw = 400, ch = 225;
    const cv = document.createElement('canvas');
    cv.width = cols * cw;
    cv.height = Math.ceil(TEMPLATES.length / cols) * ch;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#2b2e38';
    g.fillRect(0, 0, cv.width, cv.height);
    TEMPLATES.forEach((d, i) => {
      g.save();
      g.translate((i % cols) * cw + cw / 2, Math.floor(i / cols) * ch + ch / 2);
      const k = Math.min((cw * 0.92) / d.w, (ch * 0.86) / d.h);
      drawTemplate(g, d, { t, dur: d.duration, texts: d.fields.map((f) => f.text), font: d.font, color: d.color, accent: d.accent }, d.w * k, d.h * k);
      g.restore();
    });
    return cv.toDataURL('image/png');
  },
  /** The reference maths for a blend mode, colours 0 to 1, for checking what the frame shows. */
  blendPixel: (mode: BlendMode, b: [number, number, number], s: [number, number, number]) => blendPixel(mode, b, s),
  /** The whole project, with any open compound clip's edits written back: what saving and export use. */
  rootProject: () => rootProject(),
  /** Dub into English; its listen, translate and speak stages can be swapped for stand-ins. */
  dubber,
  dubJob,
  /** Colours at points (shares of the frame) of a still made the way export makes frames, from the whole project. */
  stillPixels: async (t: number, points: [number, number][], w = 320, h = 180) => {
    const blob = await renderStill(rootProject(), t, w, h, 'image/png');
    const bmp = await createImageBitmap(blob);
    const cv = new OffscreenCanvas(w, h);
    const g = cv.getContext('2d')!;
    g.drawImage(bmp, 0, 0);
    return points.map(([x, y]) => Array.from(g.getImageData(Math.round(x * (w - 1)), Math.round(y * (h - 1)), 1, 1).data.slice(0, 3)));
  },
  /** The mixed sound of the project, or of the listed clips only, from `from` to `to` seconds. */
  mix: (from: number, to: number, only?: string[]) => {
    const p = editor.get().project;
    return mixProjectAudio(only ? { ...p, clips: p.clips.filter((c) => only.includes(c.id)) } : p, from, to);
  },
};

void loadMyFonts();
void loadBrand();
startProxies();

function meanRgb(src: CanvasImageSource, w: number, h: number): number[] {
  const c = new OffscreenCanvas(w, h);
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(src, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data;
  const m = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) m[k]! += d[i + k]!;
  return m.map((v) => v / (d.length / 4));
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
