import { angleTimesAt, clipEnd, multicamClipAt, multicamClips, multicamOf, type Clip } from '@clipora/core';
import { useEffect, useRef, useState } from 'react';
import { editor, getPlayhead, onPlayhead, useEditor } from '../state/editor';
import { getMedia } from '../media/library';
import { breakApartMulticam, cutToCamera, groupClipAt, setCameraSound } from '../state/multicamActions';

/** Where camera k's file is at the playhead, read fresh each time (null where it has no picture). */
function angleTime(group: string, k: number): number | null {
  const p = editor.get().project;
  const t = getPlayhead();
  const seg = groupClipAt(p, group, t);
  if (!seg) return null;
  const at = Math.min(clipEnd(seg) - 1e-3, Math.max(seg.start, t));
  return angleTimesAt(seg, at)[k] ?? null;
}

/** One camera's picture, kept in step with the playhead: playing along while the project plays. */
function AngleVideo({ mediaId, group, k }: { mediaId: string; group: string; k: number }) {
  const ref = useRef<HTMLVideoElement>(null);
  const m = getMedia(mediaId);
  const src = m?.proxy?.url ?? m?.url;
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const v = ref.current;
      const t = angleTime(group, k);
      if (v && t !== null && v.readyState >= 1) {
        const playing = editor.get().playing;
        if (playing) {
          if (v.paused) {
            v.currentTime = t;
            void v.play().catch(() => undefined);
          } else if (Math.abs(v.currentTime - t) > 0.3 && !v.seeking) v.currentTime = t;
        } else {
          if (!v.paused) v.pause();
          if (Math.abs(v.currentTime - t) > 0.02 && !v.seeking) v.currentTime = t;
        }
      } else if (v && !v.paused) v.pause();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [group, k]);
  if (!src) return <div className="mc-missing">File missing</div>;
  return <video ref={ref} src={src} muted playsInline preload="auto" aria-hidden="true" />;
}

/** The Cameras tab of a multi-camera clip: every camera side by side, to cut between, and where the sound comes from. */
export function CamerasSection({ c }: { c: Clip }) {
  const m = multicamOf(c)!;
  const group = m.group;
  const project = useEditor((s) => s.project);
  const [now, setNow] = useState(getPlayhead());
  useEffect(() => onPlayhead(setNow), []);
  const [whole, setWhole] = useState(false);
  const parts = multicamClips(project, group);
  const live = parts[0]?.multicam ?? m;
  const under = multicamClipAt(project, group, now);
  const showing = under ? multicamOf(under)?.angle ?? -1 : -1;
  const seg = groupClipAt(project, group, now);
  const times = seg ? angleTimesAt(seg, Math.min(clipEnd(seg) - 1e-3, Math.max(seg.start, now))) : [];
  const cols = live.angles.length <= 4 ? 2 : 3;
  return (
    <div className="insp-section multicam" data-testid="multicam">
      <h4>{live.name}</h4>
      <p className="kf-hint" style={{ marginTop: 0 }}>
        {live.angles.length} cameras in {parts.length} {parts.length === 1 ? 'part' : 'parts'}. Pick a camera to show it from the playhead on, while playing too, or press its number key.
      </p>
      {!under && <p className="kf-hint" data-testid="mc-outside">Move the playhead over {live.name} to cut between its cameras.</p>}
      <div className="mc-grid" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }} role="group" aria-label="Cameras">
        {live.angles.map((a, k) => (
          <button
            key={k}
            type="button"
            className={'mc-tile' + (showing === k ? ' on' : '') + (times[k] == null ? ' empty' : '')}
            aria-pressed={showing === k}
            aria-label={`${whole ? 'Show' : 'Cut to'} ${a.name}`}
            data-testid={`mc-cam-${k + 1}`}
            disabled={!under}
            onClick={() => cutToCamera(k, whole, group)}
          >
            <AngleVideo mediaId={a.mediaId} group={group} k={k} />
            <span className="mc-name">
              <b>{k + 1}</b> {a.name}
            </span>
            {times[k] == null && <span className="mc-none">No picture here</span>}
          </button>
        ))}
      </div>
      <div className="field" style={{ marginTop: 10 }}>
        <span>Picking a camera</span>
        <div className="seg" role="radiogroup" aria-label="Picking a camera">
          <button role="radio" aria-checked={!whole} className={!whole ? 'on' : ''} onClick={() => setWhole(false)}>
            Cuts at the playhead
          </button>
          <button role="radio" aria-checked={whole} className={whole ? 'on' : ''} onClick={() => setWhole(true)}>
            Changes this part
          </button>
        </div>
      </div>
      <label className="field">
        <span>Sound from</span>
        <select aria-label="Sound from" value={String(live.sound)} onChange={(e) => setCameraSound(Number(e.target.value), group)}>
          {live.angles.map((a, k) => (
            <option key={k} value={k}>
              {a.name}, all the way through
            </option>
          ))}
          <option value="-1">The camera showing</option>
        </select>
      </label>
      <div className="tr-actions" style={{ marginTop: 10 }}>
        <button className="btn" data-testid="mc-break" onClick={() => breakApartMulticam(group)}>
          Turn into ordinary clips
        </button>
      </div>
    </div>
  );
}
