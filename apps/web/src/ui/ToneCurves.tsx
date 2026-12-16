import { useEffect, useRef, useState } from 'react';
import {
  CURVE_CHANNELS,
  CURVE_SHAPES,
  addCurvePoint,
  curveOf,
  curveTable,
  hasCurves,
  isIdentityCurve,
  moveCurvePoint,
  removeCurvePoint,
  resetCurves,
  setCurve,
  type Clip,
  type CurveChannel,
  type CurvePoint,
} from '@clipora/core';
import { edit } from '../state/editor';
import { withClip } from './kf';

const GW = 240;
const GH = 240;
const PAD = 8;
const gx = (x: number) => PAD + x * (GW - 2 * PAD);
const gy = (y: number) => GH - PAD - y * (GH - 2 * PAD);
const fromG = (px: number, py: number): CurvePoint => [(px - PAD) / (GW - 2 * PAD), (GH - PAD - py) / (GH - 2 * PAD)];
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

let lastChannel: CurveChannel = 'master';

/** The Adjust tab's Curves section: a luminance curve and one for each of red, green and blue. */
export function CurvesSection({ c }: { c: Clip }) {
  const [ch, setCh] = useState<CurveChannel>(lastChannel);
  const [sel, setSel] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ points: CurvePoint[]; index: number } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const stored = curveOf(c, ch);
  const pts = drag?.points ?? stored;
  const info = CURVE_CHANNELS.find((x) => x.id === ch)!;
  useEffect(() => setSel(null), [ch, c.id]);
  const selIdx = sel !== null && sel < pts.length ? sel : null;

  const commit = (next: CurvePoint[]) => edit((d) => withClip(c.id, (cc) => setCurve(cc, ch, next))(d));
  const pick = (id: CurveChannel) => {
    lastChannel = id;
    setCh(id);
  };
  const at = (e: React.PointerEvent | React.MouseEvent): CurvePoint => {
    const r = svg.current!.getBoundingClientRect();
    const [x, y] = fromG(((e.clientX - r.left) / r.width) * GW, ((e.clientY - r.top) / r.height) * GH);
    return [clamp01(x), clamp01(y)];
  };
  const onBgDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const [x, y] = at(e);
    const added = addCurvePoint(stored, x, y);
    if (!added) return;
    e.preventDefault();
    svg.current!.setPointerCapture(e.pointerId);
    setDrag(added);
    setSel(added.index);
  };
  const onPointDown = (i: number) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    svg.current!.setPointerCapture(e.pointerId);
    setDrag({ points: stored.map((p) => [...p] as CurvePoint), index: i });
    setSel(i);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const [x, y] = at(e);
    setDrag({ ...drag, points: moveCurvePoint(drag.points, drag.index, x, y) });
  };
  const onUp = () => {
    if (!drag) return;
    commit(drag.points);
    setDrag(null);
  };
  const remove = (i: number) => {
    if (pts.length <= 2) return;
    commit(removeCurvePoint(pts, i));
    setSel(null);
  };
  // The graph holds the pointer while a point is dragged, so a double-click arrives here: remove the point under it.
  const onDouble = (e: React.MouseEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * GW;
    const py = ((e.clientY - r.top) / r.height) * GH;
    let best = -1;
    let bestD = 10;
    stored.forEach((p, i) => {
      const d = Math.hypot(gx(p[0]) - px, gy(p[1]) - py);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best >= 0) remove(best);
  };
  const onKey = (i: number) => (e: React.KeyboardEvent) => {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      remove(i);
      return;
    }
    const step = e.shiftKey ? 0.05 : 0.01;
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    const m = d[e.key];
    if (!m) return;
    e.preventDefault();
    e.stopPropagation();
    const p = pts[i]!;
    commit(moveCurvePoint(pts, i, p[0] + m[0], p[1] + m[1]));
  };

  const table = curveTable(pts, 97);
  const line = table.map((y, i) => `${i ? 'L' : 'M'}${gx(i / 96).toFixed(1)} ${gy(y).toFixed(1)}`).join(' ');
  const selPt = selIdx !== null ? pts[selIdx]! : null;

  return (
    <div className="insp-section grade-section curves-section" data-testid="curves-section">
      <h4>Curves</h4>
      <div className="curve-chans" role="radiogroup" aria-label="Curve channel">
        {CURVE_CHANNELS.map((x) => (
          <button
            key={x.id}
            type="button"
            role="radio"
            aria-checked={x.id === ch}
            aria-label={x.label + (hasCurves(c, x.id) ? ', changed' : '')}
            title={x.label}
            className={'curve-chan' + (x.id === ch ? ' on' : '') + (hasCurves(c, x.id) ? ' edited' : '')}
            style={{ ['--dot' as string]: x.swatch }}
            onClick={() => pick(x.id)}
          >
            <i aria-hidden="true" />
            {x.label}
          </button>
        ))}
      </div>
      <svg
        ref={svg}
        className={'tone-graph chan-' + ch}
        viewBox={`0 0 ${GW} ${GH}`}
        role="group"
        aria-label={`${info.label} curve. Click to add a point, drag a point to move it, double-click a point to remove it.`}
        data-testid="tone-graph"
        onPointerDown={onBgDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={onDouble}
      >
        <rect x={gx(0)} y={gy(1)} width={gx(1) - gx(0)} height={gy(0) - gy(1)} className="tone-box" />
        {[0.25, 0.5, 0.75].map((v) => (
          <g key={v}>
            <line x1={gx(v)} x2={gx(v)} y1={gy(1)} y2={gy(0)} className="tone-grid" />
            <line x1={gx(0)} x2={gx(1)} y1={gy(v)} y2={gy(v)} className="tone-grid" />
          </g>
        ))}
        <line x1={gx(0)} y1={gy(0)} x2={gx(1)} y2={gy(1)} className="tone-diag" />
        <path d={line} className="tone-line" style={{ stroke: info.swatch }} data-testid="tone-line" />
        {pts.map((p, i) => (
          <circle
            key={i}
            cx={gx(p[0])}
            cy={gy(p[1])}
            r={6}
            className={'tone-point' + (i === selIdx ? ' on' : '')}
            role="slider"
            tabIndex={0}
            aria-label={`Point ${i + 1} of ${pts.length}`}
            aria-valuetext={`input ${Math.round(p[0] * 255)}, output ${Math.round(p[1] * 255)}`}
            data-point={i}
            onPointerDown={onPointDown(i)}
            onFocus={() => setSel(i)}
            onKeyDown={onKey(i)}
          />
        ))}
      </svg>
      <div className="tone-numbers">
        <ToneNumber label="Input" value={selPt ? selPt[0] : null} onCommit={(v) => selIdx !== null && commit(moveCurvePoint(pts, selIdx, v, pts[selIdx]![1]))} />
        <ToneNumber label="Output" value={selPt ? selPt[1] : null} onCommit={(v) => selIdx !== null && commit(moveCurvePoint(pts, selIdx, pts[selIdx]![0], v))} />
        <button type="button" className="btn small" disabled={selIdx === null || pts.length <= 2} onClick={() => selIdx !== null && remove(selIdx)}>
          Remove point
        </button>
      </div>
      <div className="tone-shapes" role="group" aria-label="Curve shapes">
        {CURVE_SHAPES.map((s) => (
          <button key={s.id} type="button" className="tone-shape" title={s.label} onClick={() => commit(s.points)}>
            <ShapeThumb points={s.points} />
            <span>{s.label}</span>
          </button>
        ))}
      </div>
      <div className="tr-actions">
        <button className="btn" disabled={isIdentityCurve(stored)} onClick={() => edit((d) => withClip(c.id, (cc) => resetCurves(cc, ch))(d))}>
          Reset {info.label.toLowerCase()}
        </button>
        <button className="btn" disabled={!hasCurves(c)} onClick={() => edit((d) => withClip(c.id, (cc) => resetCurves(cc))(d))}>
          Reset all curves
        </button>
      </div>
    </div>
  );
}

