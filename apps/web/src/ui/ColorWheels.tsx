import { useRef } from 'react';
import { WHEELS, clampWheelPoint, hasWheels, isNeutralWheel, resetWheels, setWheel, type Clip, type Project, type Wheel, type WheelId } from '@clipora/core';
import { beginGesture, edit, endGesture, gestureUpdate } from '../state/editor';
import { withClip } from './kf';
import { SliderField } from './controls';

const NEUTRAL: Wheel = { x: 0, y: 0, l: 0 };
const HUES = ['red', 'yellow', 'green', 'cyan', 'blue', 'magenta'];

/** The colour a wheel point leans toward, in words, for screen readers and the tooltip. */
export function wheelWords(w: Wheel): string {
  const sat = Math.min(1, Math.hypot(w.x, w.y));
  if (sat < 0.01) return 'no colour';
  const hue = ((Math.atan2(w.y, w.x) / (2 * Math.PI)) % 1 + 1) % 1;
  return `toward ${HUES[Math.round(hue * 6) % 6]}, ${Math.round(sat * 100)}%`;
}

/** The Adjust tab's colour wheels: lift, gamma, gain and offset, each with a colour point and a brightness slider. */
export function WheelsSection({ c }: { c: Clip }) {
  return (
    <div className="insp-section grade-section wheels-section" data-testid="wheels-section">
      <h4>Colour wheels</h4>
      <div className="wheels-grid">
        {WHEELS.map((w) => (
          <OneWheel key={w.id} c={c} id={w.id} label={w.label} hint={w.hint} />
        ))}
      </div>
      <div className="tr-actions">
        <button className="btn" disabled={!hasWheels(c)} onClick={() => edit((d) => withClip(c.id, (cc) => resetWheels(cc))(d))}>
          Reset all wheels
        </button>
      </div>
    </div>
  );
}

function OneWheel({ c, id, label, hint }: { c: Clip; id: WheelId; label: string; hint: string }) {
  const disc = useRef<HTMLDivElement>(null);
  const w = c.wheels?.[id] ?? NEUTRAL;
  const put = (d: Project, next: Partial<Wheel>) =>
    withClip(c.id, (cc) => setWheel(cc, id, { ...(cc.wheels?.[id] ?? NEUTRAL), ...next }))(d);

  const pointAt = (e: React.PointerEvent): [number, number] => {
    const r = disc.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 2 - 1;
    const y = 1 - ((e.clientY - r.top) / r.height) * 2;
    // a small dead zone in the middle makes it easy to drag back to no colour
    const [cx, cy] = clampWheelPoint(x, y);
    return Math.hypot(cx, cy) < 0.04 ? [0, 0] : [cx, cy];
  };
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    disc.current!.setPointerCapture(e.pointerId);
    beginGesture();
    const [x, y] = pointAt(e);
    gestureUpdate((d) => put(d, { x, y }));
  };
  const onMove = (e: React.PointerEvent) => {
    if (!disc.current!.hasPointerCapture(e.pointerId)) return;
    const [x, y] = pointAt(e);
    gestureUpdate((d) => put(d, { x, y }));
  };
  const onUp = (e: React.PointerEvent) => {
    if (disc.current!.hasPointerCapture(e.pointerId)) disc.current!.releasePointerCapture(e.pointerId);
    endGesture();
  };
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const m: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (e.key === 'Delete' || e.key === 'Backspace' || e.key === 'Home') {
      e.preventDefault();
      e.stopPropagation();
      edit((d) => put(d, { x: 0, y: 0 }));
      return;
    }
    const d = m[e.key];
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    edit((p) => put(p, { x: w.x + d[0], y: w.y + d[1] }));
  };

  const words = wheelWords(w);
  return (
    <div className={'wheel' + (isNeutralWheel(c.wheels?.[id]) ? '' : ' edited')} data-wheel={id}>
      <div className="wheel-head">
        <strong>{label}</strong>
        <span className="muted">{hint}</span>
        <button
          type="button"
          className="icon-btn wheel-reset"
          aria-label={`Reset ${label.toLowerCase()}`}
          title={`Reset ${label.toLowerCase()}`}
          disabled={isNeutralWheel(c.wheels?.[id])}
          onClick={() => edit((d) => withClip(c.id, (cc) => resetWheels(cc, id))(d))}
        >
          ↺
        </button>
      </div>
      <div
        ref={disc}
        className="wheel-disc"
        title={`${label}: drag to tint the ${hint.toLowerCase()}, double-click to clear`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={() => edit((d) => put(d, { x: 0, y: 0 }))}
      >
        <i className="wheel-cross" aria-hidden="true" />
        <span
          className="wheel-puck"
          role="slider"
          tabIndex={0}
          aria-label={`${label} colour`}
          aria-valuetext={words}
          data-x={w.x.toFixed(3)}
          data-y={w.y.toFixed(3)}
          style={{ left: `${50 + w.x * 50}%`, top: `${50 - w.y * 50}%` }}
          onKeyDown={onKey}
        />
      </div>
      <SliderField
        label="Brightness"
        ariaLabel={`${label} brightness`}
        value={w.l}
        min={-1}
        max={1}
        toDisplay={(v) => v * 100}
        fromDisplay={(v) => v / 100}
        apply={(d, v) => put(d, { l: v })}
      />
    </div>
  );
}
