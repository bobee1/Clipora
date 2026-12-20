import { useEffect, useReducer, useRef, useState } from 'react';
import { baseSize, clipBox } from '../engine/compositor';
import { clipById, hasArea, isLayerKind, maskAt, maskById, matteIndex, PEN_MIN, setPenPoint, sourceTime, visualStackAt, type Clip, type MaskKey, type Project } from '@clipora/core';
import { maskPath } from '../engine/mask';
import { beginGesture, editor, endGesture, gestureUpdate, getPlayhead, onPlayhead, select, useEditor } from '../state/editor';
import { setPropAt } from '../state/keys';
import { getMedia } from '../media/library';
import { player } from '../engine/player';
import { sampleClipColor, setKeyColor, stopPicking, usePicker } from '../state/chromaActions';
import { boxFor, setBox, trackUi, useTrackJob, useTrackUi, type DrawnBox } from '../state/trackActions';
import { clickCutout, useCutoutJob, useCutoutUi } from '../state/cutoutActions';
import { EraseBrushView } from './EraseBrush';
import { addPenPoint, deletePenPoint, finishPen, stopPenDraw, usePenDraw } from '../state/penActions';

/** Natural picture size used for on-canvas boxes (the stored size of the media file). */
function picSize(c: Clip): { w: number; h: number } | null {
  if (c.kind !== 'video' && c.kind !== 'image') return null;
  const a = getMedia(c.mediaId)?.asset;
  return a && a.width && a.height ? { w: a.width, h: a.height } : null;
}

function boxOf(p: Project, c: Clip, t: number) {
  return clipBox(p, c, t, picSize(c));
}

/** The clip's own box, without its animation, for the handles to change. */
function ownBox(p: Project, c: Clip, t: number) {
  return clipBox(p, c, t, picSize(c), false);
}

/** True if project point (x, y) falls inside the clip's rotated box at time t. */
function hits(p: Project, c: Clip, t: number, x: number, y: number): boolean {
  if (c.kind === 'audio' || (isLayerKind(c.kind) && !hasArea(c))) return false;
  if ((c.kind === 'video' || c.kind === 'image') && !picSize(c)) return false;
  const b = boxOf(p, c, t);
  const r = (-b.rotation * Math.PI) / 180;
  const dx = x - b.cx;
  const dy = y - b.cy;
  const lx = dx * Math.cos(r) - dy * Math.sin(r);
  const ly = dx * Math.sin(r) + dy * Math.cos(r);
  return Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2;
}

/** The clip that a click at a project point would pick: the topmost visible one under it. */
export function clipAtPoint(p: Project, t: number, x: number, y: number): Clip | undefined {
  const stack = visualStackAt(p, t);
  for (let i = stack.length - 1; i >= 0; i--) {
    const c = stack[i]!;
    const tr = p.tracks.find((k) => k.id === c.trackId);
    if (tr?.locked) continue;
    if (hits(p, c, t, x, y)) return c;
  }
  return undefined;
}

type Guides = { v: boolean; h: boolean; angle: number | null };
const SNAP_PX = 8;

/** Blurs a focused text field so its pending edit is saved before the canvas changes the selection. */
function commitFocusedField() {
  const a = document.activeElement;
  if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement) a.blur();
}

/**
 * Lets the user edit the selected clip directly on the preview: drag to move, corners to resize,
 * the round handle to rotate. Clicking picks the clip under the pointer.
 */
