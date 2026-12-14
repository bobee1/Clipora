import { useEffect } from 'react';
import { cancelVoiceover, rec, stopVoiceover, useRec } from '../state/audioActions';
import { IconMic } from './icons';

const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Shown over the preview while a voice-over counts down and records. */
export function VoiceoverOverlay() {
  const phase = useRec((s) => s.phase);
  const count = useRec((s) => s.count);
  const elapsed = useRec((s) => s.elapsed);
  const level = useRec((s) => s.level);
  const muteProject = useRec((s) => s.muteProject);
  useEffect(() => {
    if (phase === 'idle') return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancelVoiceover();
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        void stopVoiceover();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [phase]);
  if (phase === 'idle') return null;
  return (
    <div className="vo-overlay" data-testid="voiceover" role="dialog" aria-label="Recording a voice-over">
      {phase === 'countdown' ? (
        <div className="vo-count" aria-live="assertive">
          {count}
        </div>
      ) : (
        <div className="vo-bar">
          <span className={'vo-dot' + (phase === 'recording' ? ' on' : '')} aria-hidden="true" />
          <span className="vo-time" aria-live="off">
            {phase === 'saving' ? 'Saving' : clock(elapsed)}
          </span>
          <span className="vo-meter" aria-label="Microphone level">
            <span style={{ width: `${Math.round(level * 100)}%` }} />
          </span>
        </div>
      )}
      <div className="vo-actions">
        <label className="vo-mute">
          <input type="checkbox" checked={muteProject} disabled={phase !== 'countdown'} onChange={(e) => rec.set({ muteProject: e.target.checked })} />
          Mute the project while recording
        </label>
        <button className="btn" onClick={cancelVoiceover}>
          Cancel
        </button>
        <button className="btn primary" disabled={phase === 'saving'} onClick={() => void stopVoiceover()}>
          <IconMic size={14} /> {phase === 'countdown' ? 'Stop' : 'Stop and keep'}
        </button>
      </div>
    </div>
  );
}
