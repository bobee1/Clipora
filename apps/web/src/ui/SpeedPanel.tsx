import {
  CURVES,
  CURVE_MAX,
  CURVE_MIN,
  SPEED_MAX,
  SPEED_MIN,
  cleanPoints,
  clampCurveSpeed,
  curveById,
  curveSpeedAt,
  presetCurve,
  setDurationBySpeed,
  setSpeed,
  setSpeedCurve,
  shortDuration,
  speedAt,
  type Clip,
  type CurveId,
  type SpeedCurve,
  type SpeedPoint,
  DEFAULT_VELOCITY,
  VELOCITY_STYLES,
  hasVelocity,
  velocityMarks,
  velocityPoints,
  type ClipVelocity,
  type VelocityStyle,
} from '@clipora/core';
import { useEditor } from '../state/editor';
import { musicClips } from '../state/beatSyncActions';
import { applyVelocity, removeVelocity, velocityBeats } from '../state/velocityActions';
import { useEffect, useMemo, useRef, useState } from 'react';
import { mediaDuration } from '../media/library';
import { player } from '../engine/player';
import { beginGesture, edit, endGesture, gestureUpdate } from '../state/editor';
import { PlainSlider, SliderField } from './controls';
import { withClip } from './kf';
import { speedLabel } from './ClipView';

type Mode = 'normal' | 'curve' | 'velocity';

const modeOf = (c: Clip): Mode => (hasVelocity(c) ? 'velocity' : c.speedCurve ? 'curve' : 'normal');

/** The inspector's Speed tab: a constant speed (Normal) or a speed curve (Curve), as in CapCut. */
export function SpeedSection({ c, t }: { c: Clip; t: number }) {
  const [mode, setMode] = useState<Mode>(modeOf(c));
  useEffect(() => setMode(modeOf(c)), [c.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const modes: Mode[] = c.kind === 'video' ? ['normal', 'curve', 'velocity'] : ['normal', 'curve'];
  const source = c.duration * c.speed;
  return (
    <div className="insp-section speed-section">
      <div className="seg speed-modes" role="tablist" aria-label="Speed type">
        {modes.map((m) => (
          <button key={m} type="button" role="tab" aria-selected={mode === m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
            {m === 'normal' ? 'Normal' : m === 'curve' ? 'Curve' : 'Velocity'}
            {m === 'curve' && c.speedCurve && !hasVelocity(c) && <span className="anim-dot" aria-label="set" />}
            {m === 'velocity' && hasVelocity(c) && <span className="anim-dot" aria-label="set" />}
          </button>
        ))}
      </div>
      {mode === 'normal' ? <NormalSpeed c={c} /> : mode === 'curve' ? <CurveSpeed c={c} t={t} /> : <VelocitySpeed c={c} />}
      <div className="speed-foot">
        <span>
          Source {shortDuration(source)} <span aria-hidden="true">→</span> <strong data-testid="speed-length">{shortDuration(c.duration)}</strong> on the timeline
        </span>
      </div>
      <h4 className="toggle-head">
        <span className="h4-title">Change audio pitch</span>
        <button
          type="button"
          role="switch"
          aria-checked={!!c.pitch}
          aria-label="Change audio pitch"
          className={'switch' + (c.pitch ? ' on' : '')}
          onClick={() =>
            edit(
              withClip(c.id, (cc) => {
                if (cc.pitch) delete cc.pitch;
                else cc.pitch = true;
              }),
            )
          }
        >
          <span />
        </button>
      </h4>
      <p className="kf-hint">{c.pitch ? 'Voices get higher when sped up and deeper when slowed down.' : 'Voices keep their natural pitch at any speed.'}</p>
    </div>
  );
}

const LOG_MIN = Math.log2(SPEED_MIN);
const LOG_MAX = Math.log2(SPEED_MAX);
const MARKS = [0.1, 1, 2, 5, 10, 100];

function NormalSpeed({ c }: { c: Clip }) {
  const curved = !!c.speedCurve;
  const [dur, setDur] = useState(c.duration.toFixed(1));
  useEffect(() => setDur(c.duration.toFixed(1)), [c.duration]);
  const commitDur = () => {
    const v = parseFloat(dur);
    if (!(v > 0) || !edit((d) => setDurationBySpeed(d, c.id, v, mediaDuration))) setDur(c.duration.toFixed(1));
  };
  return (
    <>
      <h4>
        Speed
        <button className="reset" onClick={() => edit((d) => void setSpeed(d, c.id, 1, mediaDuration))}>
          Reset
        </button>
      </h4>
      {curved && <p className="kf-hint">This clip has a speed curve. Setting a speed here replaces it.</p>}
      <SliderField
        label="Speed"
        value={curved ? 0 : Math.log2(c.speed)}
        min={LOG_MIN}
        max={LOG_MAX}
        step={0.01}
        decimals={c.speed >= 10 ? 1 : 2}
        suffix="×"
        toDisplay={(v) => 2 ** v}
        fromDisplay={(v) => Math.log2(Math.min(SPEED_MAX, Math.max(SPEED_MIN, v)))}
        apply={(d, v) => void setSpeed(d, c.id, roundSpeed(2 ** v), mediaDuration)}
      />
      <div className="speed-marks" aria-hidden="true">
        {MARKS.map((m) => (
          <span key={m} style={{ left: `${((Math.log2(m) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * 100}%` }}>
            {m}×
          </span>
        ))}
      </div>
      <div className="seg speed-quick" role="group" aria-label="Quick speeds">
        {[0.5, 1, 2, 4].map((s) => (
          <button key={s} type="button" className={!curved && Math.abs(c.speed - s) < 1e-3 ? 'on' : ''} onClick={() => edit((d) => void setSpeed(d, c.id, s, mediaDuration))}>
            {s}×
          </button>
        ))}
      </div>
      <label className="field speed-dur">
        <span>Duration</span>
        <span className="speed-dur-box">
          <input
            className="num"
            aria-label="Duration"
            value={dur}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setDur(e.target.value)}
            onBlur={commitDur}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') {
                setDur(c.duration.toFixed(1));
                (e.target as HTMLInputElement).blur();
              }
            }}
          />
          <span className="muted">s</span>
        </span>
      </label>
    </>
  );
}

