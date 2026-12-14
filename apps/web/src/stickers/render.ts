import type { ClipSticker } from '@clipora/core';
import type { Ctx2D } from './draw';
import { stickerById, type Motion, type StickerDef } from './library';

/** The time a sticker is shown at when its motion is off: every drawing is complete at this moment. */
export const REST_TIME = 1.5;

/** How the whole sticker moves, in its 100-unit box, at time t (seconds). */
export function motionAt(m: Motion, t: number): { dx: number; dy: number; rot: number; sx: number; sy: number; pivotY: number } {
  const o = { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, pivotY: 50 };
  const TAU = Math.PI * 2;
  switch (m) {
    case 'bounce': {
      const b = Math.abs(Math.sin(t * Math.PI * 1.6));
      o.dy = -b * 9;
      // A little squash as it lands.
      const land = Math.max(0, 1 - b * 5);
      o.sx = 1 + land * 0.07;
      o.sy = 1 - land * 0.07;
      o.pivotY = 96;
      break;
    }
    case 'pulse': {
      const s = 1 + 0.07 * Math.sin(t * TAU * 1.1);
      o.sx = o.sy = s;
      break;
    }
    case 'pop': {
      // Two quick beats then a rest, like a heartbeat.
      const p = (((t % 1.1) + 1.1) % 1.1) / 1.1;
      const beat = (x: number) => Math.max(0, Math.sin(Math.min(1, Math.max(0, x)) * Math.PI));
      const s = 1 + 0.12 * beat(p / 0.18) + 0.08 * beat((p - 0.22) / 0.18);
      o.sx = o.sy = s;
      break;
    }
    case 'spin':
      o.rot = (t * 90) % 360;
      break;
    case 'wiggle':
      o.rot = Math.sin(t * TAU * 1.6) * 9;
      break;
    case 'swing':
      o.rot = Math.sin(t * TAU * 0.8) * 13;
      o.pivotY = 4;
      break;
    case 'float':
      o.dy = Math.sin(t * TAU * 0.55) * 5;
      o.rot = Math.sin(t * TAU * 0.4) * 3;
      break;
    case 'shake':
      o.dx = Math.sin(t * TAU * 7) * 2.6 * (0.6 + 0.4 * Math.sin(t * 3));
      o.rot = Math.sin(t * TAU * 5.3) * 3;
      break;
    case 'nudge':
      o.dx = Math.abs(Math.sin(t * Math.PI * 1.5)) * 8;
      break;
    case 'drop':
      o.dy = Math.abs(Math.sin(t * Math.PI * 1.5)) * 8;
      break;
  }
  return o;
}

export function stickerAspect(id: string | undefined): number {
  return (id && stickerById(id)?.aspect) || 1;
}

/** Draws a sticker filling a w × h box centred on the context's origin, at its local time lt (seconds). */
export function drawStickerClip(g: Ctx2D, s: ClipSticker | undefined, lt: number, w: number, h: number): void {
  const def = (s && stickerById(s.id)) || stickerById('smile')!;
  const moving = s?.motion !== false;
  const t = moving ? lt * Math.min(4, Math.max(0.25, s?.motionSpeed ?? 1)) : REST_TIME;
  drawSticker(g, def, t, w, h, moving, s?.color ?? def.tint ?? '#ffffff');
}

export function drawSticker(g: Ctx2D, def: StickerDef, t: number, w: number, h: number, moving: boolean, color: string): void {
  const a = def.aspect ?? 1;
  const W = 100 * a;
  g.save();
  g.translate(-w / 2, -h / 2);
  g.scale(w / W, h / 100);
  if (moving && def.motion !== 'none') {
    const m = motionAt(def.motion, t);
    g.translate(W / 2 + m.dx, m.pivotY + m.dy);
    if (m.rot) g.rotate((m.rot * Math.PI) / 180);
    g.scale(m.sx, m.sy);
    g.translate(-W / 2, -m.pivotY);
  }
  def.draw(g, t, color);
  g.restore();
}
