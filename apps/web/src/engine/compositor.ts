import { glitchedPicture } from './glitch';
import { zoom3dPicture } from './zoom3d';
import { upscalePicture } from './upscale';
import {
  beatFlashAt,
  mainTrack,
  blendOf,
  animAt,
  spokenRange,
  karaokeAt,
  effectAt,
  featherPixels,
  gradeAt,
  isLayerKind,
  maskAt,
  chromaAt,
  type MaskState,
  NEUTRAL,
  transitionAt,
  valueAt,
  visualStackAt,
  backgroundFor,
  matteIndex,
  matteKey,
  sourceTime,
  clipRetouchActive,
  clipNeedsBody,
  bodyForFace,
  MAX_FACES,
  retouchFor,
  makeupActive,
  keywordRanges,
  wordSpans,
  FACE_POINT_NAMES,
  COMPOUND_DEPTH,
  innerScene,
  type Correction,
  type Clip,
  type Project,
  stylizeOf,
  upscaleOf,
  panZoomRect,
  scrollCentre,
  isVertical,
  bodyGuideOf,
  backgroundBlurRadius,
  beatColorAt,
} from '@clipora/core';
import { patternById } from './backgrounds';
import { getMedia } from '../media/library';
import { layoutText, drawText, drawWordByWord } from './text';
import { drawTransition } from './transitions';
import { stylizePicture } from './stylize';
import { cssGrade, gradePicture, type Grade, type GradeLightIn } from './grade';
import { keyOnCpu } from './chroma';
import { effectPass } from './effects';
import { featherPx, maskPath, paintMask } from './mask';
import { drawStickerClip, stickerAspect } from '../stickers/render';
import { drawVisualizer, visualizerSize } from './visualizer';
import { drawTemplate, templateById } from '../texttemplates/library';
import { matteAt, mattePicture } from './mattes';
import { peopleAt } from './faces';
import { bodiesAt } from './poses';
import { retouchPicture, type BodyGuide, type RetouchPerson } from './retouch';
import { stabilizeAt } from './stabilize';
import type { MatteFrame } from './segment';

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface Picture {
  el: CanvasImageSource;
  w: number;
  h: number;
}

/** Where the compositor gets pictures from. Preview and export each supply their own. */
export interface FrameSource {
  picture(clip: Clip, t: number): Picture | null;
}

/** A clip's box in project pixels: centre, size and rotation, at timeline time t. */
export interface ClipBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
  /** From the clip's animation: blur in project pixels, share shown from the left, share of letters shown. */
  blur: number;
  wipe: number;
  reveal: number;
}

let measureCtx: CanvasRenderingContext2D | null = null;
function measurer(): CanvasRenderingContext2D {
  measureCtx ??= document.createElement('canvas').getContext('2d')!;
  return measureCtx;
}

/** Natural size of a clip before its scale is applied, in project pixels. */
export function baseSize(p: Project, clip: Clip, pic: { w: number; h: number } | null): { w: number; h: number } {
  const tpl = clip.textTemplate ? templateById(clip.textTemplate.id) : undefined;
  if (tpl) {
    // A template keeps its own shape, sized for the frame's short side and kept inside a narrow frame.
    const k = Math.min(Math.min(p.width, p.height) / 1080, (p.width * 0.94) / tpl.w);
    return { w: tpl.w * k, h: tpl.h * k };
  }
  if (clip.kind === 'text' && clip.text) {
    const L = layoutText(measurer(), clip.text, 1);
    return { w: L.width, h: L.height };
  }
  if (clip.kind === 'visualizer') return visualizerSize(p, clip);
  if (clip.kind === 'sticker') {
    // A sticker starts at about four tenths of the frame's short side.
    // Wide ones (labels, banners) keep about the same area as a square one.
    const side = Math.min(p.width, p.height) * 0.42;
    const a = stickerAspect(clip.sticker?.id);
    const h = side / Math.sqrt(a);
    return { w: h * a, h };
  }
  if (clip.kind === 'effect' && clip.effect?.area) return { w: clip.effect.area.w * p.width, h: clip.effect.area.h * p.height };
  if (clip.kind === 'color' || !pic || !pic.w || !pic.h) return { w: p.width, h: p.height };
  // A cropped clip fits the canvas by the shape of the part it keeps.
  const pw = pic.w * (clip.crop?.w ?? 1);
  const ph = pic.h * (clip.crop?.h ?? 1);
  const s = Math.min(p.width / pw, p.height / ph);
  return { w: pw * s, h: ph * s };
}

