import { RATIO_LIST, RATIOS, REFRAME_SPEEDS, type Clip, type Ratio, type ReframeSpeed } from '@clipora/core';
import { useState } from 'react';
import { useEditor } from '../state/editor';
import { autoReframe, removeReframe, stopReframe, useReframeJob } from '../state/reframeActions';
import { RatioShape } from './controls';

const SPEED_LABEL: Record<ReframeSpeed, string> = { slow: 'Slow', normal: 'Normal', fast: 'Fast' };

/** Video tab: auto reframe, which changes the canvas shape and keeps the subject in view. */
export function ReframeSection({ c }: { c: Clip }) {
  const current = useEditor((s) => s.project.ratio);
  const [ratio, setRatio] = useState<Ratio>(c.reframe ? current : current === '9:16' ? '16:9' : '9:16');
  const [speed, setSpeed] = useState<ReframeSpeed>(c.reframe?.speed ?? 'normal');
  const [all, setAll] = useState(false);
  const job = useReframeJob((s) => (s.clipIds.includes(c.id) ? Math.round(s.progress * 100) : s.phase === 'working' ? -2 : -1));
  return (
    <div className="insp-section reframe">
      <h4>Auto reframe</h4>
      <p className="kf-hint" style={{ marginTop: 0 }}>
        Changes the canvas shape and moves the picture so the subject stays in view.
      </p>
      <div className="ratio-grid" role="radiogroup" aria-label="Reframe to">
        {RATIO_LIST.map((r) => (
          <button key={r} role="radio" aria-checked={ratio === r} className={ratio === r ? 'on' : ''} onClick={() => setRatio(r)}>
            <RatioShape w={RATIOS[r][0]} h={RATIOS[r][1]} size={20} />
            {r}
          </button>
        ))}
      </div>
      <div className="field" style={{ marginTop: 10 }}>
        <span>Motion speed</span>
        <div className="seg" role="radiogroup" aria-label="Motion speed">
          {REFRAME_SPEEDS.map((s) => (
            <button key={s} role="radio" aria-checked={speed === s} className={speed === s ? 'on' : ''} onClick={() => setSpeed(s)}>
              {SPEED_LABEL[s]}
            </button>
          ))}
        </div>
      </div>
      <label className="reframe-all">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
        Every video and photo clip
      </label>
      {job >= 0 ? (
        <div className="cutout-work" data-testid="reframe-progress">
          <div className="cutout-bar" role="progressbar" aria-label="Reframing" aria-valuemin={0} aria-valuemax={100} aria-valuenow={job}>
            <span style={{ width: job + '%' }} />
          </div>
          <div className="cutout-work-row">
            <span>Finding the subject {job}%</span>
            <button type="button" className="btn small" onClick={stopReframe}>
              Stop
            </button>
          </div>
        </div>
      ) : (
        <div className="tr-actions" style={{ marginTop: 10 }}>
          <button className="btn primary" disabled={job === -2} onClick={() => void autoReframe(c.id, ratio, speed, all)}>
            Reframe
          </button>
          {c.reframe && (
            <button className="btn" onClick={() => removeReframe(c.id)}>
              Remove reframe
            </button>
          )}
        </div>
      )}
    </div>
  );
}