export function CanvasOverlay({ width }: { width: number }) {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const inspectorTab = useEditor((s) => s.inspectorTab);
  const pickId = usePicker((s) => s.clipId);
  const penId = usePenDraw();
  const [loupe, setLoupe] = useState<{ x: number; y: number; color: string | null } | null>(null);
  const [, tick] = useReducer((n: number) => n + 1, 0);
  const [guides, setGuides] = useState<Guides>({ v: false, h: false, angle: null });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let raf = 0;
    const off = onPlayhead(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(tick);
    });
    return () => {
      off();
      cancelAnimationFrame(raf);
    };
  }, []);

  const k = width / project.width;
  const t = getPlayhead();
  const sel = selection.length === 1 ? clipById(project, selection[0]!) : undefined;
  const track = sel && project.tracks.find((x) => x.id === sel.trackId);
  const showBox =
    sel &&
    sel.kind !== 'audio' &&
    (!isLayerKind(sel.kind) || hasArea(sel)) &&
    !track?.hidden &&
    t >= sel.start - 1e-6 &&
    t <= sel.start + sel.duration + 1e-6 &&
    ((sel.kind !== 'video' && sel.kind !== 'image') || picSize(sel));
  const box = showBox ? boxOf(project, sel, Math.min(t, sel.start + sel.duration - 1e-4)) : null;
  const locked = !!track?.locked;
  // The rotate knob sits under the box, but the stage has only a thin margin, so a box that
  // reaches the bottom of the frame would push it onto the player controls. Then it goes above
  // the box, or just inside the box's lower edge when the box fills the frame.
  let rotSpot: 'below' | 'above' | 'inside' = 'below';
  if (box) {
    const H = project.height * k;
    const turn = (((box.rotation % 360) + 360) % 360);
    const upright = turn < 45 || turn > 315;
    const halfH = (Math.abs((box.w * k) / 2 * Math.sin((box.rotation * Math.PI) / 180)) + Math.abs((box.h * k) / 2 * Math.cos((box.rotation * Math.PI) / 180)));
    const bottom = box.cy * k + halfH;
    const top = box.cy * k - halfH;
    const margin = 14;
    if (upright && bottom + 34 > H + margin) rotSpot = top - 34 >= -margin ? 'above' : 'inside';
  }
  const picking = !!sel && pickId === sel.id && inspectorTab === 'cutout';
  useEffect(() => {
    if (!picking) {
      setLoupe(null);
      return;
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        stopPicking();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [picking]);
  // Drawing a pen mask: chosen and not drawn yet, or Draw again pressed.
  const penDrawing =
    !!box && !!sel && !locked && inspectorTab === 'mask' && sel.mask?.shape === 'pen' && (penId === sel.id || (sel.mask.points?.length ?? 0) < PEN_MIN);
  const mask = box && sel && inspectorTab === 'mask' && !penDrawing ? maskAt(sel, Math.min(Math.max(0, t - sel.start), sel.duration)) : null;
  const tracking = !!box && sel?.kind === 'video' && inspectorTab === 'track';
  const objectPicking = !!box && !!sel?.cutout?.target && inspectorTab === 'cutout' && !locked;
  const erasing = !!box && !!sel && (sel.kind === 'image' || sel.kind === 'video') && inspectorTab === 'remove' && !locked;

  const toProject = (clientX: number, clientY: number) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: (clientX - r.left) / k, y: (clientY - r.top) / k };
  };

  /** Runs a drag: `apply` gets the pointer in project pixels and the modifier keys for each move. */
  const drag = (e: React.PointerEvent, id: string, apply: (pt: { x: number; y: number }, ev: PointerEvent, d: Project, c: Clip) => void) => {
    commitFocusedField();
    e.preventDefault();
    e.stopPropagation();
    player.pause();
    let started = false;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const move = (ev: PointerEvent) => {
      if (!started) {
        if (Math.abs(ev.clientX - x0) < 2 && Math.abs(ev.clientY - y0) < 2) return;
        started = true;
        beginGesture();
      }
      const pt = toProject(ev.clientX, ev.clientY);
      gestureUpdate((d) => {
        const c = clipById(d, id);
        if (!c) return false;
        apply(pt, ev, d, c);
      });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setGuides({ v: false, h: false, angle: null });
      if (started) endGesture();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const startMove = (e: React.PointerEvent, c: Clip) => {
    const p0 = toProject(e.clientX, e.clientY);
    const b = ownBox(project, c, getPlayhead());
    const ox = b.cx - p0.x;
    const oy = b.cy - p0.y;
    const fps = project.fps;
    drag(e, c.id, (pt, ev, d, cc) => {
      let cx = pt.x + ox;
      let cy = pt.y + oy;
      const snapDist = SNAP_PX / k;
      const snapOn = editor.get().snapping && !ev.altKey;
      const v = snapOn && Math.abs(cx - d.width / 2) < snapDist;
      const h = snapOn && Math.abs(cy - d.height / 2) < snapDist;
      if (v) cx = d.width / 2;
      if (h) cy = d.height / 2;
      setGuides((g) => (g.v === v && g.h === h ? g : { v, h, angle: null }));
      const now = getPlayhead();
      setPropAt(cc, 'x', now, fps, (cx - d.width / 2) / d.width);
      setPropAt(cc, 'y', now, fps, (cy - d.height / 2) / d.height);
    });
  };

  const startScale = (e: React.PointerEvent, c: Clip) => {
    const b = ownBox(project, c, getPlayhead());
    const p0 = toProject(e.clientX, e.clientY);
    const d0 = Math.max(1, Math.hypot(p0.x - b.cx, p0.y - b.cy));
    const nat = baseSize(project, c, picSize(c));
    const s0 = b.w / Math.max(1, nat.w);
    drag(e, c.id, (pt, ev, d, cc) => {
      let s = Math.max(0.05, Math.min(10, (s0 * Math.hypot(pt.x - b.cx, pt.y - b.cy)) / d0));
      if (editor.get().snapping && !ev.altKey && Math.abs(s - 1) < 0.03) s = 1;
      setPropAt(cc, 'scale', getPlayhead(), d.fps, Math.round(s * 1000) / 1000);
    });
  };

  const startRotate = (e: React.PointerEvent, c: Clip) => {
    const b = ownBox(project, c, getPlayhead());
    const p0 = toProject(e.clientX, e.clientY);
    const a0 = (Math.atan2(p0.y - b.cy, p0.x - b.cx) * 180) / Math.PI;
    const r0 = b.rotation;
    drag(e, c.id, (pt, ev, d, cc) => {
      const a = (Math.atan2(pt.y - b.cy, pt.x - b.cx) * 180) / Math.PI;
      let r = r0 + a - a0;
      while (r > 180) r -= 360;
      while (r < -180) r += 360;
      let snapped: number | null = null;
      if (ev.shiftKey) r = Math.round(r / 15) * 15;
      else if (editor.get().snapping && !ev.altKey) {
        const n = Math.round(r / 90) * 90;
        if (Math.abs(r - n) < 4) {
          r = n;
          snapped = n;
        }
      }
      setGuides({ v: false, h: false, angle: snapped ?? Math.round(r) });
      setPropAt(cc, 'rotation', getPlayhead(), d.fps, Math.round(r * 10) / 10);
    });
  };

  // ---------- mask editing ----------
  /** Where the mask sits, in project pixels, and the numbers its handles need. */
  const maskFrame = (c: Clip) => {
    const b = boxOf(project, c, getPlayhead());
    const m = maskAt(c, Math.min(Math.max(0, getPlayhead() - c.start), c.duration))!;
    const cr = (b.rotation * Math.PI) / 180;
    const ox = m.x * b.w;
    const oy = m.y * b.h;
    const mx = b.cx + ox * Math.cos(cr) - oy * Math.sin(cr);
    const my = b.cy + ox * Math.sin(cr) + oy * Math.cos(cr);
    return { b, m, mx, my, S: Math.min(b.w, b.h), R: b.rotation + m.rotation };
  };
  /** A point in project pixels, in the mask's own turned frame (u along its width, v along its height). */
  const inMask = (pt: { x: number; y: number }, mx: number, my: number, R: number) => {
    const r = (-R * Math.PI) / 180;
    const dx = pt.x - mx;
    const dy = pt.y - my;
    return { u: dx * Math.cos(r) - dy * Math.sin(r), v: dx * Math.sin(r) + dy * Math.cos(r) };
  };
  const setMask = (cc: Clip, key: MaskKey, v: number, fps: number) => setPropAt(cc, key, getPlayhead(), fps, Math.round(v * 1000) / 1000);

  const startMaskMove = (e: React.PointerEvent, c: Clip) => {
    const { b, m } = maskFrame(c);
    const cr = (-b.rotation * Math.PI) / 180;
    const local = (pt: { x: number; y: number }) => {
      const dx = pt.x - b.cx;
      const dy = pt.y - b.cy;
      return { x: dx * Math.cos(cr) - dy * Math.sin(cr), y: dx * Math.sin(cr) + dy * Math.cos(cr) };
    };
    const l0 = local(toProject(e.clientX, e.clientY));
    const gx = l0.x - m.x * b.w;
    const gy = l0.y - m.y * b.h;
    drag(e, c.id, (pt, ev, d, cc) => {
      const l = local(pt);
      let x = (l.x - gx) / b.w;
      let y = (l.y - gy) / b.h;
      if (editor.get().snapping && !ev.altKey) {
        if (Math.abs(x) < 0.015) x = 0;
        if (Math.abs(y) < 0.015) y = 0;
      }
      setMask(cc, 'maskX', x, d.fps);
      setMask(cc, 'maskY', y, d.fps);
    });
  };
  const startMaskRotate = (e: React.PointerEvent, c: Clip) => {
    const { m, mx, my } = maskFrame(c);
    const p0 = toProject(e.clientX, e.clientY);
    const a0 = (Math.atan2(p0.y - my, p0.x - mx) * 180) / Math.PI;
    drag(e, c.id, (pt, ev, d, cc) => {
      let r = m.rotation + (Math.atan2(pt.y - my, pt.x - mx) * 180) / Math.PI - a0;
      while (r > 180) r -= 360;
      while (r < -180) r += 360;
      if (ev.shiftKey) r = Math.round(r / 15) * 15;
      else if (editor.get().snapping && !ev.altKey && Math.abs(r - Math.round(r / 90) * 90) < 4) r = Math.round(r / 90) * 90;
      setGuides({ v: false, h: false, angle: Math.round(r) });
      setMask(cc, 'maskRotation', r, d.fps);
    });
  };
  const startMaskSize = (e: React.PointerEvent, c: Clip, key: 'maskWidth' | 'maskHeight') => {
    const { mx, my, S, R } = maskFrame(c);
    drag(e, c.id, (pt, _ev, d, cc) => {
      const q = inMask(pt, mx, my, R);
      setMask(cc, key, Math.max(0.02, Math.min(4, (2 * Math.abs(key === 'maskWidth' ? q.u : q.v)) / S)), d.fps);
    });
  };
  const startMaskFeather = (e: React.PointerEvent, c: Clip) => {
    const { m, mx, my, S, R } = maskFrame(c);
    const v0 = inMask(toProject(e.clientX, e.clientY), mx, my, R).v;
    drag(e, c.id, (pt, _ev, d, cc) => {
      const v = inMask(pt, mx, my, R).v;
      setMask(cc, 'maskFeather', Math.max(0, Math.min(1, m.feather + (v - v0) / (S * 0.5))), d.fps);
    });
  };

  /** Drags one corner of a pen mask. */
  const startPenPoint = (e: React.PointerEvent, c: Clip, i: number) => {
    const { m, mx, my, S, R } = maskFrame(c);
    drag(e, c.id, (pt, _ev, _d, cc) => {
      const q = inMask(pt, mx, my, R);
      setPenPoint(cc, i, { x: q.u / (m.width * S), y: q.v / (m.height * S) });
    });
  };

  const onBackgroundDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    commitFocusedField();
    const pt = toProject(e.clientX, e.clientY);
    const p = editor.get().project;
    const hit = clipAtPoint(p, getPlayhead(), pt.x, pt.y);
    if (!hit) {
      select([]);
      return;
    }
    if (!editor.get().selection.includes(hit.id) || editor.get().selection.length > 1) select([hit.id]);
    startMove(e, hit);
  };

  const openTextEditor = () => {
    if (sel?.kind !== 'text') return;
    editor.set({ inspectorTab: sel.textTemplate ? 'template' : 'text' });
    setTimeout(() => {
      const ta = document.querySelector<HTMLTextAreaElement>('.inspector textarea');
      ta?.focus();
      ta?.select();
    }, 30);
  };

  const handle = (cls: string, onDown: (e: React.PointerEvent) => void, label: string) => (
    <div className={'cv-handle ' + cls} onPointerDown={onDown} aria-label={label} title={label} />
  );

  return (
    <div className="cv-overlay" ref={ref} onPointerDown={onBackgroundDown} onDoubleClick={openTextEditor} data-testid="canvas-overlay">
      {guides.v && <div className="cv-guide v" />}
      {guides.h && <div className="cv-guide h" />}
      {box && sel && (
        <div
          className={'cv-box' + (locked ? ' locked' : '')}
          data-box={sel.id}
          style={{
            left: box.cx * k,
            top: box.cy * k,
            width: Math.max(4, box.w * k),
            height: Math.max(4, box.h * k),
            transform: `translate(-50%, -50%) rotate(${box.rotation}deg)`,
          }}
          onPointerDown={(e) => {
            if (e.button !== 0 || locked) return;
            if (tracking || objectPicking || erasing) {
              e.stopPropagation();
              return;
            }
            if (mask) startMaskMove(e, sel);
            else startMove(e, sel);
          }}
          onDoubleClick={openTextEditor}
        >
          {tracking && <TrackBoxView clipId={sel.id} k={k} w={box.w} h={box.h} rotation={box.rotation} />}
          {objectPicking && <ObjectPickView c={sel} t={t} k={k} w={box.w} h={box.h} rotation={box.rotation} />}
          {erasing && <EraseBrushView c={sel} t={t} k={k} w={box.w} h={box.h} rotation={box.rotation} />}
          {!locked && !mask && !tracking && !objectPicking && !erasing && (
            <>
              {handle('nw', (e) => startScale(e, sel), 'Resize')}
              {handle('ne', (e) => startScale(e, sel), 'Resize')}
              {handle('sw', (e) => startScale(e, sel), 'Resize')}
              {handle('se', (e) => startScale(e, sel), 'Resize')}
              <div className={'cv-rotate ' + rotSpot} data-spot={rotSpot} onPointerDown={(e) => startRotate(e, sel)} aria-label="Rotate" title="Rotate (hold Shift for 15° steps)">
                <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <path d="M13 8a5 5 0 1 1-1.5-3.6" />
                  <path d="M12 1.8v2.8H9.2" />
                </svg>
              </div>
            </>
          )}
          {guides.angle !== null && <div className={"cv-angle" + (rotSpot === "above" ? " low" : "")}>{guides.angle}°</div>}
        </div>
      )}
      {picking && sel && (
        <div
          className="cv-picker"
          data-testid="key-picker"
          onPointerMove={(e) => {
            const pt = toProject(e.clientX, e.clientY);
            setLoupe({ x: pt.x * k, y: pt.y * k, color: sampleClipColor(project, sel, pt.x, pt.y) });
          }}
          onPointerLeave={() => setLoupe(null)}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.button !== 0) return;
            const pt = toProject(e.clientX, e.clientY);
            const color = sampleClipColor(project, sel, pt.x, pt.y);
            if (!color) return;
            player.pause();
            setKeyColor(sel.id, color);
            stopPicking();
          }}
        >
          {loupe && (
            <div className={'cv-loupe' + (loupe.color ? '' : ' off')} style={{ left: loupe.x, top: loupe.y }}>
              <span style={{ background: loupe.color ?? 'transparent' }} />
            </div>
          )}
          <div className="cv-picker-tip">Click the colour to remove</div>
        </div>
      )}
      {penDrawing && sel && box && <PenDrawLayer key={sel.id} clipId={sel.id} k={k} box={box} toProject={toProject} redraw={(sel.mask?.points?.length ?? 0) >= PEN_MIN} />}
      {mask && sel && box && (
        <MaskOutline
          onPoint={(e, i) => startPenPoint(e, sel, i)}
          onPointRemove={(i) => deletePenPoint(sel.id, i)}
          onPointAdd={(i) => addPenPoint(sel.id, i)}
          k={k}
          box={box}
          m={mask}
          locked={locked}
          onMove={(e) => startMaskMove(e, sel)}
          onRotate={(e) => startMaskRotate(e, sel)}
          onWidth={(e) => startMaskSize(e, sel, 'maskWidth')}
          onHeight={(e) => startMaskSize(e, sel, 'maskHeight')}
          onFeather={(e) => startMaskFeather(e, sel)}
        />
      )}
    </div>
  );
}