/** `animated: false` gives the clip's own box, before its animation: what editing handles change. */
export function clipBox(p: Project, clip: Clip, t: number, pic: { w: number; h: number } | null, animated = true): ClipBox {
  const lt = t - clip.start;
  const tr = clip.transform;
  const a = animated ? animAt(clip, lt) : NEUTRAL;
  const scale = valueAt(tr.scale, lt) * a.scale;
  const b = baseSize(p, clip, pic);
  const w = b.w * Math.max(0, scale);
  const h = b.h * Math.max(0, scale);
  let cx = p.width / 2 + (valueAt(tr.x, lt) + a.dx) * p.width;
  let cy = p.height / 2 + (valueAt(tr.y, lt) + a.dy) * p.height;
  // Scrolling text moves across the frame along its way; the other way it keeps its place.
  const sc = animated ? clip.text?.scroll : null;
  if (sc) {
    const along = scrollCentre(sc, lt, clip.duration, p.width, p.height, w, h);
    if (isVertical(sc.dir)) cy = along;
    else cx = along;
  }
  return {
    cx,
    cy,
    w,
    h,
    rotation: valueAt(tr.rotation, lt) + a.rotation,
    opacity: Math.max(0, Math.min(1, valueAt(tr.opacity, lt) * a.opacity)),
    blur: a.blur,
    wipe: Math.max(0, Math.min(1, a.wipe)),
    reveal: Math.max(0, Math.min(1, a.reveal)),
  };
}

/** A clip's picture with its crop applied: the kept part, in source pixels. */
function cropped(clip: Clip, pic: Picture): Picture {
  const c = clip.crop;
  if (!c) return pic;
  const sx = c.x * pic.w;
  const sy = c.y * pic.h;
  const sw = Math.max(1, c.w * pic.w);
  const sh = Math.max(1, c.h * pic.h);
  const f = Math.min(1, MASK_MAX / Math.max(sw, sh));
  const out = layer(5, Math.max(1, Math.round(sw * f)), Math.max(1, Math.round(sh * f)));
  out.ctx.drawImage(pic.el, sx, sy, sw, sh, 0, 0, out.canvas.width, out.canvas.height);
  return { el: out.canvas, w: sw, h: sh };
}

/** Draws a picture to cover the whole frame. */
function cover(ctx: Ctx2D, pic: Picture, W: number, H: number, grow = 1): void {
  const s = Math.max(W / pic.w, H / pic.h) * grow;
  ctx.drawImage(pic.el, (W - pic.w * s) / 2, (H - pic.h * s) / 2, pic.w * s, pic.h * s);
}

function drawBackground(ctx: Ctx2D, p: Project, t: number, W: number, H: number, src: FrameSource, k: number, main: Clip | undefined) {
  const bg = backgroundFor(p, main);
  ctx.fillStyle = bg.kind === 'color' ? bg.color : '#000';
  ctx.fillRect(0, 0, W, H);
  if (bg.kind === 'pattern') {
    const pat = patternById(bg.pattern);
    if (!pat) return;
    ctx.save();
    pat.draw(ctx, W, H);
    ctx.restore();
    return;
  }
  if (bg.kind === 'image') {
    const img = getMedia(bg.mediaId)?.image;
    if (!img || !img.width || !img.height) return;
    ctx.save();
    if (bg.blur > 0) ctx.filter = `blur(${Math.round(bg.blur * k * 0.5)}px)`;
    cover(ctx, { el: img, w: img.width, h: img.height }, W, H, bg.blur > 0 ? 1.06 : 1);
    ctx.restore();
    return;
  }
  if (bg.kind !== 'blur' || !main || (main.kind !== 'video' && main.kind !== 'image')) return;
  const raw = src.picture(main, t);
  if (!raw || !raw.w || !raw.h) return;
  const pic = cropped(main, raw);
  ctx.save();
  ctx.filter = `blur(${Math.round(bg.blur * k)}px) brightness(0.8)`;
  cover(ctx, pic, W, H, 1.08);
  ctx.restore();
}

/** Draws one clip at timeline time t, with its transform and animation. */
/**
 * Draws one clip. A clip with a blend mode is drawn whole on its own full-frame layer first, then that layer is mixed
 * onto the frame, so its outline, shadow and border blend as one picture rather than with each other.
 */
function drawClip(ctx: Ctx2D, p: Project, clip: Clip, t: number, src: FrameSource, k: number): void {
  const mode = blendOf(clip);
  if (!mode || isLayerKind(clip.kind)) return drawClipNow(ctx, p, clip, t, src, k);
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const l = layer(11, W, H);
  l.ctx.setTransform(ctx.getTransform());
  drawClipNow(l.ctx, p, clip, t, src, k);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.filter = 'none';
  ctx.globalCompositeOperation = mode;
  ctx.drawImage(l.canvas as CanvasImageSource, 0, 0);
  ctx.restore();
}

/**
 * A clip as drawn at time t: with pan and zoom on, its crop narrowed to the part of the picture in view at that
 * moment. Everything that follows the crop (faces, the cut-out, the size of its box) then follows the view too.
 */