/** Rounds a slider speed to what a person would type: 2 places below 10×, 1 place above. */
function roundSpeed(s: number): number {
  return s >= 10 ? Math.round(s * 10) / 10 : Math.round(s * 100) / 100;
}

// ---------- curves ----------

const W = 280;
const H = 150;
const PAD = 8;
const ly = (s: number) => PAD + ((Math.log10(CURVE_MAX) - Math.log10(s)) / (Math.log10(CURVE_MAX) - Math.log10(CURVE_MIN))) * (H - 2 * PAD);
const sy = (y: number) => 10 ** (Math.log10(CURVE_MAX) - ((y - PAD) / (H - 2 * PAD)) * (Math.log10(CURVE_MAX) - Math.log10(CURVE_MIN)));
const lx = (x: number) => PAD + x * (W - 2 * PAD);
const sx = (px: number) => Math.min(1, Math.max(0, (px - PAD) / (W - 2 * PAD)));

function curvePath(c: SpeedCurve, w: number, h: number, pad: number): string {
  const n = 64;
  let d = '';
  for (let i = 0; i <= n; i++) {
    const x = i / n;
    const s = curveSpeedAt(c, x);
    const px = pad + x * (w - 2 * pad);
    const py = pad + ((1 - Math.log10(s)) / 2) * (h - 2 * pad);
    d += (i ? ' L' : 'M') + px.toFixed(1) + ' ' + py.toFixed(1);
  }
  return d;
}

function MiniCurve({ id }: { id: CurveId | null }) {
  return (
    <svg viewBox="0 0 48 30" width="48" height="30" aria-hidden="true" className="curve-mini">
      <line x1="3" x2="45" y1="15" y2="15" className="mid" />
      {id ? <path d={curvePath(presetCurve(id), 48, 30, 3)} /> : <path d="M10 8 L38 22 M38 8 L10 22" className="none" />}
    </svg>
  );
}