type Down = (e: React.PointerEvent) => void;

/** The mask's outline on the preview, cut to the clip, with its handles. */
function MaskOutline({
  k,
  box,
  m,
  locked,
  onMove,
  onRotate,
  onWidth,
  onHeight,
  onFeather,
  onPoint,
  onPointRemove,
  onPointAdd,
}: {
  k: number;
  box: { cx: number; cy: number; w: number; h: number; rotation: number };
  m: NonNullable<ReturnType<typeof maskAt>>;
  locked: boolean;
  onMove: Down;
  onRotate: Down;
  onWidth: Down;
  onHeight: Down;
  onFeather: Down;
  onPoint: (e: React.PointerEvent, i: number) => void;
  onPointRemove: (i: number) => void;
  onPointAdd: (i: number) => void;
}) {
  const cr = (box.rotation * Math.PI) / 180;
  const ox = m.x * box.w;
  const oy = m.y * box.h;
  const mx = (box.cx + ox * Math.cos(cr) - oy * Math.sin(cr)) * k;
  const my = (box.cy + ox * Math.sin(cr) + oy * Math.cos(cr)) * k;
  const S = Math.min(box.w, box.h) * k;
  const R = box.rotation + m.rotation;
  const rr = (R * Math.PI) / 180;
  const far = (box.w + box.h) * k;
  const sized = !!maskById(m.shape)?.sized;
  const halfH = sized || m.shape === 'mirror' ? (m.height * S) / 2 : 0;
  const halfW = (m.width * S) / 2;
  /** Screen position of a point given in the mask's own frame, in screen pixels. */
  const at = (u: number, v: number) => ({ left: mx + u * Math.cos(rr) - v * Math.sin(rr), top: my + u * Math.sin(rr) + v * Math.cos(rr) });
  const outline =
    m.shape === 'linear'
      ? `M${-far} 0H${far}`
      : m.shape === 'mirror'
        ? `M${-far} ${-halfH}H${far}M${-far} ${halfH}H${far}`
        : maskPath(m, S, far);
  const featherOff = 22 + m.feather * S * 0.5;
  const h = (cls: string, pos: { left: number; top: number }, onDown: Down, label: string, children?: React.ReactNode) => (
    <div
      className={'cv-mask-handle ' + cls}
      style={{ left: pos.left, top: pos.top, transform: `translate(-50%, -50%) rotate(${R}deg)` }}
      onPointerDown={(e) => {
        if (e.button !== 0 || locked) return;
        onDown(e);
      }}
      aria-label={label}
      title={label}
    >
      {children}
    </div>
  );
  return (
    <>
      <svg className="cv-mask" width="100%" height="100%" aria-hidden="true">
        <defs>
          <clipPath id="cv-mask-clip">
            <rect x={-box.w * k / 2} y={-box.h * k / 2} width={box.w * k} height={box.h * k} transform={`translate(${box.cx * k} ${box.cy * k}) rotate(${box.rotation})`} />
          </clipPath>
        </defs>
        <g clipPath="url(#cv-mask-clip)">
          <path d={outline} transform={`translate(${mx} ${my}) rotate(${R})`} className="cv-mask-line" />
        </g>
      </svg>
      {h('move', at(0, 0), onMove, 'Move mask')}
      {h('rotate', at(0, -halfH - 30), onRotate, 'Turn mask (hold Shift for 15° steps)', (
        <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M13 8a5 5 0 1 1-1.5-3.6" />
          <path d="M12 1.8v2.8H9.2" />
        </svg>
      ))}
      {sized && h('size w', at(halfW, 0), onWidth, 'Mask width')}
      {(sized || m.shape === 'mirror') && h('size h', at(0, halfH), onHeight, m.shape === 'mirror' ? 'Band thickness' : 'Mask height')}
      {m.shape === 'pen' &&
        !locked &&
        (m.points ?? []).map((p, i, all) => {
          const q = all[(i + 1) % all.length]!;
          const w = m.width * S;
          const hh = m.height * S;
          const pos = at(p.x * w, p.y * hh);
          const mid = at(((p.x + q.x) / 2) * w, ((p.y + q.y) / 2) * hh);
          return (
            <span key={i}>
              <div
                className="cv-pen-point"
                data-point={i}
                style={{ left: pos.left, top: pos.top }}
                aria-label={`Mask corner ${i + 1}: drag to move, double-click to take it out`}
                title="Drag to move this corner; double-click to take it out"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  onPoint(e, i);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onPointRemove(i);
                }}
              />
              <div
                className="cv-pen-mid"
                data-mid={i}
                style={{ left: mid.left, top: mid.top }}
                aria-label={`Add a corner after corner ${i + 1}`}
                title="Click to add a corner here"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.button === 0) onPointAdd(i);
                }}
              />
            </span>
          );
        })}
      {h('feather', at(0, halfH + featherOff), onFeather, 'Feather: drag to soften the edge', (
        <svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M6 1.5v9M3 4l3-2.5L9 4M3 8l3 2.5L9 8" />
        </svg>
      ))}
    </>
  );
}