function inView(clip: Clip, t: number): Clip {
  const pz = clip.panZoom ? panZoomRect(clip, t - clip.start) : null;
  if (!pz) return clip;
  const c = clip.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  return { ...clip, crop: { x: c.x + pz.x * c.w, y: c.y + pz.y * c.h, w: pz.w * c.w, h: pz.h * c.h } };
}

function drawClipNow(ctx: Ctx2D, p: Project, clip0: Clip, t: number, src: FrameSource, k: number): void {
  if (isLayerKind(clip0.kind)) return;
  const clip = inView(clip0, t);
  const raw =
    clip.kind === 'video' || clip.kind === 'image' ? src.picture(clip, t) : clip.kind === 'compound' ? compoundPicture(p, clip, t, src, k) : null;
  if ((clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'compound') && !raw) return;
  const box = clipBox(p, clip, t, raw);
  if (box.opacity <= 0 || box.w <= 0 || box.h <= 0 || box.wipe <= 0) return;
  const pic0 = raw && clip.crop ? cropped(clip, raw) : raw;
  const band = clip.kind === 'text' && clip.text?.scroll && !isVertical(clip.text.scroll.dir) ? clip.text.scroll.band : null;
  if (band) {
    // A ticker's strip runs across the whole frame for as long as the clip, whatever the text is doing.
    ctx.save();
    ctx.globalAlpha = box.opacity;
    ctx.fillStyle = band;
    const bh = box.h * 1.5 * k;
    ctx.fillRect(0, box.cy * k - bh / 2, p.width * k, bh);
    ctx.restore();
  }
  const frame = ctx.getTransform();
  ctx.save();
  ctx.globalAlpha = box.opacity;
  ctx.translate(box.cx * k, box.cy * k);
  if (box.rotation) ctx.rotate((box.rotation * Math.PI) / 180);
  const w = box.w * k;
  const h = box.h * k;
  if (box.wipe < 1) {
    // Generous above and below so outlines and shadows aren't cut; only the right side is held back.
    ctx.beginPath();
    ctx.rect(-w / 2 - w, -h / 2 - h, w + w * box.wipe, h * 3);
    ctx.clip();
  }
  // Mirror and flip turn the picture over inside its box, after the wipe so a wipe still runs left to right.
  if (clip.flipH || clip.flipV) ctx.scale(clip.flipH ? -1 : 1, clip.flipV ? -1 : 1);
  if (box.blur > 0.05) ctx.filter = `blur(${(box.blur * k).toFixed(2)}px)`;
  if (clip.kind === 'color') {
    ctx.fillStyle = clip.color ?? '#000';
    ctx.fillRect(-w / 2, -h / 2, w, h);
  } else if (clip.kind === 'sticker') {
    drawStickerClip(ctx, clip.sticker, t - clip.start, w, h);
  } else if (clip.kind === 'visualizer') {
    drawVisualizer(ctx, p, clip, t, w, h);
  } else if (clip.kind === 'text' && clip.text && clip.textTemplate) {
    const def = templateById(clip.textTemplate.id);
    if (def) {
      const tt = clip.textTemplate;
      const color = (clip.beatHits && beatColorAt(clip, t - clip.start)) || clip.text.color;
      drawTemplate(ctx, def, { t: t - clip.start, dur: clip.duration, texts: tt.texts, font: clip.text.font, color, accent: tt.accent }, w, h);
    }
  } else if (clip.kind === 'text' && clip.text) {
    const scale = box.w / Math.max(1, baseSize(p, clip, null).w);
    ctx.scale(scale, scale);
    const mark = !clip.text.highlight ? null : clip.text.karaoke ? karaokeAt(clip, t - clip.start) : spokenRange(clip, t - clip.start);
    const keys = clip.text.keyColor && clip.caption?.keywords ? keywordRanges(clip.text.content, clip.caption.keywords) : null;
    // Text on the beat: the next colour of its set on each beat.
    const beatColor = clip.beatHits ? beatColorAt(clip, t - clip.start) : null;
    const tx = beatColor ? { ...clip.text, color: beatColor } : clip.text;
    if (clip.caption && tx.wordAnim) drawWordByWord(ctx, tx, k, wordSpans(clip), t - clip.start, tx.wordAnim, mark, keys);
    else drawText(ctx, tx, k, undefined, box.reveal, mark, keys);
  } else if (pic0) {
    // Retouch first, on the picture itself, so grading, keys and cut-outs see the touched-up face.
    const pic1 = ((clipRetouchActive(clip) || makeupActive(clip.makeup)) && retouched(clip, t, pic0, w, h)) || pic0;
    // Then the style, so grading and keys work on the drawn picture, as a colour grade on a painting would.
    // A picture drawn bigger than it is gets the sharp upscale next, so the style and the grade work on the larger one.
    const up = upscaleOf(clip);
    const big = up ? upscalePicture(pic1.el, pic1.w, pic1.h, w, h, up) : null;
    const pic2 = big ? { el: big, w: big.width, h: big.height } : pic1;
    const st = stylizeOf(clip);
    const styled = st ? stylizePicture(pic2.el, pic2.w, pic2.h, w, h, st) : null;
    const pic = styled ? { el: styled, w: styled.width, h: styled.height } : pic2;
    const g: Grade | null = gradeAt(clip, t - clip.start, p);
    if (g?.light?.person) g.light = { ...g.light, mask: lightMask(clip, t) };
    const key = chromaAt(clip);
    const graded = g || key ? gradePicture(pic.el, pic.w, pic.h, w, h, g, t, key) : null;
    // Without WebGL2: the key on the CPU, and the grade as a CSS filter.
    const img = graded ?? (key ? keyOnCpu(pic.el, w, h, key) : null) ?? pic.el;
    const css0 = !graded && g ? cssGrade(g) : null;
    // Remove background: the graded picture through its person matte, with the outline behind it.
    const cut = clip.cutout ? cutOut(p, clip, t, img, css0, w, h, k) : null;
    // Blur the background: the picture blurred, with the sharp people over it. Nothing to do once it's removed.
    const blurred = !cut && clip.backgroundBlur ? blurBehind(clip, t, img, css0, w, h) : null;
    const made = cut ?? blurred;
    // Stabilize last, on the finished picture, so faces, mattes and keys still line up with the source.
    const fix = clip.stabilize && clip.kind === 'video' ? stabilizeAt(clip.mediaId, clip.stabilize, sourceTime(clip, t)) : null;
    const still = fix ? steadied(made ?? img, fix, clip, w, h) : (made ?? img);
    // 3D zoom moves the finished photo as a camera would, near parts more than far ones, inside the clip's box.
    const moved = (clip.zoom3d && zoom3dPicture(clip, t, still, w, h)) || still;
    // A beat glitch, last, on the picture as it will be shown.
    const shown = (clip.beatHits?.glitch && glitchedPicture(clip, t, moved, w, h)) || moved;
    const css = made ? null : css0;
    const m = maskAt(clip, t - clip.start);
    drawBorder(ctx, clip, m, w, h, k);
    if (m) drawMasked(ctx, shown, css, m, w, h);
    else {
      if (css) ctx.filter = (ctx.filter && ctx.filter !== 'none' ? ctx.filter + ' ' : '') + css;
      ctx.drawImage(shown, -w / 2, -h / 2, w, h);
    }
  }
  // Beat flash: the picture washes white on the beat and clears within a fifth of a second. On the main track it
  // fills the whole frame, bars included; on an overlay, the clip's own box.
  const flash = clip.beatHits ? beatFlashAt(clip, t - clip.start) : 0;
  if (flash > 0.002) {
    ctx.filter = 'none';
    ctx.globalAlpha = box.opacity * Math.min(1, flash);
    ctx.fillStyle = '#fff';
    if (clip.trackId === mainTrack(p).id) {
      ctx.setTransform(frame);
      ctx.fillRect(0, 0, p.width * k, p.height * k);
    } else ctx.fillRect(-w / 2, -h / 2, w, h);
  }
  ctx.restore();
}

