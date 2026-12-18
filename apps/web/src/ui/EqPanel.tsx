import { EQ_BANDS, EQ_MAX_DB, EQ_PRESETS, clampDb, eqActive, eqPreset, eqResponse, flatEq, panLabel, type Clip, type ClipEq, type Project } from '@clipora/core';
import { beginGesture, edit, endGesture, gestureUpdate } from '../state/editor';
import { withClip } from './kf';
import { SliderField } from './controls';

const bandName = (f: number) => (f >= 1000 ? `${f / 1000} kHz` : `${f} Hz`);
const showDb = (g: number) => (g > 0 ? '+' : '') + (Math.abs(g) < 0.05 ? '0' : g.toFixed(1).replace(/\.0$/, ''));

function setBand(d: Project, id: string, i: number, v: number): void {
  withClip(id, (c) => {
    const eq: ClipEq = c.eq ? { gains: [...c.eq.gains] } : flatEq();
    eq.gains[i] = clampDb(v);
    if (eqActive(eq)) c.eq = eq;
    else delete c.eq;
  })(d);
}

export function setEqPreset(d: Project, id: string, preset: string | null): void {
  withClip(id, (c) => {
    const p = preset ? eqPreset(preset) : undefined;
    if (p) c.eq = { gains: [...p.gains], preset: p.id };
    else delete c.eq;
  })(d);
}

/** The equalizer's curve over 20 Hz to 20 kHz on a ±12 dB grid. */
function EqCurve({ eq }: { eq: ClipEq | undefined }) {
  const W = 260, H = 84;
  const x = (f: number) => (Math.log10(f / 20) / 3) * W;
  const y = (db: number) => H / 2 - (Math.max(-EQ_MAX_DB - 3, Math.min(EQ_MAX_DB + 3, db)) / (EQ_MAX_DB + 3)) * (H / 2 - 4);
  const pts: string[] = [];
  for (let i = 0; i <= 120; i++) {
    const f = 20 * Math.pow(1000, i / 120);
    pts.push(`${x(f).toFixed(1)},${y(eq ? eqResponse(eq, f) : 0).toFixed(1)}`);
  }
  return (
    <svg className="eq-curve" data-testid="eq-curve" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Equalizer curve">
      {[-12, -6, 6, 12].map((db) => (
        <line key={db} className="eq-grid" x1={0} x2={W} y1={y(db)} y2={y(db)} />
      ))}
      <line className="eq-zero" x1={0} x2={W} y1={y(0)} y2={y(0)} />
      {EQ_BANDS.map((f) => (
        <line key={f} className="eq-grid" x1={x(f)} x2={x(f)} y1={0} y2={H} />
      ))}
      <polyline className="eq-line" points={pts.join(' ')} />
    </svg>
  );
}

/** Equalizer (ten bands and ready-made settings) and left/right balance for a clip's sound. */
export function EqSection({ c }: { c: Clip }) {
  const eq = c.eq;
  const gains = eq?.gains ?? flatEq().gains;
  return (
    <div className="insp-section" data-testid="equalizer">
      <h4>
        <span className="h4-title">Equalizer</span>
        {eq && (
          <button className="reset" onClick={() => edit((d) => void setEqPreset(d, c.id, null))}>
            Reset
          </button>
        )}
      </h4>
      <div className="eq-presets" role="group" aria-label="Equalizer settings">
        <button type="button" className={'eq-preset' + (!eq ? ' on' : '')} aria-pressed={!eq} data-preset="off" title="No equalizer" onClick={() => edit((d) => void setEqPreset(d, c.id, null))}>
          Off
        </button>
        {EQ_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={'eq-preset' + (eq?.preset === p.id ? ' on' : '')}
            aria-pressed={eq?.preset === p.id}
            data-preset={p.id}
            title={p.hint}
            onClick={() => edit((d) => void setEqPreset(d, c.id, p.id))}
          >
            {p.name}
          </button>
        ))}
      </div>
      <EqCurve eq={eq} />
      <div className="eq-bands">
        {EQ_BANDS.map((f, i) => (
          <label key={f} className="eq-band">
            <span className="eq-db">{showDb(gains[i] ?? 0)}</span>
            <input
              type="range"
              aria-label={`${bandName(f)} band`}
              min={-EQ_MAX_DB}
              max={EQ_MAX_DB}
              step={0.5}
              value={gains[i] ?? 0}
              onPointerDown={() => beginGesture()}
              onKeyDown={(e) => {
                if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' || e.key.startsWith('Page')) beginGesture();
              }}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                gestureUpdate((d) => setBand(d, c.id, i, v));
              }}
              onPointerUp={() => endGesture()}
              onKeyUp={() => endGesture()}
              onBlur={() => endGesture()}
              onDoubleClick={() => edit((d) => setBand(d, c.id, i, 0))}
            />
            <span className="eq-freq">{f >= 1000 ? `${f / 1000}k` : f}</span>
          </label>
        ))}
      </div>
      <p className="kf-hint">Drag a band up to bring that range forward, or down to tame it. Double-click a band to set it back to 0.</p>
      <SliderField
        label="Balance"
        ariaLabel="Balance"
        value={c.pan ?? 0}
        min={-1}
        max={1}
        step={0.01}
        toDisplay={(v) => v * 100}
        fromDisplay={(v) => v / 100}
        apply={(d, v) =>
          withClip(c.id, (cc) => {
            const p = Math.round(v * 100) / 100;
            if (Math.abs(p) < 0.005) delete cc.pan;
            else cc.pan = p;
          })(d)
        }
      />
      <p className="kf-hint" data-testid="pan-label">
        {panLabel(c.pan ?? 0)}. Moves the sound between the left and right speakers.
      </p>
    </div>
  );
}