function ShapeThumb({ points }: { points: CurvePoint[] }) {
  const t = curveTable(points, 25);
  const d = t.map((y, i) => `${i ? 'L' : 'M'}${(2 + (i / 24) * 26).toFixed(1)} ${(28 - y * 26).toFixed(1)}`).join(' ');
  return (
    <svg viewBox="0 0 30 30" width="30" height="30" aria-hidden="true">
      <rect x="2" y="2" width="26" height="26" rx="3" className="tone-thumb-box" />
      <path d={d} className="tone-thumb-line" />
    </svg>
  );
}

/** A 0 to 255 number box for the selected point. */
function ToneNumber({ label, value, onCommit }: { label: string; value: number | null; onCommit: (v: number) => void }) {
  const shown = value === null ? '' : String(Math.round(value * 255));
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  return (
    <label className="tone-num">
      <span>{label}</span>
      <input
        className="input"
        inputMode="numeric"
        aria-label={`Point ${label.toLowerCase()}`}
        value={text}
        disabled={value === null}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const n = Number(text);
          if (!Number.isFinite(n) || text.trim() === '') return setText(shown);
          const v = Math.max(0, Math.min(255, Math.round(n)));
          if (String(v) !== shown) onCommit(v / 255);
          else setText(shown);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setText(shown);
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
    </label>
  );
}
