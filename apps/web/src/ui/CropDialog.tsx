import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  CROP_RATIOS,
  FULL_CROP,
  MIN_CROP,
  clampCrop,
  clipById,
  cropForRatio,
  cropRatioValue,
  type Clip,
  type ClipCrop,
} from '@clipora/core';
import { useEditor } from '../state/editor';
import { applyCrop, closeCrop, useCropClip } from '../state/frameActions';
import { player } from '../engine/player';
import { IconClose } from './icons';
import { RatioShape } from './controls';

type Handle = 'move' | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const STAGE_W = 760;
const STAGE_H = 430;

interface Drag {
  handle: Handle;
  start: ClipCrop;
  px: number;
  py: number;
}

/**
 * Works out the new crop while a handle is dragged. `fx, fy` is the pointer as shares of the picture; `k` is the
 * locked width/height in those shares, or null for a free crop.
 */
function dragCrop(d: Drag, fx: number, fy: number, k: number | null): ClipCrop {
  const R = d.start;
  if (d.handle === 'move') return clampCrop({ ...R, x: R.x + fx - d.px, y: R.y + fy - d.py });
  const h = d.handle;
  const L = R.x;
  const T = R.y;
  const Rt = R.x + R.w;
  const B = R.y + R.h;
  if (k == null) {
    let l = L;
    let r = Rt;
    let t = T;
    let b = B;
    if (h.includes('w')) l = Math.max(0, Math.min(fx, Rt - MIN_CROP));
    if (h.includes('e')) r = Math.min(1, Math.max(fx, L + MIN_CROP));
    if (h.includes('n')) t = Math.max(0, Math.min(fy, B - MIN_CROP));
    if (h.includes('s')) b = Math.min(1, Math.max(fy, T + MIN_CROP));
    return { ...R, x: l, y: t, w: r - l, h: b - t };
  }
  const minW = Math.max(MIN_CROP, MIN_CROP * k);
  if (h.length === 2) {
    // A corner: the opposite corner stays put and the box keeps its shape.
    const ax = h.includes('w') ? Rt : L;
    const ay = h.includes('n') ? B : T;
    const maxW = Math.min(h.includes('w') ? ax : 1 - ax, (h.includes('n') ? ay : 1 - ay) * k);
    let w = Math.max(Math.abs(fx - ax), Math.abs(fy - ay) * k);
    w = Math.max(minW, Math.min(maxW, w));
    const hh = w / k;
    return { ...R, x: h.includes('w') ? ax - w : ax, y: h.includes('n') ? ay - hh : ay, w, h: hh };
  }
  if (h === 'e' || h === 'w') {
    const ax = h === 'w' ? Rt : L;
    const cy = T + R.h / 2;
    const maxW = Math.min(h === 'w' ? ax : 1 - ax, k);
    const w = Math.max(minW, Math.min(maxW, Math.abs(fx - ax)));
    const hh = w / k;
    return clampCrop({ ...R, x: h === 'w' ? ax - w : ax, y: cy - hh / 2, w, h: hh });
  }
  const ay = h === 'n' ? B : T;
  const cx = L + R.w / 2;
  const maxH = Math.min(h === 'n' ? ay : 1 - ay, 1 / k);
  const hh = Math.max(minW / k, Math.min(maxH, Math.abs(fy - ay)));
  const w = hh * k;
  return clampCrop({ ...R, x: cx - w / 2, y: h === 'n' ? ay - hh : ay, w, h: hh });
}