/** Compound clips being drawn inside each other right now; each level gets its own scratch canvases. */
let depth = 0;
/** Scratch canvases per level of compound clip. */
const PER_DEPTH = 16;

/**
 * A compound clip's contents at time t, drawn as one full-frame picture at the frame's resolution. Where nothing
 * inside covers the frame it stays clear, so a compound on an overlay track shows what is below it.
 */
function compoundPicture(p: Project, clip: Clip, t: number, src: FrameSource, k: number): Picture | null {
  if (depth >= COMPOUND_DEPTH) return null;
  const W = Math.max(1, Math.round(p.width * k));
  const H = Math.max(1, Math.round(p.height * k));
  const out = layer(PER_DEPTH - 1, W, H);
  depth++;
  try {
    renderFrame(out.ctx, innerScene(p, clip), t, W, H, src, true);
  } finally {
    depth--;
  }
  return { el: out.canvas, w: p.width, h: p.height };
}

const NOSE = FACE_POINT_NAMES.indexOf('noseTip') * 2;
const CHEEK_L = FACE_POINT_NAMES.indexOf('cheekLeft') * 2;
const CHEEK_R = FACE_POINT_NAMES.indexOf('cheekRight') * 2;
const CHIN = FACE_POINT_NAMES.indexOf('chin') * 2;
const TOP = FACE_POINT_NAMES.indexOf('forehead') * 2;

