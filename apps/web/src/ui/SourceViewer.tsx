/**
 * File preview: plays a video or sound from the media before it goes on the timeline, and marks the part to add with
 * in and out points (I and O). Add to timeline, the + button, double-click and dragging then take just that part.
 */
import { useEffect, useRef, useState } from 'react';
import { markedRange, hasMarks, timecode } from '@clipora/core';
import { getMedia, type RuntimeMedia } from '../media/library';
import { useEditor } from '../state/editor';
import { addMediaToTimeline } from '../state/actions';
import { clearMarks, closeViewer, onFrame, partFor, setIn, setOut, useMarks, useViewer } from '../state/marks';
import { player } from '../engine/player';
import { endDrag, mediaPayload, startDrag } from './dnd';
import { IconClose, IconNextFrame, IconPause, IconPlay, IconPlus, IconPrevFrame } from './icons';

const FPS = 30;
const s2 = (v: number) => `${v.toFixed(2)} s`;
const tc = (v: number) => timecode(v, FPS).slice(3);

function Peaks({ m }: { m: RuntimeMedia }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const pk = m.peaks;
    if (!cv || !pk?.length) return;
    const w = (cv.width = 600);
    const h = (cv.height = 120);
    const g = cv.getContext('2d')!;
    g.fillStyle = 'rgba(150, 205, 255, 0.8)';
    for (let x = 0; x < w; x++) {
      const a = Math.floor((x / w) * pk.length);
      const b = Math.max(a + 1, Math.floor(((x + 1) / w) * pk.length));
      let v = 0;
      for (let i = a; i < b; i++) v = Math.max(v, pk[i]!);
      const bh = Math.max(1, v * h);
      g.fillRect(x, (h - bh) / 2, 1, bh);
    }
  }, [m]);
  return <canvas ref={ref} className="viewer-peaks" aria-hidden />;
}

export function SourceViewer() {
  const id = useViewer();
  useEditor((s) => s.mediaVersion);
  const m = id ? getMedia(id) : undefined;
  if (!id || !m || (m.asset.kind !== 'video' && m.asset.kind !== 'audio')) return null;
  return <Viewer key={id} m={m} />;
}