function CurveSpeed({ c, t }: { c: Clip; t: number }) {
  const cur = c.speedCurve;
  const pick = (id: CurveId | null) => edit((d) => void setSpeedCurve(d, c.id, id ? presetCurve(id) : null));
  return (
    <>
      <div className="curve-grid" role="listbox" aria-label="Speed curves">
        <button type="button" role="option" aria-selected={!cur} className={'curve-tile' + (!cur ? ' on' : '')} aria-label="Speed curve: None" onClick={() => pick(null)}>
          <MiniCurve id={null} />
          <span>None</span>
        </button>
        {CURVES.map((p) => (
          <button
            key={p.id}
            type="button"
            role="option"
            aria-selected={cur?.id === p.id}
            className={'curve-tile' + (cur?.id === p.id ? ' on' : '')}
            aria-label={`Speed curve: ${p.name}`}
            title={p.hint}
            onClick={() => pick(p.id)}
          >
            <MiniCurve id={p.id} />
            <span>{p.name}</span>
          </button>
        ))}
      </div>
      {cur ? <CurveEditor c={c} curve={cur} t={t} /> : <p className="kf-hint">Pick a curve to speed parts of the clip up and slow others down. You can then drag its points.</p>}
    </>
  );
}

function CurveEditor({ c, curve, t }: { c: Clip; curve: SpeedCurve; t: number }) {
  const svg = useRef<SVGSVGElement>(null);
  const [sel, setSel] = useState<number | null>(null);
  const drag = useRef<{ i: number; base: SpeedPoint[] } | null>(null);
  useEffect(() => setSel(null), [c.id, curve.id]);
  const pts = curve.points;
  const local = (t - c.start) / c.duration;
  const inClip = local >= 0 && local <= 1;
  const toLocal = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const apply = (points: SpeedPoint[]) => (d: Parameters<typeof setSpeedCurve>[0]) => setSpeedCurve(d, c.id, { id: curve.id, points });
  /** Moves point i of `base` to (x, speed), keeping it between its neighbours; the ends stay at the ends. */
  const moved = (base: SpeedPoint[], i: number, x: number, s: number): SpeedPoint[] => {
    const out = base.map((q) => ({ ...q }));
    const lo = i === 0 ? 0 : base[i - 1]!.x + 0.02;
    const hi = i === base.length - 1 ? 1 : base[i + 1]!.x - 0.02;
    out[i] = { x: i === 0 ? 0 : i === base.length - 1 ? 1 : Math.min(hi, Math.max(lo, x)), y: Math.round(clampCurveSpeed(s) * 100) / 100 };
    return out;
  };
  const seekTo = (x: number) => player.seek(c.start + Math.min(0.9999, Math.max(0, x)) * c.duration);

  const onPointDown = (e: React.PointerEvent, i: number) => {
    e.stopPropagation();
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    setSel(i);
    drag.current = { i, base: pts.map((q) => ({ ...q })) };
    beginGesture();
  };
  const onMove = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g) return;
    const p = toLocal(e);
    gestureUpdate(apply(moved(g.base, g.i, sx(p.x), sy(p.y))));
  };
  const onUp = () => {
    if (!drag.current) return;
    const i = drag.current.i;
    drag.current = null;
    endGesture();
    seekTo(pts[i]?.x ?? 0);
  };
  const onBgDown = (e: React.PointerEvent) => {
    if (drag.current) return;
    setSel(null);
    seekTo(sx(toLocal(e).x));
  };

  const addPoint = () => {
    if (!inClip) return;
    const x = Math.min(0.98, Math.max(0.02, local));
    if (pts.some((q) => Math.abs(q.x - x) < 0.03)) return;
    const next = cleanPoints([...pts, { x, y: Math.round(curveSpeedAt(curve, x) * 100) / 100 }]);
    edit(apply(next));
    setSel(next.findIndex((q) => Math.abs(q.x - x) < 1e-9));
  };
  const near = pts.findIndex((q, i) => i > 0 && i < pts.length - 1 && Math.abs(q.x - local) < 0.03);
  const target = sel !== null && sel > 0 && sel < pts.length - 1 ? sel : near;
  const delPoint = () => {
    if (target < 0 || pts.length <= 2) return;
    edit(apply(pts.filter((_, i) => i !== target)));
    setSel(null);
  };
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const k = e.key;
    if (k === 'Delete' || k === 'Backspace') {
      if (i > 0 && i < pts.length - 1) {
        e.preventDefault();
        e.stopPropagation();
        edit(apply(pts.filter((_, j) => j !== i)));
        setSel(null);
      }
      return;
    }
    const f = k === 'ArrowUp' ? 1.05 : k === 'ArrowDown' ? 1 / 1.05 : 0;
    const dx = k === 'ArrowRight' ? 0.01 : k === 'ArrowLeft' ? -0.01 : 0;
    if (!f && !dx) return;
    e.preventDefault();
    e.stopPropagation();
    edit(apply(moved(pts, i, pts[i]!.x + dx, pts[i]!.y * (f || 1))));
  };

  const atPlayhead = inClip ? speedAt(c, t) : null;
  return (
    <div className="curve-editor">
      <div className="curve-head">
        <span>{curve.id === 'velocity' ? 'Velocity' : (curveById(curve.id)?.name ?? 'Custom')}</span>
        <button className="reset" onClick={() => edit(apply(presetCurve(curve.id).points))}>
          Reset
        </button>
      </div>
      <svg
        ref={svg}
        className="curve-svg"
        viewBox={`0 0 ${W} ${H}`}
        data-testid="curve-editor"
        onPointerDown={onBgDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        role="group"
        aria-label="Speed curve editor"
      >
        {[10, 5, 2, 1, 0.5, 0.2, 0.1].map((s) => (
          <g key={s} className={'grid' + (s === 1 ? ' one' : '')}>
            <line x1={PAD} x2={W - PAD} y1={ly(s)} y2={ly(s)} />
            {(s === 10 || s === 1 || s === 0.1) && (
              <text x={W - PAD - 2} y={ly(s) + (s === 10 ? 10 : -3)} textAnchor="end">
                {s}×
              </text>
            )}
          </g>
        ))}
        <path className="curve-line" d={pathFor(curve)} />
        {inClip && <line className="curve-playhead" x1={lx(local)} x2={lx(local)} y1={2} y2={H - 2} />}
        {pts.map((q, i) => (
          <circle
            key={i}
            cx={lx(q.x)}
            cy={ly(q.y)}
            r={sel === i ? 6.5 : 5.5}
            className={'curve-pt' + (sel === i ? ' on' : '')}
            data-testid={`curve-pt-${i}`}
            tabIndex={0}
            role="slider"
            aria-label={`Point ${i + 1}`}
            aria-valuemin={CURVE_MIN}
            aria-valuemax={CURVE_MAX}
            aria-valuenow={q.y}
            aria-valuetext={`${speedLabel(q.y)} at ${Math.round(q.x * 100)}% of the clip`}
            onPointerDown={(e) => onPointDown(e, i)}
            onFocus={() => setSel(i)}
            onKeyDown={(e) => onKey(e, i)}
          />
        ))}
      </svg>
      <div className="curve-tools">
        <span className="muted" data-testid="speed-at-playhead">
          {atPlayhead !== null ? `${speedLabel(Math.round(atPlayhead * 100) / 100)} at the playhead` : 'Move the playhead onto the clip'}
        </span>
        <button className="btn small" disabled={!inClip || pts.some((q) => Math.abs(q.x - local) < 0.03)} onClick={addPoint}>
          Add point
        </button>
        <button className="btn small" disabled={target < 0} onClick={delPoint}>
          Delete point
        </button>
      </div>
      <p className="kf-hint">Drag a point up to speed up or down to slow down. Points can also be moved with the arrow keys.</p>
    </div>
  );
}