/** The person's middle, width and hip line from a matte, in shares of the whole picture. Kept per matte frame. */
const bodies = new WeakMap<Uint8Array, BodyGuide | null>();
function bodyFromMatte(f: MatteFrame): BodyGuide | null {
  if (bodies.has(f.data)) return bodies.get(f.data)!;
  let x0 = f.w;
  let x1 = -1;
  let y0 = f.h;
  let y1 = -1;
  let sx = 0;
  let n = 0;
  for (let y = 0; y < f.h; y++) {
    for (let x = 0; x < f.w; x++) {
      if (f.data[y * f.w + x]! < 128) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      sx += x;
      n++;
    }
  }
  const g = n < f.w * f.h * 0.01 ? null : { x: sx / n / f.w, halfW: Math.max(0.05, ((x1 - x0) / f.w) * 0.6), hipY: (y0 + (y1 - y0) * 0.52) / f.h };
  bodies.set(f.data, g);
  return g;
}

/** Where a person's body would be from their face alone. */
function guideFromFace(f: Float32Array): BodyGuide {
  const fw = Math.hypot(f[CHEEK_R]! - f[CHEEK_L]!, f[CHEEK_R + 1]! - f[CHEEK_L + 1]!);
  const fh = Math.abs(f[CHIN + 1]! - f[TOP + 1]!);
  return { x: f[NOSE]!, halfW: Math.max(0.12, fw * 1.6), hipY: Math.min(0.92, f[CHIN + 1]! + fh * 2.6) };
}

/** The clip's picture with its retouch, or null where the GPU pass isn't available. */
function retouched(clip: Clip, t: number, pic: Picture, w: number, h: number): Picture | null {
  const st = sourceTime(clip, t);
  const video = clip.kind === 'video';
  const c = clip.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  // Faces, bodies and the body guide are kept in shares of the whole source; the picture here is the cropped part.
  const found = peopleAt(clip.mediaId, st, video);
  const faces = found.faces.map((f) => {
    const out = new Float32Array(f.length);
    for (let i = 0; i < f.length; i += 2) {
      out[i] = (f[i]! - c.x) / Math.max(1e-6, c.w);
      out[i + 1] = (f[i + 1]! - c.y) / Math.max(1e-6, c.h);
    }
    return out;
  });
  const matte = matteAt(clip.mediaId, matteIndex(st, video));
  let body = matte ? bodyFromMatte(matte) : null;
  if (body) body = { x: (body.x - c.x) / c.w, halfW: body.halfW / c.w, hipY: (body.hipY - c.y) / c.h };
  const matteGuide = body;
  if (!body && faces.length) body = guideFromFace(faces[0]!);
  // The body points, when known, in shares of the cropped picture; they give the best guide of all.
  const poses = (clipNeedsBody(clip) ? bodiesAt(clip.mediaId, st, video) : []).map((found) => {
    const pose = new Float32Array(found.length);
    for (let i = 0; i < found.length; i += 3) {
      pose[i] = (found[i]! - c.x) / Math.max(1e-6, c.w);
      pose[i + 1] = (found[i + 1]! - c.y) / Math.max(1e-6, c.h);
      pose[i + 2] = found[i + 2]!;
    }
    return pose;
  });
  // Each face is a person, with the body whose head it is; a body with no face found is a person too.
  const people: RetouchPerson[] = [];
  const used = new Set<number>();
  faces.slice(0, MAX_FACES).forEach((f, i) => {
    const free = poses.map((p, k) => ({ p, k })).filter((x) => !used.has(x.k));
    const j = bodyForFace(f, free.map((x) => x.p));
    const idx = j < 0 ? -1 : free[j]!.k;
    const pose = idx >= 0 ? poses[idx]! : null;
    if (idx >= 0) used.add(idx);
    const guide = (pose && bodyGuideOf(pose)) || (faces.length === 1 && matteGuide) || guideFromFace(f);
    people.push({ face: f, pose, guide, r: retouchFor(clip, found.ids[i] || null) });
  });
  poses.forEach((pose, j) => {
    if (used.has(j)) return;
    const guide = bodyGuideOf(pose) ?? (poses.length === 1 && !faces.length ? matteGuide : null);
    if (guide) people.push({ pose, guide, r: clip.retouch ?? {} });
  });
  if (!faces.length && people.length === 1) body = people[0]!.guide;
  body ??= { x: 0.5, halfW: 0.3, hipY: 0.6 };
  const out = retouchPicture(pic.el, pic.w, pic.h, w, h, clip.retouch ?? {}, people, body, clip.makeup);
  return out ? { el: out, w: out.width, h: out.height } : null;
}

/**
 * The picture moved, turned and zoomed by a stabilize correction, w by h pixels (capped). Shifts are shares of the whole
 * source, so a crop makes them larger shares of the part shown.
 */
