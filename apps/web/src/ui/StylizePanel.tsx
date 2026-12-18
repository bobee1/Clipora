/**
 * Stylize: draws a video or photo as a cartoon, comic, painting, sketch, pop art or neon, with how strongly and how
 * much fine detail it keeps. Everything runs on this device, in the preview and the export alike.
 */
import { setStylize, setStylizeValue, STYLES, type Clip } from '@clipora/core';
import { edit } from '../state/editor';
import { stylizeOnGpu } from '../engine/stylize';
import { SliderField } from './controls';
import { withClip } from './kf';

const pct = { toDisplay: (v: number) => v * 100, fromDisplay: (v: number) => v / 100, suffix: '%' };

export function StylizeSection({ c }: { c: Clip }) {
  const s = c.stylize;
  const gpu = stylizeOnGpu();
  return (
    <div className="insp-section stylize-section" data-testid="stylize">
      <h4>
        <span className="h4-title">Style</span>
        {s && (
          <button className="reset" onClick={() => edit(withClip(c.id, (cc) => void setStylize(cc, null)))}>
            Remove
          </button>
        )}
      </h4>
      <div className="stylize-looks" role="group" aria-label="Styles">
        <button type="button" className={'stylize-look none' + (!s ? ' on' : '')} aria-pressed={!s} onClick={() => edit(withClip(c.id, (cc) => void setStylize(cc, null)))}>
          <i />
          None
        </button>
        {STYLES.map((d) => (
          <button
            key={d.id}
            type="button"
            className={'stylize-look' + (s?.id === d.id ? ' on' : '')}
            aria-pressed={s?.id === d.id}
            data-style={d.id}
            title={d.hint}
            onClick={() => edit(withClip(c.id, (cc) => void setStylize(cc, d.id)))}
          >
            <i style={{ background: `linear-gradient(135deg, ${d.swatch[0]} 0 50%, ${d.swatch[1]} 50% 100%)` }} />
            {d.name}
          </button>
        ))}
      </div>
      {!gpu && <p className="kf-hint">This browser can't draw styles (it has no WebGL2), so the clip shows as it is.</p>}
      {s ? (
        <>
          <SliderField label="Strength" value={s.strength} min={0} max={1} step={0.01} {...pct} apply={(d, v) => withClip(c.id, (cc) => void setStylizeValue(cc, 'strength', v))(d)} />
          <SliderField label="Detail" value={s.detail} min={0} max={1} step={0.01} {...pct} apply={(d, v) => withClip(c.id, (cc) => void setStylizeValue(cc, 'detail', v))(d)} />
        </>
      ) : (
        <p className="kf-hint">Draws the clip as a cartoon, a painting or a sketch. Pick a style, then set how strong it is.</p>
      )}
    </div>
  );
}
