import { hasWheels } from './wheels';
import { blendOf } from './blend';
import { valueAt } from './keyframes';
import { textAppearance } from './project';
import type { Animated, Clip, ClipAnimations, Transform } from './types';

/**
 * Copy and paste attributes: a clip's look and settings, in groups, put onto other clips. The clip's own media, place,
 * length and words stay its own; only what a group names is replaced. Speed is left out on purpose: it would change the
 * clip's length and move everything after it.
 */
export type AttrGroup = 'transform' | 'filter' | 'adjust' | 'animation' | 'mask' | 'chroma' | 'look' | 'audio' | 'text';

export const ATTR_GROUPS: { id: AttrGroup; label: string }[] = [
  { id: 'transform', label: 'Position, size, crop and blend' },
  { id: 'filter', label: 'Filter and LUT' },
  { id: 'adjust', label: 'Adjust, HSL, curves and wheels' },
  { id: 'animation', label: 'Animations' },
  { id: 'mask', label: 'Mask' },
  { id: 'chroma', label: 'Chroma key' },
  { id: 'look', label: 'Retouch, relight, style and border' },
  { id: 'audio', label: 'Volume, fades, voice and equalizer' },
  { id: 'text', label: 'Text style' },
];

const PICTURE = new Set(['video', 'image']);
const VISUAL = new Set(['video', 'image', 'text', 'sticker', 'color', 'compound', 'visualizer']);
const SOUND = new Set(['video', 'audio']);

/** Whether a clip of this kind can take a group at all. */
export function canTakeAttr(kind: Clip['kind'], g: AttrGroup): boolean {
  switch (g) {
    case 'transform':
    case 'animation':
      return VISUAL.has(kind);
    case 'filter':
    case 'adjust':
      return PICTURE.has(kind) || kind === 'adjust';
    case 'mask':
    case 'chroma':
    case 'look':
      return PICTURE.has(kind);
    case 'audio':
      return SOUND.has(kind);
    case 'text':
      return kind === 'text';
  }
}

const sameAnimated = (a: Animated) => !a.keys?.length;
const isDefaultTransform = (t: Transform) =>
  sameAnimated(t.x) && sameAnimated(t.y) && sameAnimated(t.scale) && sameAnimated(t.rotation) && sameAnimated(t.opacity) &&
  t.x.value === 0 && t.y.value === 0 && t.scale.value === 1 && t.rotation.value === 0 && t.opacity.value === 1;

/** The groups this clip has something in, so a paste offers only what would change anything. */
export function attrGroupsOf(c: Clip): AttrGroup[] {
  const has: Record<AttrGroup, boolean> = {
    transform: !isDefaultTransform(c.transform) || !!c.crop || !!c.flipH || !!c.flipV || !!blendOf(c),
    filter: !!c.filter || !!c.lut,
    adjust: !!(c.adjust && Object.keys(c.adjust).length) || !!(c.hsl && Object.keys(c.hsl).length) || !!(c.curves && Object.keys(c.curves).length) || hasWheels(c),
    animation: (!!c.anim && Object.values(c.anim).some(Boolean)) || !!c.panZoom || !!c.zoom3d,
    mask: !!c.mask,
    chroma: !!c.chroma,
    look: !!c.retouch || !!c.makeup || !!c.relight || !!c.stylize || !!c.border,
    audio: c.volume.value !== 1 || !!c.volume.keys?.length || c.fadeIn > 0 || c.fadeOut > 0 || !!c.voice || !!c.denoise || !!c.normalize || !!c.eq || !!c.pan || !!c.enhance,
    text: !!c.text,
  };
  return ATTR_GROUPS.map((g) => g.id).filter((g) => has[g] && canTakeAttr(c.kind, g));
}

const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

/** Keys past the end of a shorter clip are dropped, with one key at the end holding the value there. */
export function fitAnimated(a: Animated, duration: number): Animated {
  const keys = a.keys;
  if (!keys?.length) return { value: a.value };
  const kept = keys.filter((k) => k.t <= duration + 1e-9).map((k) => ({ ...k }));
  if (kept.length < keys.length) kept.push({ t: duration, v: valueAt(a, duration), ease: 'linear' });
  return { value: a.value, keys: kept };
}