function steadied(src: CanvasImageSource, fix: Correction, clip: Clip, w: number, h: number): Layer {
  const s = Math.min(1, MASK_MAX / Math.max(w, h));
  const W = Math.max(1, Math.round(w * s));
  const H = Math.max(1, Math.round(h * s));
  const out = layer(9, W, H);
  const g = out.ctx;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.translate(W / 2, H / 2);
  g.scale(fix.zoom, fix.zoom);
  g.translate((fix.dx / (clip.crop?.w ?? 1)) * W, (fix.dy / (clip.crop?.h ?? 1)) * H);
  g.rotate(fix.rot);
  g.scale(fix.scale, fix.scale);
  g.drawImage(src, -W / 2, -H / 2, W, H);
  g.setTransform(1, 0, 0, 1, 0, 0);
  return out.canvas;
}

/** Outline directions: unit steps around a circle, drawn at full and half reach so thick outlines stay solid. */
const RING = Array.from({ length: 16 }, (_, i) => [Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8)] as const);

/** The person matte under a clip's light, in the part of the source the clip shows, or null without one. */
function lightMask(clip: Clip, t: number): GradeLightIn['mask'] {
  const frame = matteAt(clip.mediaId, matteIndex(sourceTime(clip, t), clip.kind === 'video'));
  if (!frame) return null;
  const c = clip.crop;
  return { frame, crop: [c?.x ?? 0, c?.y ?? 0, c?.w ?? 1, c?.h ?? 1] };
}

/**
 * A clip's picture with its background taken away, w by h pixels (capped), or null while the clip's matte isn't
 * ready. The matte follows the clip's crop, its edge setting moves and softens the cut, and the outline is painted
 * behind the kept part.
 */
function cutOut(p: Project, clip: Clip, t: number, img: CanvasImageSource, css: string | null, w: number, h: number, k: number): Layer | null {
  const cut = clip.cutout!;
  // Smart cutout with no object picked yet shows the whole picture, ready for the first click.
  if (cut.target && !cut.target.points.length) return null;
  const f = matteAt(clip.mediaId && matteKey(clip.mediaId, cut), matteIndex(sourceTime(clip, t), clip.kind === 'video'));
  if (!f) return null;
  const s = Math.min(1, MASK_MAX / Math.max(w, h));
  const W = Math.max(1, Math.round(w * s));
  const H = Math.max(1, Math.round(h * s));
  const mp = mattePicture(f, cut.edge);
  const c = clip.crop;
  const sx = (c?.x ?? 0) * f.w;
  const sy = (c?.y ?? 0) * f.h;
  const sw = Math.max(0.5, (c?.w ?? 1) * f.w);
  const sh = Math.max(0.5, (c?.h ?? 1) * f.h);
  const shape = layer(7, W, H);
  shape.ctx.imageSmoothingEnabled = true;
  shape.ctx.imageSmoothingQuality = 'high';
  // The matte is small, so scaling it up already softens the edge a little; feather adds to that.
  const blur = cut.feather * Math.min(W, H) * 0.02;
  if (blur > 0.3) shape.ctx.filter = `blur(${blur.toFixed(2)}px)`;
  shape.ctx.drawImage(mp, sx, sy, sw, sh, 0, 0, W, H);
  shape.ctx.filter = 'none';
  const out = layer(6, W, H);
  if (css) out.ctx.filter = css;
  out.ctx.drawImage(img, 0, 0, W, H);
  out.ctx.filter = 'none';
  out.ctx.globalCompositeOperation = 'destination-in';
  out.ctx.drawImage(shape.canvas, 0, 0);
  const r = cut.stroke.width * k * s * (Math.min(p.width, p.height) / 1080);
  if (r >= 0.5) {
    const ink = layer(8, W, H);
    ink.ctx.drawImage(shape.canvas, 0, 0);
    ink.ctx.globalCompositeOperation = 'source-in';
    ink.ctx.fillStyle = cut.stroke.color;
    ink.ctx.fillRect(0, 0, W, H);
    out.ctx.globalCompositeOperation = 'destination-over';
    for (const reach of r > 3 ? [r, r * 0.5] : [r]) for (const [dx, dy] of RING) out.ctx.drawImage(ink.canvas, dx * reach, dy * reach);
  }
  out.ctx.globalCompositeOperation = 'source-over';
  return out.canvas;
}

/**
 * The picture with what's behind the people blurred, w by h (capped), from the people matte; null until the matte
 * for this frame is known.
 */
