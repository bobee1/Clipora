import { useEffect, useState } from 'react';
import { processedUpToDate, qualityOn, sameQuality, type Clip, type ClipQuality } from '@clipora/core';
import { setQuality, stopProcessing, useProcessJob } from '../state/motionActions';
import { PlainSlider } from './controls';
import { Progress, Switch } from './MotionPanel';

const OFF: ClipQuality = { denoise: 0, deflicker: false, enhance: false };

/** Video tab: noise reduction, flicker removal and enhance, made into a processed copy of the clip. */
export function QualitySection({ c }: { c: Clip }) {
  const job = useProcessJob((s) => (s.clipId === c.id ? Math.round(s.progress * 100) : s.phase === 'working' ? -2 : -1));
  const [draft, setDraft] = useState<ClipQuality>(c.quality ?? OFF);
  useEffect(() => setDraft(c.quality ?? OFF), [c.id, c.quality?.denoise, c.quality?.deflicker, c.quality?.enhance]);
  const on = qualityOn(c.quality);
  const applied = sameQuality(draft, c.quality) && processedUpToDate(c);
  const changed = !sameQuality(draft, c.quality) || (on && !processedUpToDate(c));
  return (
    <div className="insp-section" data-testid="quality-section">
      <h4>Video quality</h4>
      <p className="kf-hint">Cleans up the picture once, into a copy the clip then plays. Sound, timing and keyframes stay as they are.</p>
      <PlainSlider label="Reduce noise" ariaLabel="Reduce noise" value={draft.denoise} min={0} max={100} step={5} show={(v) => (v ? String(v) : 'Off')} set={(v) => setDraft({ ...draft, denoise: v })} />
      <div className="field switch-field"><span>Remove flicker</span><Switch on={draft.deflicker} label="Remove flicker" disabled={job >= 0} onClick={() => setDraft({ ...draft, deflicker: !draft.deflicker })} /></div>
      <div className="field switch-field"><span>Enhance</span><Switch on={draft.enhance} label="Enhance" disabled={job >= 0} onClick={() => setDraft({ ...draft, enhance: !draft.enhance })} /></div>
      {job >= 0 ? (
        <Progress pct={job} label="Improving" testid="quality-progress" onStop={stopProcessing} />
      ) : (
        <div className="tr-actions" style={{ marginTop: 8 }}>
          <button className="btn primary" data-testid="quality-apply" disabled={job === -2 || !changed || (!qualityOn(draft) && !on)} onClick={() => void setQuality(c.id, qualityOn(draft) ? draft : null)}>
            {qualityOn(draft) || !on ? 'Apply' : 'Apply (turn off)'}
          </button>
          {on && (
            <button className="btn" data-testid="quality-remove" disabled={job === -2} onClick={() => void setQuality(c.id, null)}>
              Remove
            </button>
          )}
          {on && applied && <span className="muted" style={{ fontSize: 12 }}>Applied</span>}
        </div>
      )}
    </div>
  );
}
