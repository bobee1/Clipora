import { useEffect } from 'react';
import { type Clip } from '@clipora/core';
import { useEditor } from '../state/editor';
import { boxFor, DEFAULT_BOX, followers, removeTracking, runTracking, setBox, stopTracking, trackedTo, trackUi, useTrackJob, useTrackUi } from '../state/trackActions';
import { Progress, Switch } from './MotionPanel';

const KIND: Record<string, string> = { text: 'Text', sticker: 'Sticker', image: 'Picture', video: 'Video', compound: 'Compound', color: 'Colour' };

/** Tracking tab of a video clip: draw a box on the preview, pick what follows it, and track. */
export function TrackSection({ c }: { c: Clip }) {
  const project = useEditor((s) => s.project);
  const ui = useTrackUi((s) => s);
  const job = useTrackJob((s) => (s.clipId === c.id ? Math.round(s.progress * 100) : s.phase === 'working' ? -2 : -1));
  useEffect(() => {
    boxFor(c.id);
  }, [c.id]);
  const list = followers(project, c);
  const pinned = trackedTo(project, c);
  const pick = list.find((x) => x.id === ui.followerId) ?? list[0];
  useEffect(() => {
    if (ui.clipId === c.id && pick && pick.id !== ui.followerId) trackUi.set({ followerId: pick.id });
  }, [ui.clipId, ui.followerId, pick, c.id]);
  const working = job !== -1;
  return (
    <>
      <div className="insp-section" data-testid="track-section">
        <h4>Motion tracking</h4>
        <p className="kf-hint">Move and size the box on the preview to fit what should be followed, then pick the clip that follows it. The box is followed from the playhead both ways.</p>
        {list.length === 0 ? (
          <p className="kf-hint" data-testid="track-empty">
            Add text, a sticker or a picture on another track over this clip first.
          </p>
        ) : (
          <>
            <label className="field">
              <span>Follower</span>
              <select className="input" aria-label="Clip that follows" value={pick?.id ?? ''} disabled={working} onChange={(e) => trackUi.set({ followerId: e.target.value })}>
                {list.map((x) => (
                  <option key={x.id} value={x.id}>
                    {(KIND[x.kind] ?? 'Clip') + ': ' + (x.kind === 'text' ? (x.text?.content.split('\n')[0] ?? x.name) : x.name)}
                  </option>
                ))}
              </select>
            </label>
            <div className="field">
              <span>Follow size</span>
              <Switch on={ui.scale} label="Follow size" disabled={working} onClick={() => trackUi.set({ scale: !ui.scale })} />
            </div>
            {job >= 0 ? (
              <Progress pct={job} label="Tracking" testid="track-progress" onStop={stopTracking} />
            ) : (
              <div className="btn-row" style={{ marginTop: 8 }}>
                <button className="btn primary" data-testid="track-start" disabled={working} onClick={() => void runTracking()}>
                  Track
                </button>
                <button className="btn" disabled={working} onClick={() => setBox({ ...DEFAULT_BOX })}>
                  Reset box
                </button>
              </div>
            )}
          </>
        )}
      </div>
      {pinned.length > 0 && (
        <div className="insp-section" data-testid="track-pinned">
          <h4>Following this clip</h4>
          {pinned.map((x) => (
            <div key={x.id} className="trk-pin">
              <span>{(KIND[x.kind] ?? 'Clip') + ': ' + (x.kind === 'text' ? (x.text?.content.split('\n')[0] ?? x.name) : x.name)}</span>
              <button className="btn small" onClick={() => removeTracking(x.id)} data-testid="track-remove">
                Remove tracking
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** Note on a clip that was pinned by tracking, in its Basic tab. */
export function TrackedNote({ c }: { c: Clip }) {
  const project = useEditor((s) => s.project);
  if (!c.track) return null;
  const to = project.clips.find((x) => x.id === c.track!.to);
  return (
    <div className="insp-section" data-testid="tracked-note">
      <div className="trk-pin">
        <span>Follows {to ? `"${to.name}"` : 'a tracked clip'} by motion tracking</span>
        <button className="btn small" onClick={() => removeTracking(c.id)}>
          Remove
        </button>
      </div>
    </div>
  );
}
