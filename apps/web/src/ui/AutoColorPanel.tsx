import { useEffect, useState } from 'react';
import type { Clip } from '@clipora/core';
import { autoAdjust, matchable, matchColour, setAutoStrength, useAutoColor } from '../state/autoColorActions';
import { useEditor } from '../state/editor';
import { PlainSlider } from './controls';

/** Auto adjust and Colour match, at the top of the Adjust tab for video and pictures. */
export function AutoColorSection({ c }: { c: Clip }) {
  const strength = useAutoColor((s) => s.strength);
  const busy = useAutoColor((s) => s.phase === 'working');
  const project = useEditor((s) => s.project);
  const others = matchable(project, c.id);
  const [ref, setRef] = useState<string>(others[0]?.id ?? '');
  useEffect(() => {
    if (!others.some((o) => o.id === ref)) setRef(others[0]?.id ?? '');
  }, [others.map((o) => o.id).join(), ref]);
  const name = (o: Clip) => {
    const at = project.clips.filter((x) => x.name === o.name).length > 1 ? ` at ${o.start.toFixed(1)} s` : '';
    return (o.name || 'Clip') + at;
  };
  return (
    <div className="insp-section grade-section" data-testid="auto-color">
      <h4>Auto adjust</h4>
      <p className="kf-hint">Evens out brightness, contrast and colour cast from the clip’s own picture, using the colour curves below. Undo takes it back.</p>
      <PlainSlider label="Strength" value={strength} min={0} max={1} step={0.05} show={(v) => `${Math.round(v * 100)}%`} set={setAutoStrength} />
      <div className="tr-actions">
        <button className="btn primary" data-testid="auto-adjust" disabled={busy} onClick={() => void autoAdjust(c.id)}>
          {busy ? 'Looking…' : 'Auto adjust'}
        </button>
      </div>
      <h4 style={{ marginTop: 12 }}>Colour match</h4>
      {others.length ? (
        <>
          <label className="field">
            <span>Match to</span>
            <select aria-label="Clip to match" value={ref} onChange={(e) => setRef(e.target.value)}>
              {others.map((o) => (
                <option key={o.id} value={o.id}>
                  {name(o)}
                </option>
              ))}
            </select>
          </label>
          <div className="tr-actions">
            <button className="btn" data-testid="match-colour" disabled={busy || !ref} onClick={() => void matchColour(c.id, ref)}>
              Match colour
            </button>
          </div>
        </>
      ) : (
        <p className="kf-hint">Add another video or picture to match this clip’s colour to it.</p>
      )}
    </div>
  );
}
