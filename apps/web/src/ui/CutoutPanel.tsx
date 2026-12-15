import { STROKE_COLORS, newCutout, type Clip } from '@clipora/core';
import { edit, useEditor } from '../state/editor';
import { cutoutLoading, cutoutMissing, processCutout, setCutoutSetting, setCutoutStroke, stopCutout, toggleCutout, useCutoutJob } from '../state/cutoutActions';
import { SliderField } from './controls';
import { withClip } from './kf';

/** The inspector's Cutout tab, top part: remove background, with its edge and outline. */
export function CutoutSection({ c }: { c: Clip }) {
  useEditor((s) => s.mediaVersion);
  const job = useCutoutJob((s) => (s.clipId === c.id ? Math.round(s.progress * 100) : -1));
  const cut = c.cutout;
  const missing = cut && job < 0 && !cutoutLoading(c) ? (cutoutMissing(c)?.length ?? 0) : 0;
  const pct = { toDisplay: (v: number) => v * 100, fromDisplay: (v: number) => v / 100, step: 0.01 };
  return (
    <>
      <div className="insp-section">
        <h4 className="toggle-head">
          <span className="h4-title">Remove background</span>
          <button
            type="button"
            role="switch"
            aria-checked={!!cut}
            aria-label="Remove background"
            className={'switch' + (cut ? ' on' : '')}
            onClick={() => toggleCutout(c.id, !cut)}
          >
            <span />
          </button>
        </h4>
        {!cut && <p className="kf-hint">Keeps the people in the picture and takes the rest away, on this device. Works best with people.</p>}
        {job >= 0 && (
          <div className="cutout-work" data-testid="cutout-progress">
            <div className="cutout-bar" role="progressbar" aria-label="Removing background" aria-valuemin={0} aria-valuemax={100} aria-valuenow={job}>
              <span style={{ width: job + '%' }} />
            </div>
            <div className="cutout-work-row">
              <span>Removing background {job}%</span>
              <button type="button" className="btn small" onClick={stopCutout}>
                Stop
              </button>
            </div>
          </div>
        )}
        {cut && missing > 0 && (
          <div className="cutout-work">
            <p className="kf-hint">{c.kind === 'image' ? 'The background is not removed yet.' : 'Part of this clip is not cut out yet.'}</p>
            <button type="button" className="btn small" onClick={() => void processCutout(c.id)}>
              {c.kind === 'image' ? 'Remove now' : 'Finish cut-out'}
            </button>
          </div>
        )}
      </div>
      {cut && (
        <>
          <div className="insp-section">
            <SliderField label="Edge softness" value={cut.feather} min={0} max={1} {...pct} apply={(d, v) => setCutoutSetting(d, c.id, 'feather', v)} />
            <SliderField label="Edge position" value={cut.edge} min={-1} max={1} {...pct} apply={(d, v) => setCutoutSetting(d, c.id, 'edge', v)} />
          </div>
          <div className="insp-section">
            <h4>Outline</h4>
            <SliderField label="Outline width" value={cut.stroke.width} min={0} max={60} step={1} apply={(d, v) => setCutoutSetting(d, c.id, 'strokeWidth', v)} />
            <div className="border-colors" role="radiogroup" aria-label="Outline color">
              {STROKE_COLORS.map((col) => (
                <button
                  key={col}
                  type="button"
                  role="radio"
                  aria-checked={cut.stroke.color === col}
                  aria-label={`Outline color ${col}`}
                  className={'border-swatch' + (cut.stroke.color === col ? ' on' : '')}
                  style={{ background: col }}
                  onClick={() => setCutoutStroke(c.id, col, cut.stroke.width || 12)}
                />
              ))}
              <label className="border-swatch custom" title="Any color">
                <input type="color" aria-label="Outline custom color" value={cut.stroke.color} onChange={(e) => setCutoutStroke(c.id, e.target.value, cut.stroke.width || 12)} />
              </label>
            </div>
          </div>
          <div className="insp-section">
            <div className="tr-actions">
              <button
                className="btn"
                onClick={() =>
                  edit(
                    withClip(c.id, (cc) => {
                      cc.cutout = newCutout();
                    }),
                  )
                }
              >
                Reset
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
