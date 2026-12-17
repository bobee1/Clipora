/** The part of an effect clip's tab that limits the effect to an area, for mosaic or blur over a face or a plate. */
import { type Clip } from '@clipora/core';
import { useEditor, getPlayhead } from '../state/editor';
import { areaDraft, setEffectArea } from '../state/layerActions';
import { trackAreaUnder, videoUnder } from '../state/trackActions';
import { SliderField } from './controls';
import { Switch } from './MotionPanel';

export function EffectAreaSection({ c }: { c: Clip }) {
  const area = c.effect?.area;
  const under = useEditor((s) => (area ? videoUnder(s.project, c, getPlayhead()) : null));
  return (
    <div className="effect-area" data-testid="effect-area">
      <div className="field switch-field">
        <span>Only in an area</span>
        <Switch on={!!area} label="Only in an area" onClick={() => setEffectArea(c.id, area ? null : { shape: 'rect' })} />
      </div>
      {area && (
        <>
          <div className="field">
            <span>Shape</span>
            <div className="seg" role="radiogroup" aria-label="Area shape">
              {(
                [
                  ['rect', 'Box'],
                  ['ellipse', 'Oval'],
                ] as const
              ).map(([v, label]) => (
                <button key={v} type="button" role="radio" aria-checked={area.shape === v} className={area.shape === v ? 'on' : ''} onClick={() => setEffectArea(c.id, { shape: v })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <SliderField label="Width" value={area.w} min={0.02} max={1} step={0.005} toDisplay={(v) => v * 100} fromDisplay={(v) => v / 100} suffix="%" apply={(d, v) => areaDraft(c.id, { w: v })(d)} />
          <SliderField label="Height" value={area.h} min={0.02} max={1} step={0.005} toDisplay={(v) => v * 100} fromDisplay={(v) => v / 100} suffix="%" apply={(d, v) => areaDraft(c.id, { h: v })(d)} />
          <SliderField label="Soft edge" value={area.feather} min={0} max={1} step={0.01} toDisplay={(v) => v * 100} fromDisplay={(v) => v / 100} suffix="%" apply={(d, v) => areaDraft(c.id, { feather: v })(d)} />
          <div className="tr-actions">
            <button className="btn" data-testid="area-follow" disabled={!under} onClick={() => trackAreaUnder(c.id)}>
              Follow a moving object
            </button>
          </div>
          <p className="kf-hint">
            {under
              ? 'Opens tracking on the video below, with this area as the box to follow.'
              : 'To follow something moving, put the playhead where this area sits over a video clip.'}
          </p>
        </>
      )}
    </div>
  );
}
