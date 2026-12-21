import { useEffect } from 'react';
import { MAKEUP_ITEMS, MAKEUP_LOOKS, makeupActive, makeupLookOf, needsBody, needsFaces, RETOUCH_ITEMS, RETOUCH_PRESETS, retouchPresetOf, type Clip, type RetouchGroup } from '@clipora/core';
import { useEditor } from '../state/editor';
import { facesLoading, processFaces, stillToFind, retouchAll, setMakeupColour, setMakeupValue, setRetouchValue, shouldFindFaces, stopFaces, useFaceJob, useMakeupLook, useRetouchPreset } from '../state/retouchActions';
import { faceFinderFailed, faceStats } from '../engine/faces';
import { bodyFinderFailed, bodyStats } from '../engine/poses';
import { retouchOnGpu } from '../engine/retouch';
import { SliderField } from './controls';

const GROUPS: { id: RetouchGroup; title: string }[] = [
  { id: 'skin', title: 'Skin and features' },
  { id: 'shape', title: 'Face shape' },
  { id: 'body', title: 'Body' },
];

/** The inspector's Retouch tab: one-tap looks, then skin, face shape and body amounts. */
export function RetouchSection({ c }: { c: Clip }) {
  useEditor((s) => s.mediaVersion);
  const job = useFaceJob((s) => (s.clipId === c.id ? Math.round(s.progress * 100) : -1));
  const jobWhat = useFaceJob((s) => s.what);
  const r = c.retouch ?? {};
  const preset = retouchPresetOf(c.retouch);
  const wantsFaces = needsFaces(c.retouch) || makeupActive(c.makeup);
  const failed = faceFinderFailed();
  const loading = facesLoading(c);
  const missing = job < 0 && !loading ? stillToFind(c) : 0;
  const stats = faceStats(c.mediaId);
  const noFace = !missing && job < 0 && stats.frames > 0 && stats.withFaces === 0;
  const wantsBody = needsBody(c.retouch);
  const bodyFailed = bodyFinderFailed();
  const bStats = bodyStats(c.mediaId);
  const noBody = wantsBody && !missing && job < 0 && bStats.frames > 0 && bStats.withBody === 0;
  const finding = jobWhat === 'body' ? 'Finding the body' : jobWhat === 'both' ? 'Finding faces and the body' : 'Finding faces';

  // Face tools find the faces by themselves the first time they're used, as long as nobody stopped it.
  useEffect(() => {
    if (job < 0 && shouldFindFaces(c)) void processFaces(c.id);
  }, [c, job, missing]);

  if (!retouchOnGpu()) {
    return (
      <div className="insp-section">
        <p className="kf-hint">Retouch needs WebGL2, which this browser doesn't offer.</p>
      </div>
    );
  }
  return (
    <>
      <div className="insp-section">
        <h4>Looks</h4>
        <div className="retouch-looks" role="group" aria-label="Retouch looks">
          <button type="button" className={'retouch-look' + (!c.retouch ? ' on' : '')} aria-pressed={!c.retouch} onClick={() => useRetouchPreset(c.id, null)}>
            None
          </button>
          {RETOUCH_PRESETS.map((p) => (
            <button key={p.id} type="button" className={'retouch-look' + (preset === p.id ? ' on' : '')} aria-pressed={preset === p.id} onClick={() => useRetouchPreset(c.id, p.id)}>
              {p.name}
            </button>
          ))}
        </div>
        {job >= 0 && (
          <div className="cutout-work" data-testid="face-progress">
            <div className="cutout-bar" role="progressbar" aria-label={finding} aria-valuemin={0} aria-valuemax={100} aria-valuenow={job}>
              <span style={{ width: job + '%' }} />
            </div>
            <div className="cutout-work-row">
              <span>
                {finding} {job}%
              </span>
              <button type="button" className="btn small" onClick={stopFaces}>
                Stop
              </button>
            </div>
          </div>
        )}
        {failed && (
          <p className="kf-hint" data-testid="face-unavailable">
            The face finder couldn't load here, so dark circles, teeth, eyes, face shape and makeup have nothing to work on. Skin and body tools still work.
          </p>
        )}
        {bodyFailed && wantsBody && (
          <p className="kf-hint" data-testid="body-unavailable">
            The body finder couldn't load here, so slim waist, wider shoulders, slim arms and smaller head have nothing to work on.
          </p>
        )}
        {(wantsFaces || wantsBody) && job < 0 && missing > 0 && !shouldFindFaces(c) && !loading && (
          <div className="cutout-work">
            <p className="kf-hint">{c.kind === 'image' ? 'This photo has not been looked at yet.' : 'Part of this clip has not been looked at yet.'}</p>
            <button type="button" className="btn small" onClick={() => void processFaces(c.id)}>
              {wantsBody && !wantsFaces ? 'Find the body' : 'Find faces'}
            </button>
          </div>
        )}
        {noFace && wantsFaces && (
          <p className="kf-hint" data-testid="no-face">
            No face was found in this clip, so only the skin and body tools change it, and makeup has nothing to go on.
          </p>
        )}
      </div>
      {GROUPS.map((g) => (
        <div className="insp-section" key={g.id} data-group={g.id}>
          <h4>{g.title}</h4>
          {g.id === 'body' && (
            <p className="kf-hint">
              {noBody ? (
                <span data-testid="no-body">No person's body was found in this clip, so the waist, shoulders, arms and head tools have nothing to work on.</span>
              ) : (
                'Follows the person Clipora finds, one per clip. Waist and legs need the hips in view.'
              )}
            </p>
          )}
          {RETOUCH_ITEMS.filter((i) => i.group === g.id).map((i) => (
            <SliderField
              key={i.key}
              label={i.label}
              value={r[i.key] ?? 0}
              min={0}
              max={100}
              step={1}
              disabled={((i.face && failed) || (!!i.pose && bodyFailed)) && !(r[i.key] ?? 0)}
              apply={(d, v) => setRetouchValue(d, c.id, i.key, v)}
            />
          ))}
        </div>
      ))}
      <MakeupSection c={c} failed={failed} />
      <div className="insp-section">
        <div className="tr-actions">
          <button className="btn" onClick={() => retouchAll(c.id)}>
            Apply to all
          </button>
          <button className="btn" disabled={!c.retouch} onClick={() => useRetouchPreset(c.id, null)}>
            Reset
          </button>
        </div>
      </div>
    </>
  );
}

