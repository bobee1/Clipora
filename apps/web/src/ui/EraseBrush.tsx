import { useEffect, useRef, useState } from 'react';
import { eraseBox, eraseMotionAt, type Clip, type EraseStroke } from '@clipora/core';
import { getMedia } from '../media/library';
import { player } from '../engine/player';
import { addStroke, eraseDone, originalTime, useEraseUi } from '../state/eraseActions';
import { useEraseJob } from '../engine/erase';

/**
 * AI remove: painting over the clip's picture marks what to take out. The marks show in red until they are removed.
 * The brush works in shares of the whole source picture, so the marks stay on the picture when the clip is cropped,
 * moved or flipped. With Alt held, or the eraser chosen, the brush takes marks away.
 */
export function EraseBrushView({ c, t, k, w, h, rotation }: { c: Clip; t: number; k: number; w: number; h: number; rotation: number }) {
  const ui = useEraseUi((s) => s);
  const busy = useEraseJob((s) => s.phase === 'working' && s.clipId === c.id);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState<EraseStroke | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const crop = c.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const a = getMedia(c.mediaId)?.asset;
  const srcW = a?.width || 16;
  const srcH = a?.height || 9;
  const bw = Math.max(1, Math.round(w * k));
  const bh = Math.max(1, Math.round(h * k));
  // Screen pixels per source pixel, across and down.
  const px = bw / (crop.w * srcW);
  const py = bh / (crop.h * srcH);
  const short = Math.min(srcW, srcH) * Math.min(px, py);
  const brushPx = Math.max(2, ui.size * short);
  const done = eraseDone(c);
  // A followed object: the marks are shown where the object is at this moment, as they will be removed.
  const followed = c.kind === 'video' && !!c.erase?.follow && !!c.erase.path?.length;
  const mid = followed ? eraseBox(c.erase) : null;
  const mo = followed ? eraseMotionAt(c.erase, originalTime(c, t)) : { dx: 0, dy: 0, s: 1 };
  const moved = (x: number, y: number): [number, number] => (mid ? [mid.cx + mo.dx + (x - mid.cx) * mo.s, mid.cy + mo.dy + (y - mid.cy) * mo.s] : [x, y]);
  const toBox = (x0: number, y0: number, raw = false) => {
    const [x, y] = raw ? [x0, y0] : moved(x0, y0);
    let u = (x - crop.x) / Math.max(1e-6, crop.w);
    let v = (y - crop.y) / Math.max(1e-6, crop.h);
    if (c.flipH) u = 1 - u;
    if (c.flipV) v = 1 - v;
    return [u * bw, v * bh] as const;
  };
  const toSource = (u: number, v: number) => {
    if (c.flipH) u = 1 - u;
    if (c.flipV) v = 1 - v;
    return [crop.x + u * crop.w, crop.y + v * crop.h] as const;
  };
  /** Shares of the box (0 to 1 across what's shown) under the pointer; the box may be turned. */
  const local = (e: { clientX: number; clientY: number }, el: HTMLElement) => {
    const r = el.parentElement!.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const t = (-rotation * Math.PI) / 180;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const lx = dx * Math.cos(t) - dy * Math.sin(t);
    const ly = dx * Math.sin(t) + dy * Math.cos(t);
    return { u: lx / bw + 0.5, v: ly / bh + 0.5 };
  };

  // The marks: every stroke drawn solid in order (an eraser stroke cuts out), the whole layer shown see-through.
  const strokes = [...(c.erase?.strokes ?? []), ...(live ? [live] : [])];
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    if (cv.width !== bw || cv.height !== bh) {
      cv.width = bw;
      cv.height = bh;
    }
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, bw, bh);
    if (done && !live) return;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const s of strokes) {
      g.globalCompositeOperation = s.keep ? 'destination-out' : 'source-over';
      g.strokeStyle = g.fillStyle = '#ff3d5a';
      g.lineWidth = Math.max(1, s.size * short * (s === live ? 1 : mo.s));
      const n = s.pts.length / 2;
      const raw = s === live;
      const [x0, y0] = toBox(s.pts[0]!, s.pts[1]!, raw);
      if (n === 1) {
        g.beginPath();
        g.arc(x0, y0, g.lineWidth / 2, 0, Math.PI * 2);
        g.fill();
        continue;
      }
      g.beginPath();
      g.moveTo(x0, y0);
      for (let i = 1; i < n; i++) {
        const [x, y] = toBox(s.pts[2 * i]!, s.pts[2 * i + 1]!, raw);
        g.lineTo(x, y);
      }
      g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
  });

  return (
    <div
      className={'cv-erase' + (busy ? ' working' : '')}
      data-testid="erase-brush"
      aria-label={ui.keep ? 'Brush over marks to take them away' : 'Brush over what to remove'}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const el = e.currentTarget;
        el.setPointerCapture?.(e.pointerId);
        player.pause();
        const keep = ui.keep || e.altKey;
        const p0 = local(e, el);
        const pts = [...toSource(p0.u, p0.v)];
        const stroke = (): EraseStroke => ({ pts: [...pts], size: ui.size, ...(keep ? { keep: true as const } : {}) });
        setLive(stroke());
        const move = (ev: PointerEvent) => {
          const p = local(ev, el);
          const [x, y] = toSource(p.u, p.v);
          const lx = pts[pts.length - 2]!;
          const ly = pts[pts.length - 1]!;
          // A new point once the pointer has moved a little, so long strokes stay light.
          if (Math.hypot((x - lx) * srcW * px, (y - ly) * srcH * py) < Math.max(2, brushPx / 6)) return;
          pts.push(x, y);
          setLive(stroke());
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          setLive(null);
          addStroke(c.id, stroke());
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setHover({ x: e.clientX - r.left, y: e.clientY - r.top });
      }}
      onPointerLeave={() => setHover(null)}
    >
      <canvas ref={canvas} className="cv-erase-marks" aria-hidden="true" />
      {hover && !rotation && (
        <span
          className={'cv-erase-cursor' + (ui.keep ? ' keep' : '')}
          aria-hidden="true"
          style={{ left: hover.x, top: hover.y, width: brushPx, height: brushPx, marginLeft: -brushPx / 2, marginTop: -brushPx / 2 }}
        />
      )}
      <div className="cv-picker-tip">{busy ? 'Removing…' : ui.keep ? 'Brush over marks to take them away' : 'Brush over what to remove'}</div>
    </div>
  );
}