/** The motion tracking box, drawn inside the clip's own box: drag it to move, drag a corner to size it. */
function TrackBoxView({ clipId, k, w, h, rotation }: { clipId: string; k: number; w: number; h: number; rotation: number }) {
  const mine = useTrackUi((s) => s.clipId === clipId);
  const b = useTrackUi((s) => s.box);
  const busy = useTrackJob((s) => s.phase === 'working');
  useEffect(() => {
    if (!mine) boxFor(clipId);
  }, [mine, clipId]);
  if (!mine) return null;
  /** Pointer moves turned into shares of the clip's box. */
  const run = (e: React.PointerEvent, apply: (du: number, dv: number, start: DrawnBox) => DrawnBox) => {
    if (e.button !== 0 || busy) return;
    e.preventDefault();
    e.stopPropagation();
    const start = { ...trackUi.get().box };
    const x0 = e.clientX, y0 = e.clientY;
    const r = (-rotation * Math.PI) / 180;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      const lx = dx * Math.cos(r) - dy * Math.sin(r);
      const ly = dx * Math.sin(r) + dy * Math.cos(r);
      setBox(apply(lx / Math.max(1, w * k), ly / Math.max(1, h * k), start));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const corner = (sx: 1 | -1, sy: 1 | -1) => (e: React.PointerEvent) =>
    run(e, (du, dv, s) => {
      // The opposite corner stays where it is.
      const nw = Math.max(0.03, s.w + sx * du);
      const nh = Math.max(0.03, s.h + sy * dv);
      return { w: nw, h: nh, u: s.u + (sx * (nw - s.w)) / 2, v: s.v + (sy * (nh - s.h)) / 2 };
    });
  return (
    <div
      className={'cv-track' + (busy ? ' busy' : '')}
      data-testid="track-box"
      style={{ left: `${(0.5 + b.u - b.w / 2) * 100}%`, top: `${(0.5 + b.v - b.h / 2) * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
      onPointerDown={(e) => run(e, (du, dv, s) => ({ ...s, u: s.u + du, v: s.v + dv }))}
      aria-label="Tracking box: drag to move"
      title="Drag to move; drag a corner to size it"
    >
      <span className="cv-track-cross" aria-hidden="true" />
      {(['nw', 'ne', 'sw', 'se'] as const).map((c) => (
        <div key={c} className={'cv-handle ' + c} aria-label="Size the tracking box" onPointerDown={corner(c.includes('e') ? 1 : -1, c.includes('s') ? 1 : -1)} />
      ))}
    </div>
  );
}

/**
 * Smart cutout: clicks on the clip's picture mark the object to keep (or, with Take away or Alt held, a part to
 * leave out). The clicks show as dots on the frame they were made on.
 */
function ObjectPickView({ c, t, k, w, h, rotation }: { c: Clip; t: number; k: number; w: number; h: number; rotation: number }) {
  const keepMode = useCutoutUi((s) => s.keep);
  const busy = useCutoutJob((s) => s.clipId === c.id && s.phase === 'working');
  const crop = c.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const target = c.cutout!.target!;
  const onFrame = c.kind !== 'video' || matteIndex(sourceTime(c, t), true) === matteIndex(target.at, true);
  /** A point in shares of the whole source, from shares of the box (0 to 1 across what's shown). */
  const toSource = (u: number, v: number) => {
    if (c.flipH) u = 1 - u;
    if (c.flipV) v = 1 - v;
    return { x: crop.x + u * crop.w, y: crop.y + v * crop.h };
  };
  const toBox = (x: number, y: number) => {
    let u = (x - crop.x) / Math.max(1e-6, crop.w);
    let v = (y - crop.y) / Math.max(1e-6, crop.h);
    if (c.flipH) u = 1 - u;
    if (c.flipV) v = 1 - v;
    return { u, v };
  };
  return (
    <div
      className={'cv-objpick' + (busy ? ' busy' : '')}
      data-testid="object-pick"
      aria-label={keepMode ? 'Click the object to keep' : 'Click a part to leave out'}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const el = e.currentTarget.parentElement!.getBoundingClientRect();
        // The box is turned, so measure from its centre and turn the pointer back.
        const cx = el.left + el.width / 2;
        const cy = el.top + el.height / 2;
        const r = (-rotation * Math.PI) / 180;
        const dx = e.clientX - cx;
        const dy = e.clientY - cy;
        const lx = dx * Math.cos(r) - dy * Math.sin(r);
        const ly = dx * Math.sin(r) + dy * Math.cos(r);
        const u = lx / Math.max(1, w * k) + 0.5;
        const v = ly / Math.max(1, h * k) + 0.5;
        if (u < 0 || u > 1 || v < 0 || v > 1) return;
        player.pause();
        const pt = toSource(u, v);
        clickCutout(c.id, pt.x, pt.y, keepMode && !e.altKey, getPlayhead());
      }}
    >
      {onFrame &&
        target.points.map((p, i) => {
          const b = toBox(p.x, p.y);
          if (b.u < 0 || b.u > 1 || b.v < 0 || b.v > 1) return null;
          return <span key={i} className={'cv-objdot' + (p.keep ? '' : ' off')} style={{ left: b.u * 100 + '%', top: b.v * 100 + '%' }} aria-hidden="true" />;
        })}
      <div className="cv-picker-tip">{target.points.length ? (keepMode ? 'Click to add to the object' : 'Click a part to leave out') : 'Click the object to keep'}</div>
    </div>
  );
}


/**
 * Drawing a pen mask: each click on the preview adds a corner; clicking the first corner again, double-clicking or
 * pressing Enter closes the shape (it needs three corners or more). Backspace takes the last corner back, Escape
 * stops. The corners are kept in the clip's own frame, so the shape sits where it was drawn on the clip.
 */
function PenDrawLayer({
  clipId,
  k,
  box,
  toProject,
  redraw,
}: {
  clipId: string;
  k: number;
  box: { cx: number; cy: number; w: number; h: number; rotation: number };
  toProject: (x: number, y: number) => { x: number; y: number };
  redraw: boolean;
}) {
  const [pts, setPts] = useState<{ x: number; y: number }[]>([]);
  const r = (box.rotation * Math.PI) / 180;
  /** Project point to the clip's own frame (from its middle, before it is turned). */
  const local = (p: { x: number; y: number }) => {
    const dx = p.x - box.cx;
    const dy = p.y - box.cy;
    return { x: dx * Math.cos(-r) - dy * Math.sin(-r), y: dx * Math.sin(-r) + dy * Math.cos(-r) };
  };
  const screen = (p: { x: number; y: number }) => ({ x: (box.cx + p.x * Math.cos(r) - p.y * Math.sin(r)) * k, y: (box.cy + p.x * Math.sin(r) + p.y * Math.cos(r)) * k });
  const close = (list = pts) => {
    if (list.length < PEN_MIN) return false;
    return finishPen(clipId, list, box.w, box.h);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement | null;
      if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA')) return;
      if (e.key === 'Enter') close();
      else if (e.key === 'Backspace' || e.key === 'Delete') setPts((p) => p.slice(0, -1));
      else if (e.key === 'Escape') {
        setPts([]);
        stopPenDraw();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });
  const sp = pts.map(screen);
  return (
    <div
      className="cv-pen"
      data-testid="pen-draw"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.button !== 0) return;
        player.pause();
        const pt = local(toProject(e.clientX, e.clientY));
        const first = sp[0];
        if (first && pts.length >= PEN_MIN) {
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
          if (Math.hypot(e.clientX - rect.left - first.x, e.clientY - rect.top - first.y) < 10) {
            close();
            return;
          }
        }
        setPts((p) => [...p, pt]);
      }}
      onDoubleClick={(e) => {
        e.preventDefault();
        // The double-click's two presses each added a corner; the second is the same spot.
        const list = pts.slice(0, -1);
        if (!close(list)) setPts(list);
      }}
    >
      <svg width="100%" height="100%" aria-hidden="true">
        {sp.length > 1 && <polyline points={sp.map((p) => `${p.x},${p.y}`).join(' ')} className="cv-pen-line" />}
        {sp.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={i === 0 && sp.length >= PEN_MIN ? 7 : 4.5} className={'cv-pen-dot' + (i === 0 ? ' first' : '')} />
        ))}
      </svg>
      <div className="cv-pen-tip">
        {pts.length === 0
          ? redraw
            ? 'Click on the clip to draw the mask again. Escape keeps the old one.'
            : 'Click on the clip to place the mask\'s corners.'
          : pts.length < PEN_MIN
            ? `${PEN_MIN - pts.length} more ${PEN_MIN - pts.length === 1 ? 'corner' : 'corners'} to make a shape.`
            : 'Click the first corner or press Enter to close the shape.'}
      </div>
    </div>
  );
}