/** Makeup: one-tap looks, then each part's amount and colour. It is drawn on the faces the face finder found. */
function MakeupSection({ c, failed }: { c: Clip; failed: boolean }) {
  const m = c.makeup ?? {};
  const look = makeupLookOf(c.makeup);
  return (
    <div className="insp-section makeup-section" data-testid="makeup">
      <h4>
        <span className="h4-title">Makeup</span>
        {c.makeup && (
          <button className="reset" onClick={() => useMakeupLook(c.id, null)}>
            Remove
          </button>
        )}
      </h4>
      <div className="retouch-looks" role="group" aria-label="Makeup looks">
        <button type="button" className={'retouch-look' + (!c.makeup ? ' on' : '')} aria-pressed={!c.makeup} onClick={() => useMakeupLook(c.id, null)}>
          None
        </button>
        {MAKEUP_LOOKS.map((l) => (
          <button key={l.id} type="button" className={'retouch-look' + (look === l.id ? ' on' : '')} aria-pressed={look === l.id} data-look={l.id} onClick={() => useMakeupLook(c.id, l.id)}>
            {l.name}
          </button>
        ))}
      </div>
      {MAKEUP_ITEMS.map((i) => {
        const layer = m[i.key];
        const col = layer?.color ?? i.color;
        return (
          <div key={i.key} className="makeup-part" data-part={i.key}>
            <SliderField label={i.label} value={layer?.amount ?? 0} min={0} max={100} step={1} disabled={failed && !layer} apply={(d, v) => setMakeupValue(d, c.id, i.key, v)} />
            <div className="makeup-colors" role="group" aria-label={`${i.label} colours`}>
              {i.colors.map((x) => (
                <button
                  key={x}
                  type="button"
                  className={'makeup-swatch' + (layer && col === x ? ' on' : '')}
                  style={{ background: x }}
                  aria-label={`${i.label} colour ${x}`}
                  aria-pressed={!!layer && col === x}
                  onClick={() => setMakeupColour(c.id, i.key, x)}
                />
              ))}
              <label className="makeup-own" title="Your own colour">
                <input type="color" aria-label={`${i.label} own colour`} value={col} onChange={(e) => setMakeupColour(c.id, i.key, e.target.value)} />
              </label>
            </div>
          </div>
        );
      })}
      <p className="kf-hint">Drawn on each face Clipora finds, following it as it moves.</p>
    </div>
  );
}
