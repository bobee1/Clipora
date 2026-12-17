/**
 * Auto adjust and colour match: look at a few frames of a clip as it is graded now (before its colour curves),
 * build histograms, and set the clip's red, green and blue curves, as one undo step.
 */
import { addToHists, autoAdjustCurves, canGrade, clipById, emptyHists, gradeAt, matchCurves, sourceTime, type Clip, type Project } from '@clipora/core';
import { createStore, useStore } from './createStore';
import { edit, editor, toast } from './editor';
import { getMedia } from '../media/library';
import { closeVideo, openVideo } from '../media/derive';
import { seekExact } from '../export/encode';
import { gradePicture } from '../engine/grade';

interface AutoColorState {
  phase: 'idle' | 'working';
  clipId: string | null;
  /** How strongly the result shows, 0 to 1. */
  strength: number;
}
const KEY = 'clipora.autocolor';
const saved = Number(localStorage.getItem(KEY));
export const autoColor = createStore<AutoColorState>({ phase: 'idle', clipId: null, strength: saved >= 0 && saved <= 1 && localStorage.getItem(KEY) !== null ? saved : 0.8 });
export const useAutoColor = <T,>(sel: (s: AutoColorState) => T) => useStore(autoColor, sel);
export function setAutoStrength(v: number): void {
  autoColor.set({ strength: v });
  try {
    localStorage.setItem(KEY, String(v));
  } catch {
    /* private mode */
  }
}

/** Visual clips that can be graded and so measured or matched: video and pictures. */
export const matchable = (p: Project, except: string): Clip[] => p.clips.filter((c) => c.id !== except && canGrade(c) && !!c.mediaId);

const SAMPLES = 6;
const W = 160;

/** Histograms of a clip's picture as it is graded, without its colour curves unless `withCurves`. */
async function measure(c: Clip, p: Project, withCurves: boolean) {
  const m = c.mediaId ? getMedia(c.mediaId) : undefined;
  if (!m) throw new Error('The clip’s media is missing');
  const h = emptyHists();
  const draw = (src: CanvasImageSource, sw: number, sh: number, lt: number) => {
    const H = Math.max(2, Math.round((W * sh) / sw));
    const cv = new OffscreenCanvas(W, H);
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    let g = gradeAt(c, lt, p);
    if (g && !withCurves) g = { ...g, curves: null };
    const out = g ? gradePicture(src, sw, sh, W, H, g, 0) : null;
    ctx.drawImage(out ?? src, 0, 0, W, H);
    addToHists(h, ctx.getImageData(0, 0, W, H).data);
  };
  if (m.asset.kind === 'image') {
    const img = new Image();
    img.src = m.url;
    await img.decode();
    draw(img, img.naturalWidth, img.naturalHeight, 0);
    return h;
  }
  const v = await openVideo(m.url);
  try {
    for (let i = 0; i < SAMPLES; i++) {
      const lt = (c.duration * (i + 0.5)) / SAMPLES;
      await seekExact(v, Math.max(0, Math.min(sourceTime(c, c.start + lt), v.duration - 0.001)));
      draw(v, v.videoWidth, v.videoHeight, lt);
    }
  } finally {
    closeVideo(v);
  }
  return h;
}

async function run(clipId: string, make: (p: Project, c: Clip) => Promise<ReturnType<typeof autoAdjustCurves>>, done: string): Promise<boolean> {
  const p = editor.get().project;
  const c = clipById(p, clipId);
  if (!c || !canGrade(c) || autoColor.get().phase === 'working') return false;
  autoColor.set({ phase: 'working', clipId });
  try {
    const curves = await make(p, c);
    edit((d) => {
      const cc = clipById(d, clipId);
      if (!cc) return;
      cc.curves = { red: curves.red!, green: curves.green!, blue: curves.blue! };
    }, [clipId]);
    toast(done);
    return true;
  } catch (e) {
    toast('Couldn’t read the clip’s picture: ' + (e as Error).message, 5000);
    return false;
  } finally {
    autoColor.set({ phase: 'idle', clipId: null });
  }
}

/** Sets the clip's colour curves to even out its brightness, contrast and colour cast. */
export function autoAdjust(clipId: string): Promise<boolean> {
  return run(clipId, async (p, c) => autoAdjustCurves(await measure(c, p, false), autoColor.get().strength), 'Auto adjust set the colour curves');
}

/** Sets the clip's colour curves so its colour, brightness and contrast match another clip's. */
export function matchColour(clipId: string, refId: string): Promise<boolean> {
  return run(
    clipId,
    async (p, c) => {
      const ref = clipById(p, refId);
      if (!ref) throw new Error('the clip to match is gone');
      const [src, target] = [await measure(c, p, false), await measure(ref, p, true)];
      return matchCurves(src, target, autoColor.get().strength);
    },
    'Colours matched',
  );
}
