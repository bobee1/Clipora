import { MASKS, MASK_KEYS, maskAt, maskById, PEN_MIN, setMaskShape, type Clip, type MaskKey, type MaskShape } from '@clipora/core';
import { startPenDraw, usePenDraw } from '../state/penActions';
import { edit, getPlayhead, useEditor } from '../state/editor';
import { setPropAt } from '../state/keys';
import { maskPath } from '../engine/mask';
import { SliderField } from './controls';
import { kfControl, localT, withClip } from './kf';
import { KeyCurveField } from './CurveEditor';

/** A small picture of a shape for its button, drawn from the same path the compositor uses. */
function ShapeIcon({ shape }: { shape: MaskShape | null }) {
  if (!shape)
    return (
      <svg viewBox="-12 -12 24 24" width="22" height="22" aria-hidden="true">
        <circle r="9" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M-6.4 6.4L6.4 -6.4" stroke="currentColor" strokeWidth="1.6" />
      </svg>
    );
  const m = {
    shape,
    invert: false,
    x: 0,
    y: 0,
    rotation: 0,
    width: shape === 'rect' ? 0.9 : 0.8,
    height: shape === 'mirror' ? 0.4 : shape === 'rect' ? 0.62 : 0.8,
    feather: 0,
    round: shape === 'pen' ? 0.6 : 0.25,
    // A free shape for the Pen button's picture.
    points: shape === 'pen' ? [{ x: -0.5, y: 0.1 }, { x: -0.2, y: -0.5 }, { x: 0.35, y: -0.3 }, { x: 0.5, y: 0.25 }, { x: 0, y: 0.5 }] : undefined,
  };
  const d = maskPath(m, 20, 10);
  return (
    <svg viewBox="-12 -12 24 24" width="22" height="22" aria-hidden="true">
      <rect x="-10" y="-10" width="20" height="20" rx="3" fill="none" stroke="currentColor" strokeOpacity=".35" strokeWidth="1" />
      <path d={d} fill="currentColor" fillOpacity=".85" transform={shape === 'linear' ? 'translate(0 3)' : undefined} />
    </svg>
  );
}

/** The inspector's Mask tab for video and photo clips. */
export function MaskSection({ c, t }: { c: Clip; t: number }) {
  const fps = useEditor((s) => s.project.fps);
  const m = maskAt(c, localT(c, t));
  const def = maskById(c.mask?.shape);
  const pick = (shape: MaskShape | null) => edit(withClip(c.id, (cc) => setMaskShape(cc, shape)));
  const set = (key: MaskKey) => (d: Parameters<ReturnType<typeof withClip>>[0], v: number) => withClip(c.id, (cc) => setPropAt(cc, key, getPlayhead(), d.fps, v))(d);
  const pct = { toDisplay: (v: number) => v * 100, fromDisplay: (v: number) => v / 100, step: 0.01 };
  return (
    <>
      <div className="insp-section">
        <h4>Shape</h4>
        <div className="mask-grid" role="radiogroup" aria-label="Mask shape">
          {[null, ...MASKS.map((x) => x.id)].map((id) => (
            <button
              key={id ?? 'none'}
              type="button"
              role="radio"
              aria-checked={(c.mask?.shape ?? null) === id}
              className={'mask-btn' + ((c.mask?.shape ?? null) === id ? ' on' : '')}
              data-mask={id ?? 'none'}
              onClick={() => pick(id)}
            >
              <ShapeIcon shape={id} />
              <span>{id ? maskById(id)!.name : 'None'}</span>
            </button>
          ))}
        </div>
        {!m && c.mask?.shape === 'pen' ? (
          <p className="kf-hint" data-testid="pen-hint">
            Click on the preview to place the corners of the part to keep, then click the first corner or press Enter to close the shape.
          </p>
        ) : (
          !m && <p className="kf-hint">Pick a shape to show only part of this clip. You can then drag the mask on the preview.</p>
        )}
      </div>
      {m && def && c.mask && (
        <>
          <div className="insp-section">
            <h4 className="toggle-head">
              <span className="h4-title">Invert</span>
              <button
                type="button"
                role="switch"
                aria-checked={c.mask.invert}
                aria-label="Invert mask"
                className={'switch' + (c.mask.invert ? ' on' : '')}
                onClick={() => edit(withClip(c.id, (cc) => void (cc.mask = { ...cc.mask!, invert: !cc.mask!.invert })))}
              >
                <span />
              </button>
            </h4>
            <p className="kf-hint" style={{ marginTop: 0 }}>
              Drag inside the mask on the preview to move it. The round handle turns it, the side handles size it and the arrow softens its edge.
            </p>
          </div>
          <div className="insp-section">
            <h4>Position</h4>
            <SliderField label="Mask X" value={m.x} min={-1} max={1} {...pct} apply={set('maskX')} keyframe={kfControl(c, 'maskX', t, fps)} />
            <SliderField label="Mask Y" value={m.y} min={-1} max={1} {...pct} apply={set('maskY')} keyframe={kfControl(c, 'maskY', t, fps)} />
            <SliderField label="Mask rotation" value={m.rotation} min={-180} max={180} step={1} suffix="°" apply={set('maskRotation')} keyframe={kfControl(c, 'maskRotation', t, fps)} />
          </div>
          <div className="insp-section">
            <h4>Size</h4>
            {def.sized && (
              <>
                <SliderField label="Mask width" value={m.width} min={0.02} max={2} {...pct} apply={set('maskWidth')} keyframe={kfControl(c, 'maskWidth', t, fps)} />
                <SliderField label="Mask height" value={m.height} min={0.02} max={2} {...pct} apply={set('maskHeight')} keyframe={kfControl(c, 'maskHeight', t, fps)} />
              </>
            )}
            {c.mask.shape === 'mirror' && (
              <SliderField label="Band" value={m.height} min={0.01} max={2} {...pct} apply={set('maskHeight')} keyframe={kfControl(c, 'maskHeight', t, fps)} />
            )}
            {c.mask.shape === 'pen' && (
              <SliderField label="Smooth" value={m.round} min={0} max={1} {...pct} apply={set('maskRound')} keyframe={kfControl(c, 'maskRound', t, fps)} />
            )}
            {c.mask.shape === 'rect' && (
              <SliderField label="Round corners" value={m.round} min={0} max={1} {...pct} apply={set('maskRound')} keyframe={kfControl(c, 'maskRound', t, fps)} />
            )}
            <SliderField label="Feather" value={m.feather} min={0} max={1} {...pct} apply={set('maskFeather')} keyframe={kfControl(c, 'maskFeather', t, fps)} />
            <KeyCurveField c={c} t={t} props={MASK_KEYS} />
          </div>
          <div className="insp-section">
            <div className="tr-actions">
              <button
                className="btn"
                onClick={() =>
                  edit(
                    withClip(c.id, (cc) => {
                      const s = cc.mask!.shape;
                      delete cc.mask;
                      setMaskShape(cc, s);
                    }),
                  )
                }
              >
                Reset
              </button>
              <button className="btn" onClick={() => pick(null)}>
                Remove mask
              </button>
              {c.mask.shape === 'pen' && (c.mask.points?.length ?? 0) >= PEN_MIN && (
                <PenRedraw id={c.id} />
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}

function PenRedraw({ id }: { id: string }) {
  const drawing = usePenDraw() === id;
  return (
    <button className="btn" onClick={() => startPenDraw(id)} disabled={drawing} title="Draw the shape again on the preview">
      {drawing ? 'Drawing…' : 'Draw again'}
    </button>
  );
}