function CropWindow({ clip }: { clip: Clip }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [src, setSrc] = useState<{ w: number; h: number } | null>(null);
  const [crop, setCropState] = useState<ClipCrop>(() => ({ ...FULL_CROP, ratio: 'free', ...clip.crop }));
  const drag = useRef<Drag | null>(null);

  // Grab the picture under the playhead once the player has it.
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const tryDraw = () => {
      const pic = player.source.picture(clip, 0);
      const cv = canvasRef.current;
      if (pic && pic.w && pic.h && cv) {
        const s = Math.min(STAGE_W / pic.w, STAGE_H / pic.h);
        cv.width = Math.round(pic.w * s);
        cv.height = Math.round(pic.h * s);
        cv.getContext('2d')!.drawImage(pic.el, 0, 0, cv.width, cv.height);
        setSrc({ w: pic.w, h: pic.h });
        return;
      }
      if (performance.now() - t0 < 4000) raf = requestAnimationFrame(tryDraw);
    };
    tryDraw();
    return () => cancelAnimationFrame(raf);
  }, [clip.id]);

  const k = src ? (() => { const r = cropRatioValue(crop.ratio, src.w, src.h); return r == null ? null : (r * src.h) / src.w; })() : null;

  const pickRatio = (id: string) => {
    if (!src) return;
    const r = cropRatioValue(id, src.w, src.h);
    setCropState((c) => (r == null ? { ...c, ratio: id } : { ...cropForRatio(r, src.w, src.h, c), ratio: id }));
  };

  const reset = () => setCropState({ ...FULL_CROP, ratio: 'free' });
  const confirm = () => applyCrop(clip.id, crop);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeCrop();
      } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        confirm();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const stageRef = useRef<HTMLDivElement>(null);
  const toFrac = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height };
  };
  const down = (handle: Handle) => (e: React.PointerEvent) => {
    if (!src || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const { fx, fy } = toFrac(e);
    drag.current = { handle, start: crop, px: fx, py: fy };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const { fx, fy } = toFrac(e);
    setCropState(dragCrop(d, fx, fy, k));
  };
  const up = () => (drag.current = null);
  const nudge = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    setCropState((c) => clampCrop({ ...c, x: c.x + d[0]!, y: c.y + d[1]! }));
  };

  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const cv = canvasRef.current;
    if (cv && src) setBox({ w: cv.width, h: cv.height });
  }, [src]);

  const pct = (v: number) => `${(v * 100).toFixed(3)}%`;
  const sizeText = src ? `${Math.round(crop.w * src.w)} × ${Math.round(crop.h * src.h)} px` : '';

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && closeCrop()}>
      <div className="modal crop-modal" role="dialog" aria-labelledby="crop-title">
        <div className="modal-head">
          <h3 id="crop-title">Crop</h3>
          <button className="icon-btn" aria-label="Close" onClick={closeCrop}>
            <IconClose />
          </button>
        </div>
        <div className="modal-body">
          <div className="crop-stage" ref={stageRef} style={{ height: STAGE_H }}>
            <div className="crop-pic" style={box.w ? { width: box.w, height: box.h } : undefined}>
              <canvas ref={canvasRef} className="crop-canvas" />
              {src && (
                <div className="crop-layer" onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
                  <div
                    className="crop-box"
                    data-testid="crop-box"
                    role="group"
                    tabIndex={0}
                    aria-label={`Crop area, ${sizeText}. Arrow keys move it.`}
                    style={{ left: pct(crop.x), top: pct(crop.y), width: pct(crop.w), height: pct(crop.h) }}
                    onPointerDown={down('move')}
                    onKeyDown={nudge}
                  >
                    <span className="crop-third v1" />
                    <span className="crop-third v2" />
                    <span className="crop-third h1" />
                    <span className="crop-third h2" />
                    {HANDLES.map((h) => (
                      <span key={h} className={'crop-handle ' + h} data-handle={h} onPointerDown={down(h)} />
                    ))}
                  </div>
                </div>
              )}
              {!src && <p className="muted crop-wait">Loading the frame…</p>}
            </div>
          </div>
          <div className="crop-ratios" role="radiogroup" aria-label="Crop ratio">
            {CROP_RATIOS.map((r) => {
              const shape = r.r ?? (r.id === 'original' && src ? src.w / src.h : null);
              return (
                <button
                  key={r.id}
                  role="radio"
                  aria-checked={(crop.ratio ?? 'free') === r.id}
                  className={(crop.ratio ?? 'free') === r.id ? 'on' : ''}
                  onClick={() => pickRatio(r.id)}
                  disabled={!src}
                >
                  {shape ? <RatioShape w={shape} h={1} size={16} /> : <span className="crop-free-icon" />}
                  {r.label}
                </button>
              );
            })}
          </div>
          <div className="modal-actions crop-actions">
            <span className="muted crop-size">{sizeText}</span>
            <div className="grow" />
            <button className="btn" onClick={reset} disabled={!src}>
              Reset
            </button>
            <button className="btn" onClick={closeCrop}>
              Cancel
            </button>
            <button className="btn primary" onClick={confirm} disabled={!src}>
              Apply
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function CropHost() {
  const id = useCropClip();
  const clip = useEditor((s) => (id ? clipById(s.project, id) : undefined));
  if (!id || !clip) return null;
  return <CropWindow key={id} clip={clip} />;
}
