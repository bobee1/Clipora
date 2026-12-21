import { useEffect } from 'react';
import { STROKE_COLORS, newCutout, timecode, timelineAt, type Clip } from '@clipora/core';
import { edit, useEditor } from '../state/editor';
import { player } from '../engine/player';
import {
  blurMissing,
  setBlurBackground,
  shouldFindPeople,
  clearCutoutClicks,
  cutoutLoading,
  cutoutMissing,
  cutoutUi,
  processCutout,
  setCutoutSetting,
  setCutoutStroke,
  setCutoutTarget,
  stopCutout,
  toggleCutout,
  undoCutoutClick,
  useCutoutJob,
  useCutoutUi,
} from '../state/cutoutActions';
import { SliderField } from './controls';
import { withClip } from './kf';

/** The inspector's Cutout tab, top part: remove background, with its edge and outline. */
export function CutoutSection({ c }: { c: Clip }) {
  useEditor((s) => s.mediaVersion);
  const job = useCutoutJob((s) => (s.clipId === c.id ? Math.round(s.progress * 100) : -1));
  const jobLabel = useCutoutJob((s) => s.label);
  const keepMode = useCutoutUi((s) => s.keep);
  const fps = useEditor((s) => s.project.fps);
  const cut = c.cutout;
  const target = cut?.target;
  const missing = cut && job < 0 && !cutoutLoading(c) ? (cutoutMissing(c)?.length ?? 0) : 0;
  // An object's matte is worked out as soon as its clicks need one (after a click, undo or redo).
  const objectMissing = !!target?.points.length && missing > 0;
  useEffect(() => {
    if (objectMissing) void processCutout(c.id);
  }, [objectMissing, cut, c.id]);
  // Blur the background finds the people by itself the first time it's turned up, unless that was stopped.
  const blurWaits = !cut && job < 0 && shouldFindPeople(c);
  useEffect(() => {
    if (blurWaits) void processCutout(c.id);
  }, [blurWaits, c.id]);
  const blurMissingNow = !cut && (c.backgroundBlur ?? 0) > 0 && job < 0 && !cutoutLoading(c) ? (blurMissing(c)?.length ?? 0) : 0;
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
        {!cut && <p className="kf-hint">Keeps the people in the picture, or an object you click, and takes the rest away, on this device.</p>}
        {cut && (
          <div className="seg cutout-keep" role="radiogroup" aria-label="What to keep">
            <button type="button" role="radio" aria-checked={!target} className={!target ? 'on' : ''} data-testid="cutout-people" onClick={() => target && setCutoutTarget(c.id, 'people')}>
              People
            </button>
            <button type="button" role="radio" aria-checked={!!target} className={target ? 'on' : ''} data-testid="cutout-object" onClick={() => !target && setCutoutTarget(c.id, 'object')}>
              An object
            </button>
          </div>
        )}
        {target && (
          <div className="cutout-object" data-testid="cutout-object-tools">
            <p className="kf-hint">
              {target.points.length
                ? c.kind === 'video'
                  ? `Picked on the frame at ${timecode(Math.max(0, timelineAt(c, target.at)), fps)}; Clipora follows it through the rest of the clip. Click again to add to it, or take a part away.`
                  : 'Click again to add to it, or take a part away.'
                : 'Click the object you want to keep on the preview.'}
            </p>
            <div className="cutout-object-row">
              <div className="seg" role="radiogroup" aria-label="Clicks">
                <button type="button" role="radio" aria-checked={keepMode} className={keepMode ? 'on' : ''} data-testid="cutout-add" onClick={() => cutoutUi.set({ keep: true })}>
                  Add
                </button>
                <button type="button" role="radio" aria-checked={!keepMode} className={!keepMode ? 'on' : ''} data-testid="cutout-takeaway" disabled={!target.points.length} onClick={() => cutoutUi.set({ keep: false })}>
                  Take away
                </button>
              </div>
              <button type="button" className="btn small" disabled={!target.points.length} onClick={() => undoCutoutClick(c.id)}>
                Undo click
              </button>
              <button type="button" className="btn small" disabled={!target.points.length} onClick={() => clearCutoutClicks(c.id)}>
                Clear
              </button>
            </div>
            {c.kind === 'video' && target.points.length > 0 && (
              <button type="button" className="link-btn" onClick={() => player.seek(timelineAt(c, target.at) + 1e-3)}>
                Go to the picked frame
              </button>
            )}
          </div>
        )}
        {job >= 0 && (
          <div className="cutout-work" data-testid="cutout-progress">
            <div className="cutout-bar" role="progressbar" aria-label={target ? 'Cutting out the object' : cut ? 'Removing background' : 'Finding the people'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={job}>
              <span style={{ width: job + '%' }} />
            </div>
            <div className="cutout-work-row">
              <span>{target ? `${jobLabel ?? 'Finding the object'} ${job}%` : cut ? `Removing background ${job}%` : `${jobLabel ?? 'Finding the people'} ${job}%`}</span>
              <button type="button" className="btn small" onClick={stopCutout}>
                Stop
              </button>
            </div>
          </div>
        )}
        {cut && missing > 0 && (
          <div className="cutout-work">
            <p className="kf-hint">{c.kind === 'image' ? (target ? 'The object is not cut out yet.' : 'The background is not removed yet.') : 'Part of this clip is not cut out yet.'}</p>
            <button type="button" className="btn small" onClick={() => void processCutout(c.id)}>
              {c.kind === 'image' ? 'Remove now' : 'Finish cut-out'}
            </button>
          </div>
        )}
      </div>
      <div className="insp-section" data-testid="blur-background">
        <h4>
          <span className="h4-title">Blur the background</span>
        </h4>
        {cut ? (
          <p className="kf-hint">The background is removed, so there is nothing to blur. Turn Remove background off to blur it instead.</p>
        ) : (
          <>
            <SliderField label="Background blur" value={c.backgroundBlur ?? 0} min={0} max={100} step={1} apply={(d, v) => setBlurBackground(d, c.id, v)} />
            <p className="kf-hint">Keeps the people sharp and softens what's behind them, like a portrait lens. Found on this device.</p>
            {blurMissingNow > 0 && !blurWaits && (
              <div className="cutout-work">
                <p className="kf-hint">{c.kind === 'image' ? 'The people in this photo are not found yet.' : 'Part of this clip has not been looked at yet.'}</p>
                <button type="button" className="btn small" onClick={() => void processCutout(c.id)}>
                  Find the people
                </button>
              </div>
            )}
          </>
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
