import { useEffect, useRef, useState } from 'react';
import {
  CURVE_PRESETS,
  bezierOf,
  clampBezier,
  curveLabel,
  curvePoints,
  easeKey,
  getAnimated,
  keyIndexAt,
  presetOf,
  setAllEase,
  setAnimated,
  setKeyCurve,
  setKeyEase,
  type AnimatedProp,
  type Bezier,
  type Clip,
  type CurvePreset,
  type Keyframe,
} from '@clipora/core';
import { edit, useEditor } from '../state/editor';
import { keyTime } from '../state/keys';
import { withClip } from './kf';

type KeyCurve = Pick<Keyframe, 'ease' | 'curve'>;

/** The key under the playhead for the first of these properties that has one. */
function keyAt(c: Clip, props: AnimatedProp[], kt: number): Keyframe | undefined {
  for (const p of props) {
    const a = getAnimated(c, p);
    const i = keyIndexAt(a, kt);
    if (i >= 0) return a.keys![i];
  }
  return undefined;
}

/** True when the key is the last one, so its curve has no move after it to shape. */
function isLastKey(c: Clip, props: AnimatedProp[], kt: number): boolean {
  return props.every((p) => {
    const keys = getAnimated(c, p).keys ?? [];
    return !keys.some((k) => k.t > kt + 1 / 120);
  });
}

const path = (k: KeyCurve, sx: (x: number) => number, sy: (y: number) => number, n = 48) =>
  curvePoints(k, n)
    .map(([x, y], i) => `${i ? 'L' : 'M'}${sx(x).toFixed(1)} ${sy(y).toFixed(1)}`)
    .join(' ');

/** A small drawing of a curve, for the preset tiles and the Curve button. */
export function CurveThumb({ k, size = 30 }: { k: KeyCurve; size?: number }) {
  const pad = size * 0.16;
  const sx = (x: number) => pad + x * (size - 2 * pad);
  // 0 and 1 sit inside the box with room for an overshoot above and a pull-back below.
  const sy = (y: number) => size - pad - (y + 0.35) * ((size - 2 * pad) / 1.7);
  const d = k.ease === 'hold' ? `M${sx(0)} ${sy(0)} H${sx(1)} V${sy(1)}` : path(k, sx, sy, 32);
  return (
    <svg className="curve-thumb" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <path d={`M${sx(0)} ${sy(0)} L${sx(1)} ${sy(1)}`} className="curve-thumb-base" />
      <path d={d} className="curve-thumb-line" />
    </svg>
  );
}

// The graph: x from 0 to 1 across, y from -0.7 to 1.7 up, so handles can pull back or overshoot.
const GW = 260;
const GH = 220;
const X0 = 30;
const X1 = GW - 20;
const Y_LO = -0.7;
const Y_HI = 1.7;
// The drawing reaches a little past the handles' limits so a handle at the limit is still whole.
const V_LO = Y_LO - 0.1;
const V_HI = Y_HI + 0.1;
const gx = (x: number) => X0 + x * (X1 - X0);
const gy = (y: number) => GH - ((y - V_LO) / (V_HI - V_LO)) * GH;
const fromG = (px: number, py: number): [number, number] => [(px - X0) / (X1 - X0), V_LO + ((GH - py) / GH) * (V_HI - V_LO)];

const presetCurve = (k: KeyCurve): Bezier => bezierOf(k) ?? presetOf(k)?.curve ?? [0, 0, 1, 1];

/**
 * The curve picker for the key under the playhead: a Curve button showing its shape, which opens presets, a graph
 * with two handles to drag, the four numbers, a moving preview, and a way to use the curve on every keyframe here.
 */
export function KeyCurveField({ c, t, props }: { c: Clip; t: number; props: AnimatedProp[] }) {
  const fps = useEditor((s) => s.project.fps);
  const [open, setOpen] = useState(false);
  const kt = keyTime(c, t, fps);
  const key = kt === null ? undefined : keyAt(c, props, kt);
  if (kt === null || !key) return null;
  const last = isLastKey(c, props, kt);
  return (
    <div className="kf-curve">
      <div className="field kf-ease">
        <span>Curve</span>
        <button
          type="button"
          className={'kf-curve-btn' + (open ? ' on' : '')}
          aria-expanded={open}
          aria-label={`Curve: ${curveLabel(key)}`}
          title="How the motion leaves this keyframe"
          onClick={() => setOpen((o) => !o)}
        >
          <CurveThumb k={key} size={22} />
          <span>{curveLabel(key)}</span>
        </button>
      </div>
      {open && <CurveEditor c={c} kt={kt} props={props} k={key} last={last} />}
    </div>
  );
}

