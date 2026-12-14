import { useEffect, useReducer, useRef, useState } from 'react';
import { baseSize, clipBox } from '../engine/compositor';
import { clipById, isLayerKind, visualStackAt, type Clip, type Project } from '@clipora/core';
import { beginGesture, editor, endGesture, gestureUpdate, getPlayhead, onPlayhead, select, useEditor } from '../state/editor';
import { setPropAt } from '../state/keys';
import { getMedia } from '../media/library';
import { player } from '../engine/player';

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
  if (c.kind === 'audio' || isLayerKind(c.kind)) return false;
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
    !isLayerKind(sel.kind) &&
    !track?.hidden &&
    t >= sel.start - 1e-6 &&
    t <= sel.start + sel.duration + 1e-6 &&
    ((sel.kind !== 'video' && sel.kind !== 'image') || picSize(sel));
  const box = showBox ? boxOf(project, sel, Math.min(t, sel.start + sel.duration - 1e-4)) : null;
  const locked = !!track?.locked;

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
    editor.set({ inspectorTab: 'text' });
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
            startMove(e, sel);
          }}
          onDoubleClick={openTextEditor}
        >
          {!locked && (
            <>
              {handle('nw', (e) => startScale(e, sel), 'Resize')}
              {handle('ne', (e) => startScale(e, sel), 'Resize')}
              {handle('sw', (e) => startScale(e, sel), 'Resize')}
              {handle('se', (e) => startScale(e, sel), 'Resize')}
              <div className="cv-rotate" onPointerDown={(e) => startRotate(e, sel)} aria-label="Rotate" title="Rotate (hold Shift for 15° steps)">
                <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <path d="M13 8a5 5 0 1 1-1.5-3.6" />
                  <path d="M12 1.8v2.8H9.2" />
                </svg>
              </div>
            </>
          )}
          {guides.angle !== null && <div className="cv-angle">{guides.angle}°</div>}
        </div>
      )}
    </div>
  );
}