function fitTransform(t: Transform, d: number): Transform {
  return { x: fitAnimated(t.x, d), y: fitAnimated(t.y, d), scale: fitAnimated(t.scale, d), rotation: fitAnimated(t.rotation, d), opacity: fitAnimated(t.opacity, d) };
}

/** In and out animations shortened so together they fit the clip, as when they are set by hand. */
function fitAnim(a: ClipAnimations, kind: Clip['kind'], d: number): ClipAnimations | undefined {
  const out: ClipAnimations = {};
  if (a.combo) out.combo = { ...a.combo, duration: d };
  else {
    const i = a.in?.duration ?? 0, o = a.out?.duration ?? 0, k = i + o > d ? d / (i + o) : 1;
    if (a.in) out.in = { ...a.in, duration: a.in.duration * k };
    if (a.out) out.out = { ...a.out, duration: a.out.duration * k };
  }
  if (a.loop && kind === 'text') out.loop = { ...a.loop };
  return Object.keys(out).length ? out : undefined;
}

function set<K extends keyof Clip>(c: Clip, k: K, v: Clip[K] | undefined): void {
  if (v === undefined || v === null) delete c[k];
  else c[k] = v;
}

/**
 * Puts the groups' attributes of src onto dst, in place. A group dst can't take, or an animation between text and a
 * picture (their movements differ), is skipped. Returns the groups that were applied.
 */
export function pasteAttributes(src: Clip, dst: Clip, groups: AttrGroup[]): AttrGroup[] {
  const done: AttrGroup[] = [];
  const d = dst.duration;
  for (const g of groups) {
    if (!canTakeAttr(dst.kind, g) || !canTakeAttr(src.kind, g)) continue;
    switch (g) {
      case 'transform':
        dst.transform = fitTransform(src.transform, d);
        set(dst, 'crop', clone(src.crop));
        set(dst, 'flipH', src.flipH);
        set(dst, 'flipV', src.flipV);
        set(dst, 'blend', blendOf(src) ?? undefined);
        break;
      case 'filter':
        set(dst, 'filter', clone(src.filter));
        set(dst, 'lut', clone(src.lut));
        break;
      case 'adjust': {
        const adj = src.adjust ? Object.fromEntries(Object.entries(src.adjust).map(([k, v]) => [k, fitAnimated(v!, d)])) : undefined;
        set(dst, 'adjust', adj && Object.keys(adj).length ? (adj as Clip['adjust']) : undefined);
        set(dst, 'hsl', clone(src.hsl));
        set(dst, 'curves', clone(src.curves));
        set(dst, 'wheels', clone(src.wheels));
        break;
      }
      case 'animation':
        if ((src.kind === 'text') !== (dst.kind === 'text')) continue;
        set(dst, 'anim', src.anim ? fitAnim(src.anim, dst.kind, d) : undefined);
        // Pan and zoom goes along with the animations, between photos and videos.
        if (dst.kind === 'image' || dst.kind === 'video') set(dst, 'panZoom', clone(src.panZoom));
        if (dst.kind === 'image') set(dst, 'zoom3d', clone(src.zoom3d));
        break;
      case 'mask':
        set(dst, 'mask', clone(src.mask));
        break;
      case 'chroma':
        set(dst, 'chroma', clone(src.chroma));
        break;
      case 'look':
        set(dst, 'retouch', clone(src.retouch));
        if (PICTURE.has(dst.kind)) set(dst, 'makeup', clone(src.makeup));
        set(dst, 'relight', clone(src.relight));
        if (PICTURE.has(dst.kind)) set(dst, 'stylize', clone(src.stylize));
        set(dst, 'border', clone(src.border));
        break;
      case 'audio':
        dst.volume = fitAnimated(src.volume, d);
        dst.fadeIn = Math.min(src.fadeIn, d / 2);
        dst.fadeOut = Math.min(src.fadeOut, d / 2);
        set(dst, 'voice', clone(src.voice));
        set(dst, 'denoise', src.denoise);
        set(dst, 'normalize', src.normalize);
        set(dst, 'eq', clone(src.eq));
        set(dst, 'pan', src.pan);
        set(dst, 'enhance', src.enhance);
        break;
      case 'text':
        if (!src.text || !dst.text) continue;
        dst.text = { ...clone(textAppearance(src.text)), content: dst.text.content };
        break;
    }
    done.push(g);
  }
  return done;
}