function CurveEditor({ c, kt, props, k, last }: { c: Clip; kt: number; props: AnimatedProp[]; k: Keyframe; last: boolean }) {
  // While a handle is dragged, the curve lives here; it is saved as one step when the handle is let go.
  const [drag, setDrag] = useState<{ handle: 0 | 1; curve: Bezier } | null>(null);
  const shown: KeyCurve = drag ? { ease: 'custom', curve: drag.curve } : k;
  const b = drag ? drag.curve : presetCurve(k);
  const svg = useRef<SVGSVGElement>(null);
  const active = presetOf(shown);

  const applyPreset = (p: CurvePreset) =>
    edit(
      withClip(c.id, (cc) => {
        for (const pr of props) {
          const a = getAnimated(cc, pr);
          setAnimated(cc, pr, p.ease ? setKeyEase(a, kt, p.ease) : setKeyCurve(a, kt, p.curve));
        }
      }),
    );
  const applyCurve = (curve: readonly number[]) =>
    edit(
      withClip(c.id, (cc) => {
        for (const pr of props) setAnimated(cc, pr, setKeyCurve(getAnimated(cc, pr), kt, curve));
      }),
    );
  const applyAll = () =>
    edit(
      withClip(c.id, (cc) => {
        for (const pr of props) {
          const a = getAnimated(cc, pr);
          if (!a.keys?.length) continue;
          setAnimated(cc, pr, k.ease === 'custom' ? setAllEase(a, 'custom', k.curve) : setAllEase(a, k.ease));
        }
      }),
    );

  const point = (e: React.PointerEvent): [number, number] => {
    const r = svg.current!.getBoundingClientRect();
    return fromG(((e.clientX - r.left) / r.width) * GW, ((e.clientY - r.top) / r.height) * GH);
  };
  const onDown = (handle: 0 | 1) => (e: React.PointerEvent) => {
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    setDrag({ handle, curve: [...b] as Bezier });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const [x, y] = point(e);
    const next = [...drag.curve] as Bezier;
    next[drag.handle * 2] = x;
    next[drag.handle * 2 + 1] = Math.min(Y_HI, Math.max(Y_LO, y));
    setDrag({ ...drag, curve: clampBezier(next) });
  };
  const onUp = () => {
    if (!drag) return;
    applyCurve(drag.curve);
    setDrag(null);
  };
  const nudge = (handle: 0 | 1) => (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    const m = d[e.key];
    if (!m) return;
    // Keep the arrows from also moving the playhead, which would leave this keyframe.
    e.preventDefault();
    e.stopPropagation();
    const next = [...b] as Bezier;
    next[handle * 2] += m[0];
    next[handle * 2 + 1] += m[1];
    applyCurve(next);
  };

  const h1: [number, number] = [b[0], b[1]];
  const h2: [number, number] = [b[2], b[3]];
  const lineD = shown.ease === 'hold' ? `M${gx(0)} ${gy(0)} H${gx(1)} V${gy(1)}` : path(shown, gx, gy, 64);
  const editable = shown.ease !== 'hold';

  return (
    <div className="curve-editor" data-testid="curve-editor">
      <div className="curve-presets" role="group" aria-label="Curve presets">
        {CURVE_PRESETS.map((p) => {
          const pk: KeyCurve = p.ease ? { ease: p.ease } : { ease: 'custom', curve: p.curve };
          const on = active?.id === p.id;
          return (
            <button key={p.id} type="button" className={'curve-preset' + (on ? ' on' : '')} aria-pressed={on} title={p.label} onClick={() => applyPreset(p)}>
              <CurveThumb k={pk} size={34} />
              <span>{p.label}</span>
            </button>
          );
        })}
      </div>
      <svg
        ref={svg}
        className="curve-graph"
        viewBox={`0 0 ${GW} ${GH}`}
        role="img"
        aria-label={`Curve graph: ${curveLabel(shown)}`}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <rect x={gx(0)} y={gy(1)} width={gx(1) - gx(0)} height={gy(0) - gy(1)} className="curve-box" />
        {[0.25, 0.5, 0.75].map((v) => (
          <g key={v}>
            <line x1={gx(v)} x2={gx(v)} y1={gy(1)} y2={gy(0)} className="curve-grid" />
            <line x1={gx(0)} x2={gx(1)} y1={gy(v)} y2={gy(v)} className="curve-grid" />
          </g>
        ))}
        <text x={gx(0) - 6} y={gy(1) + 4} className="curve-axis" textAnchor="end">
          End
        </text>
        <text x={gx(0) - 6} y={gy(0) + 4} className="curve-axis" textAnchor="end">
          Start
        </text>
        <text x={(gx(0) + gx(1)) / 2} y={GH - 6} className="curve-axis" textAnchor="middle">
          Time
        </text>
        <path d={lineD} className="curve-line" data-testid="curve-line" />
        {editable && (
          <>
            <line x1={gx(0)} y1={gy(0)} x2={gx(h1[0])} y2={gy(h1[1])} className="curve-arm" />
            <line x1={gx(1)} y1={gy(1)} x2={gx(h2[0])} y2={gy(h2[1])} className="curve-arm" />
            {[h1, h2].map((h, i) => (
              <circle
                key={i}
                cx={gx(h[0])}
                cy={gy(h[1])}
                r={7}
                className={'curve-handle' + (drag?.handle === i ? ' on' : '')}
                role="slider"
                tabIndex={0}
                aria-label={i === 0 ? 'Handle leaving the keyframe' : 'Handle arriving at the next keyframe'}
                aria-valuetext={`time ${Math.round(h[0] * 100)}%, change ${Math.round(h[1] * 100)}%`}
                data-handle={i}
                onPointerDown={onDown(i as 0 | 1)}
                onKeyDown={nudge(i as 0 | 1)}
              />
            ))}
          </>
        )}
      </svg>
      <CurvePreview k={shown} />
      {editable && (
        <div className="curve-numbers">
          {(['Out time', 'Out change', 'In time', 'In change'] as const).map((label, i) => (
            <CurveNumber key={label} label={label} value={b[i]!} min={i % 2 ? Y_LO * 100 : 0} max={i % 2 ? Y_HI * 100 : 100} onCommit={(v) => applyCurve(b.map((x, j) => (j === i ? v : x)))} />
          ))}
        </div>
      )}
      {last && <p className="kf-hint">This is the last keyframe, so its curve has nothing to shape. Pick the curve on the keyframe before.</p>}
      <div className="curve-actions">
        <button type="button" className="btn small" onClick={applyAll}>
          Use on every keyframe here
        </button>
      </div>
    </div>
  );
}

