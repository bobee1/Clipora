import { eraseOf, needsFollowing, ERASE_MAX_SIZE, ERASE_MIN_SIZE, type Clip } from '@clipora/core';
import { useEditor } from '../state/editor';
import { eraseDone, eraseUi, removeAll, runErase, setFollow, stopErase, undoStroke, useEraseUi } from '../state/eraseActions';
import { useEraseJob } from '../engine/erase';
import { useProcessJob } from '../state/motionActions';

const pct = (v: number) => Math.round(v * 100);

/**
 * The inspector's AI remove tab: brush over something on the preview and it is taken out, the gap filled from what
 * is around it, on this device. A photo is cleaned after each stroke; a video when Remove is pressed.
 */
export function EraseSection({ c }: { c: Clip }) {
  useEditor((s) => s.mediaVersion);
  const ui = useEraseUi((s) => s);
  const job = useEraseJob((s) => (s.clipId === c.id && s.phase === 'working' ? s : null));
  const proc = useProcessJob((s) => (s.clipId === c.id && s.phase === 'working' ? Math.round(s.progress * 100) : -1));
  const marks = c.erase?.strokes.length ?? 0;
  const want = !!eraseOf(c);
  const done = eraseDone(c);
  const working = !!job || proc >= 0;
  const video = c.kind === 'video';
  const follow = video && !!c.erase?.follow;
  const following = !!job && job.label === 'Following the object';
  let note: string;
  if (working) {
    if (job && (/Downloading/.test(job.label) || following)) note = `${job.label} ${pct(job.progress)}%`;
    else if (video) note = `Removing from every frame ${Math.max(0, proc)}%`;
    else note = 'Removing…';
  } else if (!marks)
    note = follow
      ? 'Pause on a frame where the object is clear, brush over all of it, then press Remove. Clipora follows it through the clip.'
      : video
        ? 'Brush over something on the preview, then press Remove. It is taken out of every frame where it stays in that spot.'
        : 'Brush over something on the preview and it is taken out, the gap filled from what is around it.';
  else if (!want) note = 'Only eraser marks are left. Brush over something to remove it.';
  else if (done) note = video ? 'Removed from every frame. Brush more and press Remove again to take out more.' : 'Removed. Brush more to take out more.';
  else if (follow && needsFollowing(c.erase)) note = 'Press Remove: Clipora follows the object through the clip, then takes it out of every frame.';
  else note = video ? 'Press Remove to take it out of every frame.' : 'Waiting to remove…';
  return (
    <div className="insp-section" data-testid="erase">
      <h4>AI remove</h4>
      {video && (
        <div className="field">
          <span>Moving object</span>
          <button
            type="button"
            role="switch"
            aria-checked={follow}
            aria-label="Follow a moving object"
            data-testid="erase-follow"
            className={'switch' + (follow ? ' on' : '')}
            disabled={working}
            title="The marks follow the object under them as it moves through the clip"
            onClick={() => setFollow(c.id, !follow)}
          >
            <span />
          </button>
        </div>
      )}
      <div className="field">
        <span>Brush</span>
        <div className="seg" role="radiogroup" aria-label="Brush">
          <button type="button" role="radio" aria-checked={!ui.keep} className={!ui.keep ? 'on' : ''} data-testid="erase-brush-mode" onClick={() => eraseUi.set({ keep: false })}>
            Remove
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={ui.keep}
            className={ui.keep ? 'on' : ''}
            data-testid="erase-eraser-mode"
            title="Takes marks away again (or hold Alt while brushing)"
            onClick={() => eraseUi.set({ keep: true })}
          >
            Eraser
          </button>
        </div>
      </div>
      <div className="field">
        <span>Size</span>
        <div className="slider-row">
          <input
            type="range"
            aria-label="Brush size"
            min={ERASE_MIN_SIZE}
            max={ERASE_MAX_SIZE}
            step={0.005}
            value={ui.size}
            style={{ ['--fill' as string]: ((ui.size - ERASE_MIN_SIZE) / (ERASE_MAX_SIZE - ERASE_MIN_SIZE)) * 100 + '%' }}
            onChange={(e) => eraseUi.set({ size: Number(e.target.value) })}
          />
          <span className="erase-num" data-testid="erase-size">
            {pct(ui.size)}%
          </span>
        </div>
      </div>
      <div className="btn-row">
        {video && (
          <button type="button" className="btn small primary" data-testid="erase-run" disabled={!want || done || working} onClick={() => void runErase(c.id)}>
            Remove
          </button>
        )}
        {!video && want && !done && !working && (
          <button type="button" className="btn small" data-testid="erase-run" onClick={() => void runErase(c.id)}>
            Remove now
          </button>
        )}
        <button type="button" className="btn small" data-testid="erase-undo" disabled={!marks || working} onClick={() => undoStroke(c.id)}>
          Undo stroke
        </button>
        <button type="button" className="btn small" data-testid="erase-clear" disabled={(!marks && !c.erased && !c.processed?.erase) || working} onClick={() => removeAll(c.id)}>
          Remove all
        </button>
        {working && (
          <button type="button" className="btn small" data-testid="erase-stop" onClick={stopErase}>
            Stop
          </button>
        )}
      </div>
      {working && (
        <div className="cutout-bar" role="progressbar" aria-label="Removing" aria-valuemin={0} aria-valuemax={100} aria-valuenow={job && (/Downloading/.test(job.label) || following) ? pct(job.progress) : Math.max(0, proc)}>
          <span style={{ width: (job && (/Downloading/.test(job.label) || following) ? pct(job.progress) : Math.max(0, proc)) + '%' }} />
        </div>
      )}
      <p className="kf-hint" data-testid="erase-note">
        {note}
      </p>
      <p className="kf-hint">The first time, the AI remove model (28 MB) downloads once and is kept by the browser.</p>
    </div>
  );
}