function blurBehind(clip: Clip, t: number, img: CanvasImageSource, css: string | null, w: number, h: number): Layer | null {
  const f = matteAt(clip.mediaId, matteIndex(sourceTime(clip, t), clip.kind === 'video'));
  if (!f) return null;
  const s = Math.min(1, MASK_MAX / Math.max(w, h));
  const W = Math.max(1, Math.round(w * s));
  const H = Math.max(1, Math.round(h * s));
  const c = clip.crop;
  const shape = layer(7, W, H);
  shape.ctx.imageSmoothingEnabled = true;
  shape.ctx.imageSmoothingQuality = 'high';
  // A soft edge, so the people blend into the blur rather than being cut out.
  shape.ctx.filter = `blur(${Math.max(0.5, Math.min(W, H) * 0.004).toFixed(2)}px)`;
  shape.ctx.drawImage(mattePicture(f, 0), (c?.x ?? 0) * f.w, (c?.y ?? 0) * f.h, Math.max(0.5, (c?.w ?? 1) * f.w), Math.max(0.5, (c?.h ?? 1) * f.h), 0, 0, W, H);
  shape.ctx.filter = 'none';
  const r = backgroundBlurRadius(clip.backgroundBlur ?? 0) * Math.min(W, H);
  const out = layer(6, W, H);
  // The sharp picture underneath fills the frame's edges, where the blur fades out, without moving anything.
  if (css) out.ctx.filter = css;
  out.ctx.drawImage(img, 0, 0, W, H);
  if (r > 0.3) {
    out.ctx.filter = (css ? css + ' ' : '') + `blur(${r.toFixed(2)}px)`;
    out.ctx.drawImage(img, 0, 0, W, H);
  }
  out.ctx.filter = 'none';
  const sharp = layer(8, W, H);
  if (css) sharp.ctx.filter = css;
  sharp.ctx.drawImage(img, 0, 0, W, H);
  sharp.ctx.filter = 'none';
  sharp.ctx.globalCompositeOperation = 'destination-in';
  sharp.ctx.drawImage(shape.canvas, 0, 0);
  sharp.ctx.globalCompositeOperation = 'source-over';
  out.ctx.drawImage(sharp.canvas, 0, 0);
  return out.canvas;
}

/**
 * A clip's border, drawn before the picture so only the outer half of the line shows. It follows a closed mask's
 * shape (circle, rectangle, heart, star) and otherwise the clip's box.
 */
function drawBorder(ctx: Ctx2D, clip: Clip, m: MaskState | null, w: number, h: number, k: number): void {
  const b = clip.border;
  if (!b || b.width <= 0) return;
  ctx.save();
  ctx.strokeStyle = b.color;
  ctx.lineWidth = b.width * k * 2;
  ctx.lineJoin = 'round';
  if (m && !m.invert && m.shape !== 'linear' && m.shape !== 'mirror') {
    ctx.beginPath();
    ctx.rect(-w / 2 - b.width * k, -h / 2 - b.width * k, w + b.width * k * 2, h + b.width * k * 2);
    ctx.clip();
    ctx.translate(m.x * w, m.y * h);
    ctx.rotate((m.rotation * Math.PI) / 180);
    ctx.stroke(new Path2D(maskPath(m, Math.min(w, h), 0)));
  } else {
    ctx.strokeRect(-w / 2, -h / 2, w, h);
  }
  ctx.restore();
}

/** Largest side of the scratch canvases a masked clip is drawn through. */
const MASK_MAX = 4096;

/**
 * Draws a picture through its mask, centred on the current transform, w by h pixels: the picture goes into one
 * scratch canvas, the mask's coverage into another, and only the covered part is kept.
 */
function drawMasked(ctx: Ctx2D, img: CanvasImageSource, filter: string | null, m: MaskState, w: number, h: number): void {
  const f = Math.min(1, MASK_MAX / Math.max(w, h));
  const W = Math.max(1, Math.round(w * f));
  const H = Math.max(1, Math.round(h * f));
  const pad = Math.ceil(featherPx(m, Math.min(W, H)) * 3) + 2;
  const pic = layer(3, W, H);
  if (filter) pic.ctx.filter = filter;
  pic.ctx.drawImage(img, 0, 0, W, H);
  pic.ctx.filter = 'none';
  const cover = layer(4, W + pad * 2, H + pad * 2);
  paintMask(cover.ctx, m, W, H, pad);
  pic.ctx.globalCompositeOperation = 'destination-in';
  pic.ctx.drawImage(cover.canvas, -pad, -pad);
  pic.ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(pic.canvas, -w / 2, -h / 2, w, h);
}

type Layer = OffscreenCanvas | HTMLCanvasElement;
const layers: Layer[] = [];
/** Two full-frame scratch canvases for the sides of a transition, kept between frames. */
function layer(n: number, W: number, H: number): { canvas: Layer; ctx: Ctx2D } {
  const i = depth * PER_DEPTH + n;
  let c = layers[i];
  if (!c) {
    c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : document.createElement('canvas');
    layers[i] = c;
  }
  if (c.width !== W) c.width = W;
  if (c.height !== H) c.height = H;
  const ctx = c.getContext('2d') as Ctx2D;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.clearRect(0, 0, W, H);
  return { canvas: c, ctx };
}

/**
 * Draws the project at timeline time t into a W x H context.
 * The same function renders the preview and every exported frame.
 */