function CurveNumber({ label, value, min, max, onCommit }: { label: string; value: number; min: number; max: number; onCommit: (v: number) => void }) {
  const shown = Math.round(value * 100);
  const [text, setText] = useState(String(shown));
  useEffect(() => setText(String(shown)), [shown]);
  const commit = () => {
    const n = Number(text);
    if (!Number.isFinite(n)) return setText(String(shown));
    const v = Math.min(max, Math.max(min, n));
    if (v !== shown) onCommit(v / 100);
    else setText(String(shown));
  };
  return (
    <label className="curve-num">
      <span>{label}</span>
      <span className="curve-num-row">
      <input
        className="input"
        inputMode="numeric"
        aria-label={label}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
      />
      <em>%</em>
      </span>
    </label>
  );
}

/** A dot that travels with the curve beside one that moves evenly, so the difference in pace is easy to see. */
function CurvePreview({ k }: { k: KeyCurve }) {
  const dot = useRef<HTMLSpanElement>(null);
  const even = useRef<HTMLSpanElement>(null);
  const kRef = useRef(k);
  kRef.current = k;
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const cycle = ((now - t0) / 1000) % 1.8;
      const x = Math.min(1, cycle / 1.4);
      const y = x >= 1 ? 1 : easeKey(kRef.current, x);
      // The track runs from 10% to 90%, leaving room each side for a move that overshoots or pulls back.
      const at = (v: number) => (10 + Math.min(1.12, Math.max(-0.12, v)) * 80).toFixed(2);
      if (dot.current) dot.current.style.left = `calc(${at(y)}% - 6px)`;
      if (even.current) even.current.style.left = `calc(${at(x)}% - 4px)`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="curve-preview" aria-hidden="true">
      <span className="curve-preview-even" ref={even} />
      <span className="curve-preview-dot" ref={dot} />
    </div>
  );
}