function pathFor(c: SpeedCurve): string {
  const n = 120;
  let d = '';
  for (let i = 0; i <= n; i++) {
    const x = i / n;
    d += (i ? ' L' : 'M') + lx(x).toFixed(1) + ' ' + ly(curveSpeedAt(c, x)).toFixed(1);
  }
  return d;
}

/** A small picture of a velocity style over four beats. */
function MiniVelocity({ style }: { style: VelocityStyle }) {
  const pts = velocityPoints([0.2, 0.4, 0.6, 0.8], 4, { style, strength: 80, every: 1 });
  return (
    <svg viewBox="0 0 48 30" width="48" height="30" aria-hidden="true" className="curve-mini">
      <line x1="3" x2="45" y1="15" y2="15" className="mid" />
      <path d={curvePath({ id: 'velocity', points: pts }, 48, 30, 3)} />
    </svg>
  );
}

/** Settings remembered between clips, so the next clip gets the same feel. */
let lastVelocity: ClipVelocity = { ...DEFAULT_VELOCITY, source: null, bpm: 120 };

/**
 * The Velocity tab: the clip rushes and slows in time with the music's beats. It keeps its place and length on
 * the timeline, so the beats still land where they are.
 */
function VelocitySpeed({ c }: { c: Clip }) {
  const project = useEditor((s) => s.project);
  const music = useMemo(() => musicClips(project).filter((m) => m.id !== c.id), [project, c.id]);
  const on = hasVelocity(c);
  const saved = c.velocity;
  const [v, setV] = useState<ClipVelocity>(() => {
    if (saved) return { ...saved, bpm: saved.bpm ?? lastVelocity.bpm };
    const src = lastVelocity.source && music.some((m) => m.id === lastVelocity.source) ? lastVelocity.source : (music[0]?.id ?? null);
    return { ...lastVelocity, source: src };
  });
  useEffect(() => {
    if (saved) setV({ ...saved, bpm: saved.bpm ?? lastVelocity.bpm });
  }, [c.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const source = v.source && music.some((m) => m.id === v.source) ? v.source : null;
  const b = useMemo(() => velocityBeats(project, c, source, v.bpm ?? 120), [project, c, source, v.bpm]);
  const count = b.beats ? velocityMarks(c.start, c.duration, b.beats, v.every).length : 0;
  const change = (patch: Partial<ClipVelocity>, apply = on) => {
    const next = { ...v, source, ...patch };
    setV(next);
    lastVelocity = next;
    if (apply) applyVelocity(c.id, next);
  };
  return (
    <div className="velocity" data-testid="velocity">
      <div className="curve-grid velocity-grid" role="listbox" aria-label="Velocity styles">
        {VELOCITY_STYLES.map((s) => (
          <button
            key={s.id}
            type="button"
            role="option"
            aria-selected={on && v.style === s.id}
            className={'curve-tile' + (on && v.style === s.id ? ' on' : '')}
            aria-label={`Velocity: ${s.name}`}
            title={s.hint}
            onClick={() => change({ style: s.id }, true)}
          >
            <MiniVelocity style={s.id} />
            <span>{s.name}</span>
          </button>
        ))}
      </div>
      <label className="field">
        <span>Follow</span>
        <select
          aria-label="Beats to follow"
          value={source ?? 'tempo'}
          onChange={(e) => change({ source: e.target.value === 'tempo' ? null : e.target.value })}
        >
          {music.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
          <option value="tempo">A steady tempo</option>
        </select>
      </label>
      {source === null && (
        <label className="field">
          <span>Tempo</span>
          <span className="velocity-bpm">
            <input
              type="number"
              aria-label="Beats a minute"
              min={30}
              max={300}
              step={1}
              value={v.bpm ?? 120}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                if (n >= 30 && n <= 300) change({ bpm: n });
              }}
            />
            <span className="muted">beats a minute</span>
          </span>
        </label>
      )}
      <div className="field">
        <span>Use</span>
        <div className="seg" role="group" aria-label="Which beats">
          {([1, 2, 4] as const).map((n) => (
            <button key={n} type="button" className={v.every === n ? 'on' : ''} aria-pressed={v.every === n} onClick={() => change({ every: n })}>
              {n === 1 ? 'Every beat' : n === 2 ? 'Every 2nd' : 'Every 4th'}
            </button>
          ))}
        </div>
      </div>
      <PlainSlider label="Strength" value={v.strength} min={10} max={100} step={5} show={(x) => `${x}`} set={(x) => change({ strength: x })} />
      <p className="kf-hint" data-testid="velocity-info">
        {b.beats
          ? count
            ? `${count} ${count === 1 ? 'beat' : 'beats'} in this clip${b.found === 'sound' ? ', found in the music' : ''}. The clip keeps its length; the fast parts show more of the video.`
            : 'No beats fall inside this clip. Move it under the music, or use a steady tempo.'
          : b.why === 'loading'
            ? 'The music is still loading.'
            : music.length
              ? 'No beats were found in that music. Try a steady tempo.'
              : 'Add music to follow its beats, or use a steady tempo.'}
      </p>
      {on && <p className="kf-hint">For a zoom, shake or flash on the same beats, use On the beat in the Animation tab.</p>}
      <div className="velocity-actions">
        {on ? (
          <button className="btn" data-testid="velocity-remove" onClick={() => removeVelocity(c.id)}>
            Remove velocity
          </button>
        ) : (
          <button className="btn primary" data-testid="velocity-apply" disabled={!count} onClick={() => change({}, true)}>
            Apply velocity
          </button>
        )}
      </div>
    </div>
  );
}
