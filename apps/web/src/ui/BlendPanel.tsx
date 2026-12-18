import { BLEND_MODES, blendLabel, blendOf, canBlend, mainTrack, setBlend, type BlendMode, type Clip } from '@clipora/core';
import { edit, useEditor } from '../state/editor';

/** The CSS name for the small preview swatch; the canvas calls Add "lighter", CSS calls it "plus-lighter". */
const cssMode = (m: BlendMode) => (m === 'lighter' ? 'plus-lighter' : m);

/** Blend: how the clip mixes with what is below it, picked from a grid of small previews. */
export function BlendSection({ c }: { c: Clip }) {
  const onMain = useEditor((s) => s.project.tracks.some((tr) => tr.kind === 'main') && mainTrack(s.project).id === c.trackId);
  if (!canBlend(c.kind)) return null;
  const now = blendOf(c) ?? 'normal';
  const pick = (m: BlendMode) => edit((d) => setBlend(d, [c.id], m) > 0);
  return (
    <div className="insp-section" data-testid="blend">
      <h4>
        <span className="h4-title">Blend</span>
        <span className="blend-now" aria-live="polite">{blendLabel(now)}</span>
        {now !== 'normal' && (
          <button className="reset" onClick={() => pick('normal')} aria-label="Reset blend to Normal">
            Reset
          </button>
        )}
      </h4>
      <div className="blend-grid" role="group" aria-label="Blend mode">
        {BLEND_MODES.map((m) => (
          <button
            key={m.id}
            className={'blend-tile' + (now === m.id ? ' on' : '')}
            aria-pressed={now === m.id}
            title={m.hint}
            data-mode={m.id}
            onClick={() => pick(m.id)}
          >
            <span className="blend-swatch" aria-hidden="true">
              <span className="blend-dot" style={{ mixBlendMode: cssMode(m.id) as React.CSSProperties['mixBlendMode'] }} />
            </span>
            <span className="blend-name">{m.label}</span>
          </button>
        ))}
      </div>
      <p className="muted blend-hint">
        {onMain
          ? 'This clip is on the main track, so it mixes with the background. Put it on a track above another clip to mix the two.'
          : 'Mixes the whole clip with everything below it. Opacity in Transform softens the mix.'}
      </p>
    </div>
  );
}