function Viewer({ m }: { m: RuntimeMedia }) {
  const a = m.asset;
  const dur = a.duration;
  const marks = useMarks(a.id);
  const range = markedRange(marks, dur);
  const marked = hasMarks(marks);
  const el = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const stopAt = useRef<number | null>(null);

  useEffect(() => {
    player.pause();
    root.current?.focus();
  }, []);
  useEffect(() => {
    const v = el.current;
    if (!v) return;
    let raf = 0;
    const tick = () => {
      setT(v.currentTime);
      if (stopAt.current !== null && v.currentTime >= stopAt.current - 1e-3) {
        v.pause();
        v.currentTime = stopAt.current;
        stopAt.current = null;
      }
      if (!v.paused) raf = requestAnimationFrame(tick);
    };
    const onPlay = () => {
      setPlaying(true);
      raf = requestAnimationFrame(tick);
    };
    const onPause = () => {
      setPlaying(false);
      cancelAnimationFrame(raf);
      setT(v.currentTime);
    };
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    v.addEventListener('seeked', () => setT(v.currentTime));
    return () => {
      cancelAnimationFrame(raf);
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
      v.pause();
    };
  }, []);

  const seek = (to: number) => {
    const v = el.current;
    const c = Math.min(dur, Math.max(0, onFrame(to)));
    if (v) v.currentTime = c;
    setT(c);
  };
  const toggle = () => {
    const v = el.current;
    if (!v) return;
    if (!v.paused) {
      v.pause();
      return;
    }
    player.pause();
    // Inside the marked part, play to its end; past it, start the part again.
    if (marked) {
      if (v.currentTime >= range.end - 0.02 || v.currentTime < range.start - 1e-3) v.currentTime = range.start;
      stopAt.current = range.end;
    } else {
      if (v.currentTime >= dur - 0.02) v.currentTime = 0;
      stopAt.current = null;
    }
    void v.play().catch(() => setPlaying(false));
  };
  const add = () => {
    addMediaToTimeline(a.id);
  };
  const timeAt = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return ((clientX - r.left) / Math.max(1, r.width)) * dur;
  };
  const onKey = (e: React.KeyboardEvent) => {
    const k = e.key.toLowerCase();
    const step = e.shiftKey ? 1 : 1 / FPS;
    if (e.ctrlKey || e.metaKey) return;
    if (k === ' ') toggle();
    else if (k === 'i' && !e.altKey) setIn(a, t);
    else if (k === 'o' && !e.altKey) setOut(a, t);
    else if (k === 'x' && e.altKey) clearMarks(a.id);
    else if (k === 'arrowleft') seek(t - step);
    else if (k === 'arrowright') seek(t + step);
    else if (k === 'home') seek(marked && t > range.start + 1e-3 ? range.start : 0);
    else if (k === 'end') seek(marked && t < range.end - 1e-3 ? range.end : dur);
    else if (k === 'enter') add();
    else if (k === 'escape') closeViewer();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const pct = (v: number) => `${(v / Math.max(1e-6, dur)) * 100}%`;
  return (
    <div ref={root} className="source-viewer" role="dialog" aria-label={`Preview ${a.name}`} tabIndex={-1} onKeyDown={onKey}>
      <div className="viewer-head">
        <b className="viewer-name" title={a.name}>
          {a.name}
        </b>
        <button className="icon-btn" aria-label="Close the preview" onClick={closeViewer}>
          <IconClose size={16} />
        </button>
      </div>
      <div
        className="viewer-stage"
        draggable
        title="Drag to the timeline to add the marked part"
        onDragStart={(e) => startDrag(e, mediaPayload(a, partFor(a)))}
        onDragEnd={endDrag}
        onClick={toggle}
      >
        {a.kind === 'video' ? (
          <video ref={el} src={m.url} playsInline preload="auto" aria-label="Preview" />
        ) : (
          <>
            <Peaks m={m} />
            <audio ref={el} src={m.url} preload="auto" />
          </>
        )}
      </div>
      <div
        ref={bar}
        className="viewer-bar"
        data-testid="viewer-bar"
        role="slider"
        aria-label="Place in the file"
        aria-valuemin={0}
        aria-valuemax={Number(dur.toFixed(2))}
        aria-valuenow={Number(t.toFixed(2))}
        style={m.strip && a.kind === 'video' ? { backgroundImage: `url(${m.strip.url})` } : undefined}
        onPointerDown={(e) => {
          seek(timeAt(e.clientX));
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          (e.currentTarget as HTMLElement).dataset.drag = '1';
        }}
        onPointerMove={(e) => (e.currentTarget as HTMLElement).dataset.drag === '1' && seek(timeAt(e.clientX))}
        onPointerUp={(e) => delete (e.currentTarget as HTMLElement).dataset.drag}
      >
        {marked && <div className="viewer-part" data-testid="viewer-part" style={{ left: pct(range.start), width: pct(range.end - range.start) }} />}
        {marks?.in !== undefined && <span className="viewer-flag in" style={{ left: pct(range.start) }} aria-hidden />}
        {marks?.out !== undefined && <span className="viewer-flag out" style={{ left: pct(range.end) }} aria-hidden />}
        <span className="viewer-head-line" style={{ left: pct(t) }} aria-hidden />
      </div>
      <div className="viewer-time">
        <span data-testid="viewer-time">
          {tc(t)} / {tc(dur)}
        </span>
        <span className="viewer-part-text" data-testid="viewer-marks">
          {marked ? `Marked ${s2(range.start)} to ${s2(range.end)} (${s2(range.end - range.start)})` : 'No part marked: the whole file is added'}
        </span>
      </div>
      <div className="viewer-controls">
        <button className="icon-btn" aria-label="Back one frame" onClick={() => seek(t - 1 / FPS)}>
          <IconPrevFrame size={16} />
        </button>
        <button className="icon-btn viewer-play" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
          {playing ? <IconPause size={18} /> : <IconPlay size={18} />}
        </button>
        <button className="icon-btn" aria-label="Forward one frame" onClick={() => seek(t + 1 / FPS)}>
          <IconNextFrame size={16} />
        </button>
        <button className="btn viewer-mark" onClick={() => setIn(a, t)} title="Mark the start of the part (I)">
          Mark in <kbd>I</kbd>
        </button>
        <button className="btn viewer-mark" onClick={() => setOut(a, t)} title="Mark the end of the part (O)">
          Mark out <kbd>O</kbd>
        </button>
        <button className="btn" disabled={!marked} onClick={() => clearMarks(a.id)} title="Clear the marks (Alt+X)">
          Clear
        </button>
      </div>
      <button className="btn primary viewer-add" onClick={add}>
        <IconPlus size={14} /> {marked ? `Add the marked ${s2(range.end - range.start)} to the timeline` : 'Add to the timeline'}
      </button>
      <p className="muted viewer-hint">Space plays, arrow keys step a frame (Shift: a second), Enter adds at the playhead. You can also drag the picture to the timeline.</p>
    </div>
  );
}
