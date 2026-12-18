import { useState } from 'react';
import { SHORT_LENGTHS, shortDuration, type Ratio } from '@clipora/core';
import { useEditor } from '../state/editor';
import {
  SHORTS_MIN_SOURCE,
  addShortHere,
  makeShorts,
  openShort,
  resetShorts,
  shortsSources,
  stopShorts,
  useShorts,
} from '../state/shortsActions';

const SHAPES: { v: Ratio; label: string }[] = [
  { v: '9:16', label: '9:16' },
  { v: '1:1', label: '1:1' },
  { v: '4:5', label: '4:5' },
  { v: '16:9', label: 'Keep wide' },
];

/** Long video to shorts: pick a long video; Clipora finds its liveliest moments and makes vertical shorts of them. */
export function ShortsPanel() {
  useEditor((s) => s.mediaVersion);
  const sources = shortsSources();
  const job = useShorts((s) => s);
  const [pick, setPick] = useState<string | null>(null);
  const [length, setLength] = useState(30);
  const [count, setCount] = useState(2);
  const [ratio, setRatio] = useState<Ratio>('9:16');
  const [follow, setFollow] = useState(true);
  const mediaId = pick && sources.some((m) => m.asset.id === pick) ? pick : (sources[0]?.asset.id ?? null);
  const working = job.phase === 'working';
  return (
    <div className="shorts" data-testid="shorts">
      <p className="art-hint">Pick a long video. Clipora finds its liveliest moments and turns them into shorts, each as a new project.</p>
      <div className="art-head">Video</div>
      {sources.length === 0 ? (
        <p className="muted" data-testid="shorts-empty">
          Import a video of at least {SHORTS_MIN_SOURCE} seconds first.
        </p>
      ) : (
        <div className="auto-media" role="group" aria-label="Video to use">
          {sources.map((m) => (
            <button
              key={m.asset.id}
              className={'auto-tile' + (m.asset.id === mediaId ? ' on' : '')}
              aria-pressed={m.asset.id === mediaId}
              aria-label={`Use ${m.asset.name}`}
              data-media={m.asset.id}
              disabled={working}
              style={{ backgroundImage: m.poster ? `url(${m.poster})` : undefined }}
              onClick={() => setPick(m.asset.id)}
            >
              <span className="auto-name">{shortDuration(m.asset.duration)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="art-head">Length of each short</div>
      <div className="seg" role="group" aria-label="Short length">
        {SHORT_LENGTHS.map((l) => (
          <button key={l} className={length === l ? 'on' : ''} aria-pressed={length === l} disabled={working} onClick={() => setLength(l)}>
            {l} s
          </button>
        ))}
      </div>
      <div className="art-head">How many</div>
      <div className="seg" role="group" aria-label="How many shorts">
        {[1, 2, 3].map((n) => (
          <button key={n} className={count === n ? 'on' : ''} aria-pressed={count === n} disabled={working} onClick={() => setCount(n)}>
            {n}
          </button>
        ))}
      </div>
      <div className="art-head">Shape</div>
      <div className="seg" role="group" aria-label="Short shape">
        {SHAPES.map((s) => (
          <button key={s.v} className={ratio === s.v ? 'on' : ''} aria-pressed={ratio === s.v} disabled={working} onClick={() => setRatio(s.v)}>
            {s.label}
          </button>
        ))}
      </div>
      {ratio !== '16:9' && (
        <label className="check-row shorts-follow">
          <input type="checkbox" checked={follow} disabled={working} onChange={(e) => setFollow(e.target.checked)} /> Follow the subject
        </label>
      )}
      {working ? (
        <div className="job-progress" data-testid="shorts-busy">
          <div className="job-bar">
            <span style={{ width: `${Math.round(job.progress * 100)}%` }} />
          </div>
          <div className="job-row">
            <span>
              {job.label} {Math.round(job.progress * 100)}%
            </span>
            <button className="btn" onClick={stopShorts}>
              Stop
            </button>
          </div>
        </div>
      ) : (
        <button
          className="btn primary auto-make"
          data-testid="shorts-make"
          disabled={!mediaId}
          onClick={() => mediaId && void makeShorts({ mediaId, length, count, ratio, reframe: follow })}
        >
          Find the best moments
        </button>
      )}
      {job.why && (
        <p className="muted" data-testid="shorts-why">
          {job.why}
        </p>
      )}
      {job.results.length > 0 && (
        <div className="shorts-results" data-testid="shorts-results">
          <div className="art-head">
            Your shorts
            {!working && (
              <button className="link-btn" onClick={resetShorts}>
                Clear
              </button>
            )}
          </div>
          {job.results.map((r, i) => (
            <div key={r.name} className="short-card" data-short={i}>
              <div className="short-info">
                <strong>{r.name}</strong>
                <span className="muted">
                  {shortDuration(r.plan.length)} from {r.plan.pieces.length} {r.plan.pieces.length === 1 ? 'moment' : 'moments'}:{' '}
                  {r.plan.pieces.map((p) => `${shortDuration(p.from)}–${shortDuration(p.to)}`).join(', ')}
                </span>
              </div>
              <div className="short-acts">
                {r.projectId && (
                  <button className="btn primary" onClick={() => void openShort(r.projectId!)}>
                    Open
                  </button>
                )}
                <button className="btn" onClick={() => job.mediaId && addShortHere(r, job.mediaId)}>
                  Add here
                </button>
              </div>
            </div>
          ))}
          <p className="muted art-hint">Add captions to a short from the Captions tab once it's open.</p>
        </div>
      )}
    </div>
  );
}