export function renderFrame(ctx: Ctx2D, p: Project, t: number, W: number, H: number, src: FrameSource, inner = false): void {
  const k = W / p.width;
  const stack = visualStackAt(p, t);
  const mainId = p.tracks.find((tr) => tr.kind === 'main')?.id;
  const tr = transitionAt(p, t);
  if (tr) {
    // Each side is the whole frame for that clip, its background included, so pushes and spins move everything.
    const la = layer(0, W, H);
    drawBackground(la.ctx, p, t, W, H, src, k, tr.a);
    drawClip(la.ctx, p, tr.a, t, src, k);
    const lb = layer(1, W, H);
    drawBackground(lb.ctx, p, t, W, H, src, k, tr.b);
    drawClip(lb.ctx, p, tr.b, t, src, k);
    ctx.save();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    drawTransition(ctx, tr.id, la.canvas, lb.canvas, (t - tr.start) / tr.duration, W, H);
    ctx.restore();
  } else {
    const main = stack.find((c) => c.trackId === mainId);
    // Inside a compound clip the background only goes behind its own main-track clips.
    if (!inner || main) drawBackground(ctx, p, t, W, H, src, k, main);
  }
  for (const clip of stack) {
    if (tr && clip.trackId === mainId) continue;
    if (isLayerKind(clip.kind)) layerPass(ctx, p, clip, t, W, H);
    else drawClip(ctx, p, clip, t, src, k);
  }
}

/** Replaces the whole frame drawn so far with a processed copy of itself. */
function putBack(ctx: Ctx2D, img: CanvasImageSource, W: number, H: number, filter?: string): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'copy';
  ctx.filter = filter ?? 'none';
  ctx.drawImage(img, 0, 0, W, H);
  ctx.restore();
}

/** Lays the effect's output over the frame inside the clip's area only, with its soft edge, turn and fade. */
function areaPut(ctx: Ctx2D, img: CanvasImageSource, p: Project, clip: Clip, t: number, W: number, H: number): void {
  const area = clip.effect!.area!;
  const b = clipBox(p, clip, t, null);
  const kx = W / p.width;
  const ky = H / p.height;
  const w = b.w * kx;
  const h = b.h * ky;
  if (w < 1 || h < 1 || b.opacity <= 0) return;
  const f = featherPixels(area, w, h);
  const m = layer(10, W, H);
  m.ctx.globalCompositeOperation = 'copy';
  m.ctx.drawImage(img, 0, 0, W, H);
  m.ctx.globalCompositeOperation = 'destination-in';
  m.ctx.filter = f >= 0.5 ? `blur(${(f / 2).toFixed(2)}px)` : 'none';
  m.ctx.translate(b.cx * kx, b.cy * ky);
  m.ctx.rotate((b.rotation * Math.PI) / 180);
  m.ctx.fillStyle = '#fff';
  m.ctx.beginPath();
  if (area.shape === 'ellipse') m.ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  else m.ctx.rect(-w / 2, -h / 2, w, h);
  m.ctx.fill();
  m.ctx.filter = 'none';
  m.ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = b.opacity;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.drawImage(m.canvas as CanvasImageSource, 0, 0, W, H);
  ctx.restore();
}

/**
 * An effect, filter or adjustment layer: a full-frame pass over everything drawn below it.
 * A layer clip's own opacity fades the pass in and out, so a layer can be keyframed like any clip.
 */
function layerPass(ctx: Ctx2D, p: Project, clip: Clip, t: number, W: number, H: number): void {
  const lt = t - clip.start;
  const frame = ctx.canvas as CanvasImageSource;
  if (clip.kind === 'effect') {
    const fx = effectAt(clip, lt);
    if (!fx) return;
    // An area's blocks start at its own corner, so they stay whole and move with it instead of sliding past a fixed grid.
    let origin: [number, number] = [0, 0];
    if (clip.effect?.area) {
      const b = clipBox(p, clip, t, null);
      origin = [(b.cx - b.w / 2) / p.width, (b.cy - b.h / 2) / p.height];
    }
    const out = effectPass(frame, W, H, fx.index, fx.intensity, fx.speed, fx.time, origin);
    if (!out) return;
    if (clip.effect?.area) areaPut(ctx, out, p, clip, t, W, H);
    else putBack(ctx, out, W, H);
    return;
  }
  const g = gradeAt(clip, lt, p);
  if (!g) return;
  const out = gradePicture(frame, W, H, W, H, g, t);
  if (out) {
    putBack(ctx, out, W, H);
    return;
  }
  // No GPU here: run the CSS version of the grade through a copy of the frame.
  const copy = layer(2, W, H);
  copy.ctx.drawImage(frame, 0, 0, W, H);
  putBack(ctx, copy.canvas, W, H, cssGrade(g));
}
