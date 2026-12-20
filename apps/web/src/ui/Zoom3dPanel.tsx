import { clipById, setZoom3d, zoom3dAllPhotos, ZOOM3D_MOVES, type Clip } from '@clipora/core';
import { edit, editor, toast, useEditor } from '../state/editor';
import { depthError, depthFor, ensureDepth, isDepthLoading, useDepthJob } from '../engine/zoom3d';
import { player } from '../engine/player';
import { SliderField } from './controls';

const pct = (v: number) => Math.round(v * 100);

function preview(c: Clip) {
  player.playRange(c.start, c.start + c.duration - 1e-3);
}

/** Starts finding the depth of each photo given, one after another, and redraws when each is ready. */
function findDepths(mediaIds: (string | undefined)[], retry = false): void {
  for (const id of new Set(mediaIds)) if (id) void ensureDepth(id, retry);
}

/**
 * 3D zoom for a photo: the camera pushes in, pulls back or slides past, and near parts move more than far ones, so
 * the photo gains depth. The depth is found on this device the first time.
 */
export function Zoom3dSection({ c }: { c: Clip }) {
  useEditor((s) => s.mediaVersion);
  const job = useDepthJob((s) => s);
  const z = c.zoom3d;
  const set = (patch: Parameters<typeof setZoom3d>[1]) =>
    edit((d) => {
      const cc = clipById(d, c.id);
      return cc ? setZoom3d(cc, patch) : false;
    });
  const ready = !!depthFor(c.mediaId);
  const working = job.phase === 'working' && job.mediaId === c.mediaId;
  const err = depthError(c.mediaId);
  let note: string;
  if (!z) note = 'Near parts of the photo move more than far ones, as if a camera moved through it.';
  else if (working) note = `${job.label}${job.progress > 0 ? ` (${pct(job.progress)}%)` : '…'} The photo moves flat until then.`;
  else if (ready) note = 'Depth found. Near parts move more than far ones.';
  else if (err) note = 'The depth of this photo couldn’t be found, so it moves flat.';
  else if (isDepthLoading(c.mediaId)) note = 'Waiting to find the depth of this photo…';
  else note = 'The depth is found on this device the first time.';
  return (
    <div className="insp-section" data-testid="zoom3d">
      <h4>3D zoom</h4>
      <div className="retouch-looks" role="group" aria-label="3D zoom moves">
        <button type="button" className={'retouch-look' + (!z ? ' on' : '')} aria-pressed={!z} data-move="off" onClick={() => set(null)}>
          Off
        </button>
        {ZOOM3D_MOVES.map((m) => (
          <button
            key={m.id}
            type="button"
            className={'retouch-look' + (z?.move === m.id ? ' on' : '')}
            aria-pressed={z?.move === m.id}
            data-move={m.id}
            onClick={() => {
              set({ move: m.id });
              findDepths([c.mediaId]);
              preview(c);
            }}
          >
            {m.name}
          </button>
        ))}
      </div>
      {z && (
        <>
          <SliderField
            label="Strength"
            value={z.strength}
            min={0.05}
            max={1}
            step={0.01}
            suffix="%"
            toDisplay={pct}
            fromDisplay={(x) => x / 100}
            apply={(d, v) => {
              const cc = clipById(d, c.id);
              if (cc) setZoom3d(cc, { strength: v });
            }}
          />
          <div className="field">
            <span>Speed</span>
            <div className="seg" role="group" aria-label="How the 3D zoom moves">
              {(['smooth', 'steady'] as const).map((e) => (
                <button
                  key={e}
                  type="button"
                  className={(z.ease ?? 'smooth') === e ? 'on' : ''}
                  aria-pressed={(z.ease ?? 'smooth') === e}
                  title={e === 'smooth' ? 'Starts and ends gently' : 'Moves at one speed the whole time'}
                  onClick={() => set({ ease: e })}
                >
                  {e === 'smooth' ? 'Smooth' : 'Steady'}
                </button>
              ))}
            </div>
          </div>
          <div className="btn-row">
            <button className="btn small" onClick={() => preview(c)}>
              Play
            </button>
            {err && !working && (
              <button className="btn small" data-testid="zoom3d-retry" onClick={() => findDepths([c.mediaId], true)}>
                Try again
              </button>
            )}
          </div>
        </>
      )}
      <div className="btn-row">
        <button
          className="btn small"
          data-testid="zoom3d-all"
          title="Gives every photo a 3D zoom, each a different move from the one before"
          onClick={() => {
            let n = 0;
            edit((d) => void (n = zoom3dAllPhotos(d, undefined, z?.strength)));
            findDepths(editor.get().project.clips.filter((x) => x.kind === 'image').map((x) => x.mediaId));
            toast(n === 1 ? 'The photo has 3D zoom now' : `${n} photos have 3D zoom now, each moving a little differently`);
          }}
        >
          3D zoom all photos
        </button>
      </div>
      <p className="kf-hint" data-testid="zoom3d-note">
        {note}
      </p>
    </div>
  );
}
