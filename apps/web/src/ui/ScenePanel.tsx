import { type Clip } from '@clipora/core';
import { splitScenes, stopScenes, useSceneJob } from '../state/sceneActions';
import { Progress } from './MotionPanel';

/** Video tab: split the clip wherever the shot changes. */
export function ScenesSection({ c }: { c: Clip }) {
  const job = useSceneJob((s) => (s.clipId === c.id ? Math.round(s.progress * 100) : s.phase === 'working' ? -2 : -1));
  return (
    <div className="insp-section" data-testid="scenes-section">
      <h4>Scenes</h4>
      <p className="kf-hint">Finds where the video cuts to a new shot and splits the clip there, one clip for each scene.</p>
      {job >= 0 ? (
        <Progress pct={job} label="Looking for scene changes" testid="scenes-progress" onStop={stopScenes} />
      ) : (
        <div className="btn-row">
          <button className="btn" data-testid="split-scenes" disabled={job === -2} onClick={() => void splitScenes(c.id)}>
            Split scenes
          </button>
        </div>
      )}
    </div>
  );
}
