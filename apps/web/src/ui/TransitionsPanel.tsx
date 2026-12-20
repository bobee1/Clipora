import { useEffect, useRef } from 'react';
import { TRANSITIONS, clipById, maxTransitionSeconds, nextOnMain, transitionName } from '@clipora/core';
import { editor, useEditor } from '../state/editor';
import {
  applyTransition,
  applyTransitionToAll,
  previewTransition,
  removeTransition,
  transitionSound,
} from '../state/transitionActions';
import { drawTransition } from '../engine/transitions';
import { endDrag, startDrag } from './dnd';
import { SliderField } from './controls';

const TW = 128;
const TH = 72;

/** Two little scenes for the tiles to move between: a warm sunset and a cool hill. */
let cards: [HTMLCanvasElement, HTMLCanvasElement] | null = null;
function sampleCards(): [HTMLCanvasElement, HTMLCanvasElement] {
  if (cards) return cards;
  const make = (draw: (g: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas');
    c.width = TW * 2;
    c.height = TH * 2;
    const g = c.getContext('2d')!;
    g.scale(2, 2);
    draw(g);
    return c;
  };
  const a = make((g) => {
    const bg = g.createLinearGradient(0, 0, 0, TH);
    bg.addColorStop(0, '#ff8a5c');
    bg.addColorStop(1, '#ff4f73');
    g.fillStyle = bg;
    g.fillRect(0, 0, TW, TH);
    g.fillStyle = '#ffe3a3';
    g.beginPath();
    g.arc(TW * 0.36, TH * 0.56, 15, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(70, 18, 40, .55)';
    g.fillRect(0, TH * 0.7, TW, TH * 0.3);
  });
  const b = make((g) => {
    const bg = g.createLinearGradient(0, 0, 0, TH);
    bg.addColorStop(0, '#2fb8ff');
    bg.addColorStop(1, '#6c5ce7');
    g.fillStyle = bg;
    g.fillRect(0, 0, TW, TH);
    g.fillStyle = '#3ccf91';
    g.beginPath();
    g.moveTo(0, TH);
    g.quadraticCurveTo(TW * 0.45, TH * 0.35, TW, TH * 0.78);
    g.lineTo(TW, TH);
    g.closePath();
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(TW * 0.74, TH * 0.28, 7, 0, Math.PI * 2);
    g.fill();
  });
  cards = [a, b];
  return cards;
}

/** One frame of a transition between the two sample scenes. */
function paint(c: HTMLCanvasElement, id: string, p: number) {
  const ctx = c.getContext('2d');
  if (!ctx) return;
  const [a, b] = sampleCards();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, c.width, c.height);
  drawTransition(ctx, id, a, b, p, c.width, c.height);
  ctx.restore();
}

const LOOP_MS = 1500;
/** The moment a tile shows at rest: far enough in that every style reads, with some of the first scene left. */
const STILL = 0.38;
/** Where in the loop the tile is: a beat on the first scene, the change, a beat on the second. */
function loopProgress(ms: number): number {
  const u = (ms % LOOP_MS) / LOOP_MS;
  if (u < 0.15) return 0;
  if (u > 0.8) return 1;
  return (u - 0.15) / 0.65;
}

function TransitionTile({ id, name, on }: { id: string; name: string; on: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const raf = useRef(0);
  useEffect(() => {
    if (ref.current) paint(ref.current, id, STILL);
    return () => cancelAnimationFrame(raf.current);
  }, [id]);
  const start = () => {
    cancelAnimationFrame(raf.current);
    const t0 = performance.now();
    const step = (now: number) => {
      if (ref.current) paint(ref.current, id, loopProgress(now - t0));
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };
  const stop = () => {
    cancelAnimationFrame(raf.current);
    if (ref.current) paint(ref.current, id, STILL);
  };
  return (
    <button
      type="button"
      className={'tr-tile' + (on ? ' on' : '')}
      aria-pressed={on}
      aria-label={`Transition: ${name}`}
      title={`${name}: click to add to the selected cut, or drag onto a cut in the timeline`}
      draggable
      data-transition={id}
      onDragStart={(e) => startDrag(e, { type: 'transition', id })}
      onDragEnd={endDrag}
      onClick={() => applyTransition(id)}
      onPointerEnter={start}
      onPointerLeave={stop}
      onFocus={start}
      onBlur={stop}
    >
      <canvas ref={ref} width={TW * 2} height={TH * 2} />
      <span className="tr-name">{name}</span>
    </button>
  );
}

export function TransitionsTab() {
  const current = useEditor((s) => (s.transitionSel ? clipById(s.project, s.transitionSel)?.transition?.id ?? null : null));
  return (
    <div className="asset-content" style={{ padding: 12 }}>
      <p className="kf-hint" style={{ marginTop: 0, marginBottom: 10 }}>
        Click a transition to add it to the selected cut, or the cut nearest the playhead. You can also drag one onto a cut in the timeline.
      </p>
      <div className="tr-grid">
        {TRANSITIONS.map((t) => (
          <TransitionTile key={t.id} id={t.id} name={t.name} on={current === t.id} />
        ))}
      </div>
    </div>
  );
}

/** How the two clips' sound plays across the transition. */
function SoundNote({ aId }: { aId: string }) {
  useEditor((s) => s.project);
  useEditor((s) => s.mediaVersion);
  const snd = transitionSound(aId);
  if (!snd) return null;
  return (
    <p className="kf-hint tr-sound" data-testid="tr-sound">
      {snd.kind === 'cross'
        ? `The sound cross-fades over ${snd.seconds.toFixed(1)} s: each clip's sound runs on into the other's.`
        : "The sound fades out and back in at the cut: neither file has sound past it to overlap."}
    </p>
  );
}

/** Settings for the selected cut: length, apply to all, remove. */
export function TransitionSection({ aId }: { aId: string }) {
  const a = useEditor((s) => clipById(s.project, aId));
  const b = useEditor((s) => {
    const c = clipById(s.project, aId);
    return c ? nextOnMain(s.project, c) : undefined;
  });
  if (!a || !b) return null;
  const tr = a.transition;
  const max = maxTransitionSeconds(a, b);
  return (
    <div className="insp-section tr-section">
      <h4>{tr ? transitionName(tr.id) : 'No transition'}</h4>
      <p className="kf-hint">
        Between {a.name || a.kind} and {b.name || b.kind}.
      </p>
      {!tr && (
        <>
          <p className="kf-hint">Pick a transition in the Transitions panel to play it across this cut.</p>
          <button className="btn" onClick={() => editor.set({ assetTab: 'transitions' })}>
            Show transitions
          </button>
        </>
      )}
      {tr && (
        <>
          <SliderField
            label="Duration"
            value={Math.min(tr.duration, max)}
            min={0.1}
            max={max}
            step={0.1}
            decimals={1}
            suffix="s"
            apply={(d, v) => {
              const cc = clipById(d, aId);
              if (cc?.transition) cc.transition = { ...cc.transition, duration: v };
            }}
          />
          {tr.duration > max + 1e-6 && <p className="kf-hint">Shortened to fit the clips on each side.</p>}
          <SoundNote aId={aId} />
          <div className="tr-actions">
            <button className="btn" onClick={() => previewTransition(aId)}>
              Play
            </button>
            <button className="btn" onClick={() => applyTransitionToAll(aId)}>
              Apply to all
            </button>
            <button className="btn" onClick={() => removeTransition(aId)}>
              Remove
            </button>
          </div>
        </>
      )}
    </div>
  );
}
