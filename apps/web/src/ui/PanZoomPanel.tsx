import { useRef } from 'react';
import {
  applyPanZoomMove,
  clampView,
  clipById,
  panZoomAllPhotos,
  PANZOOM_MOVES,
  setPanZoom,
  setPanZoomView,
  swapPanZoom,
  viewRect,
  ZOOM_MAX,
  type Clip,
  type PanZoomView,
} from '@clipora/core';
import { beginGesture, edit, endGesture, gestureUpdate, toast, useEditor } from '../state/editor';
import { getMedia } from '../media/library';
import { player } from '../engine/player';
import { SliderField } from './controls';

const pct = (v: number) => Math.round(v * 100);

/** Plays the clip so a change can be seen at once. */
function preview(c: Clip) {
  player.playRange(c.start, c.start + c.duration - 1e-3);
}

/**
 * One of the two views: the picture with a frame on it showing the part in view. Dragging the frame moves it; it
 * stays inside the picture.
 */
function ViewPicker({ c, which, label }: { c: Clip; which: 'from' | 'to'; label: string }) {
  useEditor((s) => s.mediaVersion);
  const box = useRef<HTMLDivElement>(null);
  const m = getMedia(c.mediaId);
  const v = clampView(c.panZoom![which]);
  const r = viewRect(v);
  const cr = c.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const aspect = ((m?.asset.width || 16) * cr.w) / ((m?.asset.height || 9) * cr.h);
  // The picture shows only its cropped part, scaled to fill the box.
  const bgSize = `${100 / cr.w}% ${100 / cr.h}%`;
  const bgPos = `${cr.w < 1 ? (cr.x / (1 - cr.w)) * 100 : 0}% ${cr.h < 1 ? (cr.y / (1 - cr.h)) * 100 : 0}%`;
  const onDown = (e: React.PointerEvent) => {
    const el = box.current;
    if (!el) return;
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const b = el.getBoundingClientRect();
    const sx = e.clientX;
    const sy = e.clientY;
    const start = { ...v };
    beginGesture();
    const move = (ev: PointerEvent) => {
      const nx = start.x + (ev.clientX - sx) / b.width;
      const ny = start.y + (ev.clientY - sy) / b.height;
      gestureUpdate((d) => {
        const cc = clipById(d, c.id);
        if (cc) setPanZoomView(cc, which, { x: nx, y: ny });
      });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      endGesture();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const nudge = (dx: number, dy: number) =>
    edit((d) => {
      const cc = clipById(d, c.id);
      if (cc) setPanZoomView(cc, which, { x: v.x + dx, y: v.y + dy });
    });
  return (
    <div className="pz-view" data-view={which}>
      <div className="pz-label">{label}</div>
      <div
        ref={box}
        className="pz-pic"
        style={{ aspectRatio: String(aspect), backgroundImage: m?.poster ? `url(${m.poster})` : undefined, backgroundSize: bgSize, backgroundPosition: bgPos }}
      >
        <div
          className="pz-frame"
          role="slider"
          tabIndex={0}
          aria-label={`${label} view`}
          aria-valuetext={`middle at ${pct(v.x)}% across and ${pct(v.y)}% down, ${pct(v.zoom)}% zoom`}
          style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
          onPointerDown={onDown}
          onKeyDown={(e) => {
            const s = e.shiftKey ? 0.1 : 0.02;
            if (e.key === 'ArrowLeft') nudge(-s, 0);
            else if (e.key === 'ArrowRight') nudge(s, 0);
            else if (e.key === 'ArrowUp') nudge(0, -s);
            else if (e.key === 'ArrowDown') nudge(0, s);
            else return;
            e.preventDefault();
          }}
        />
      </div>
      <SliderField
        label={`${label} zoom`}
        value={v.zoom}
        min={1}
        max={ZOOM_MAX}
        step={0.01}
        suffix="%"
        toDisplay={pct}
        fromDisplay={(x) => x / 100}
        apply={(d, z) => {
          const cc = clipById(d, c.id);
          if (cc) setPanZoomView(cc, which, { zoom: z });
        }}
      />
    </div>
  );
}

/** Pan and zoom for a photo or video: ready moves, or a start and end view set by hand. */
export function PanZoomSection({ c }: { c: Clip }) {
  const pz = c.panZoom;
  const on = (fn: (cc: Clip) => void) =>
    edit((d) => {
      const cc = clipById(d, c.id);
      if (cc) fn(cc);
    });
  return (
    <div className="insp-section" data-testid="panzoom">
      <h4>Pan and zoom</h4>
      <div className="retouch-looks" role="group" aria-label="Pan and zoom moves">
        <button type="button" className={'retouch-look' + (!pz ? ' on' : '')} aria-pressed={!pz} onClick={() => on((cc) => setPanZoom(cc, null))}>
          Off
        </button>
        {PANZOOM_MOVES.map((m) => (
          <button
            key={m.id}
            type="button"
            className={'retouch-look' + (pz?.move === m.id ? ' on' : '')}
            aria-pressed={pz?.move === m.id}
            data-move={m.id}
            onClick={() => {
              on((cc) => applyPanZoomMove(cc, m.id));
              preview(c);
            }}
          >
            {m.name}
          </button>
        ))}
      </div>
      {pz && (
        <>
          <div className="pz-views">
            <ViewPicker c={c} which="from" label="Start" />
            <ViewPicker c={c} which="to" label="End" />
          </div>
          <div className="field">
            <span>Speed</span>
            <div className="seg" role="group" aria-label="How it moves">
              {(['smooth', 'steady'] as const).map((e) => (
                <button
                  key={e}
                  type="button"
                  className={(pz.ease ?? 'smooth') === e ? 'on' : ''}
                  aria-pressed={(pz.ease ?? 'smooth') === e}
                  title={e === 'smooth' ? 'Starts and ends gently' : 'Moves at one speed the whole time'}
                  onClick={() => on((cc) => setPanZoom(cc, { ...cc.panZoom!, ease: e }))}
                >
                  {e === 'smooth' ? 'Smooth' : 'Steady'}
                </button>
              ))}
            </div>
          </div>
          <div className="btn-row">
            <button className="btn small" onClick={() => on((cc) => swapPanZoom(cc))} title="Run the move the other way">
              Swap start and end
            </button>
            <button className="btn small" onClick={() => preview(c)}>
              Play
            </button>
          </div>
        </>
      )}
      {c.kind === 'image' && (
        <div className="btn-row">
          <button
            className="btn small"
            data-testid="pz-all"
            title="Gives every photo a move, each different from the one before"
            onClick={() => {
              let n = 0;
              edit((d) => void (n = panZoomAllPhotos(d)));
              toast(n === 1 ? 'The photo moves now' : `${n} photos move now, each a little differently`);
            }}
          >
            Move all photos
          </button>
        </div>
      )}
      <p className="kf-hint">{pz ? 'Drag a frame to choose what shows at the start and at the end.' : 'The picture glides across or zooms in over the clip.'}</p>
    </div>
  );
}
