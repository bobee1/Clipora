import { useEffect } from 'react';
import {
  BLUR_DIRECTIONS,
  canSmooth,
  clipById,
  processedUpToDate,
  SMOOTH_MODES,
  STABILIZE_LEVELS,
  type Clip,
  type ClipMotionBlur,
  type Project,
} from '@clipora/core';
import { edit, useEditor } from '../state/editor';
import {
  applyProcessing,
  measureMotion,
  processingNote,
  setMotionBlur,
  setSmooth,
  setStabilize,
  shouldMeasure,
  stabilizeMissing,
  stopProcessing,
  stopStabilize,
  useProcessJob,
  useStabilizeJob,
} from '../state/motionActions';
import { SliderField } from './controls';

export function Progress({ pct, label, testid, onStop }: { pct: number; label: string; testid: string; onStop: () => void }) {
  return (
    <div className="cutout-work" data-testid={testid}>
      <div className="cutout-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <span style={{ width: pct + '%' }} />
      </div>
      <div className="cutout-work-row">
        <span>
          {label} {pct}%
        </span>
        <button type="button" className="btn small" onClick={onStop}>
          Stop
        </button>
      </div>
    </div>
  );
}

export function Switch({ on, label, onClick, disabled }: { on: boolean; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={'switch' + (on ? ' on' : '')} onClick={onClick} disabled={disabled}>
      <span />
    </button>
  );
}

/** Video tab: stabilize, which takes the shake out of handheld shots. */
export function StabilizeSection({ c }: { c: Clip }) {
  const job = useStabilizeJob((s) => (s.clipId === c.id ? Math.round(s.progress * 100) : -1));
  useEditor((s) => s.mediaVersion);
  const level = c.stabilize;
  const missing = level && job < 0 ? stabilizeMissing(c) : [];
  useEffect(() => {
    if (job < 0 && shouldMeasure(c)) void measureMotion(c.id);
  }, [c, job]);
  const hint = STABILIZE_LEVELS.find((l) => l.id === level)?.hint;
  return (
    <div className="insp-section">
      <h4 className="toggle-head">
        <span className="h4-title">Stabilize</span>
        <Switch on={!!level} label="Stabilize" onClick={() => setStabilize(c.id, level ? null : 'recommended')} />
      </h4>
      {!level && <p className="kf-hint">Takes the shake out of handheld shots. The motion is measured on this device.</p>}
      {level && (
        <>
          <div className="seg stab-levels" role="radiogroup" aria-label="Stabilize level">
            {STABILIZE_LEVELS.map((l) => (
              <button key={l.id} role="radio" aria-checked={level === l.id} className={level === l.id ? 'on' : ''} onClick={() => setStabilize(c.id, l.id)}>
                {l.label}
              </button>
            ))}
          </div>
          <p className="kf-hint">{hint}</p>
          {job >= 0 ? (
            <Progress pct={job} label="Measuring motion" testid="stab-progress" onStop={stopStabilize} />
          ) : missing && missing.length > 0 ? (
            <div className="tr-actions" style={{ marginTop: 8 }}>
              <button className="btn" onClick={() => void measureMotion(c.id)}>
                Finish stabilizing
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

const setBlurKey =
  <K extends keyof ClipMotionBlur>(id: string, k: K) =>
  (d: Project, v: ClipMotionBlur[K]) => {
    const c = clipById(d, id);
    if (!c?.motionBlur) return false;
    c.motionBlur = { ...c.motionBlur, [k]: v };
  };

/** Video tab: motion blur, which smears moving things along their motion. */
export function MotionBlurSection({ c }: { c: Clip }) {
  const job = useProcessJob((s) => (s.clipId === c.id ? Math.round(s.progress * 100) : s.phase === 'working' ? -2 : -1));
  const b = c.motionBlur;
  const stale = !!b && !processedUpToDate(c);
  return (
    <div className="insp-section">
      <h4 className="toggle-head">
        <span className="h4-title">Motion blur</span>
        <Switch
          on={!!b}
          label="Motion blur"
          disabled={job >= 0}
          onClick={() => setMotionBlur(c.id, !b)}
        />
      </h4>
      {!b && <p className="kf-hint">Smears moving things along their motion, like a camera with a slower shutter.</p>}
      {b && (
        <>
          <SliderField label="Blur" value={b.amount} min={1} max={100} step={1} apply={setBlurKey(c.id, 'amount')} />
          <SliderField label="Blend" value={b.blend} min={1} max={100} step={1} apply={setBlurKey(c.id, 'blend')} />
          <div className="field">
            <span>Direction</span>
            <div className="seg" role="radiogroup" aria-label="Blur direction">
              {BLUR_DIRECTIONS.map((d) => (
                <button key={d.id} role="radio" aria-checked={b.direction === d.id} className={b.direction === d.id ? 'on' : ''} onClick={() => edit((p) => setBlurKey(c.id, 'direction')(p, d.id))}>
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      {job >= 0 ? (
        <Progress pct={job} label="Processing" testid="process-progress" onStop={stopProcessing} />
      ) : (
        b &&
        stale && (
          <div className="tr-actions" style={{ marginTop: 8 }}>
            <button className="btn primary" disabled={job === -2} onClick={() => void applyProcessing(c.id)}>
              Apply motion blur
            </button>
          </div>
        )
      )}
    </div>
  );
}

/** Speed tab: smooth slow motion, which draws in-between frames for slowed clips. */
export function SmoothSection({ c }: { c: Clip }) {
  const job = useProcessJob((s) => (s.clipId === c.id ? Math.round(s.progress * 100) : s.phase === 'working' ? -2 : -1));
  if (c.kind !== 'video') return null;
  const slow = canSmooth(c);
  const mode = c.smooth;
  const note = processingNote(c);
  return (
    <div className="insp-section">
      <h4 className="toggle-head">
        <span className="h4-title">Smooth slow-mo</span>
        <Switch on={!!mode} label="Smooth slow-mo" disabled={job >= 0 || (!slow && !mode)} onClick={() => setSmooth(c.id, mode ? null : 'flow')} />
      </h4>
      {!slow ? (
        <p className="kf-hint">Slow the clip below 1× to make new in-between frames, so slow motion plays smoothly.</p>
      ) : !mode ? (
        <p className="kf-hint">Makes new in-between frames so slowed video plays smoothly instead of repeating frames.</p>
      ) : (
        <div className="seg smooth-modes" role="radiogroup" aria-label="Smoothing">
          {SMOOTH_MODES.map((m) => (
            <button key={m.id} role="radio" aria-checked={mode === m.id} className={mode === m.id ? 'on' : ''} title={m.hint} disabled={job >= 0} onClick={() => setSmooth(c.id, m.id)}>
              {m.label}
            </button>
          ))}
        </div>
      )}
      {mode && slow && <p className="kf-hint">{SMOOTH_MODES.find((m) => m.id === mode)!.hint}.</p>}
      {job >= 0 ? (
        <Progress pct={job} label="Making in-between frames" testid="smooth-progress" onStop={stopProcessing} />
      ) : (
        mode &&
        slow &&
        note && (
          <div className="tr-actions" style={{ marginTop: 8 }}>
            <button className="btn primary" disabled={job === -2} onClick={() => void applyProcessing(c.id)}>
              Update
            </button>
          </div>
        )
      )}
    </div>
  );
}
