import { CHROMA_KEYS, newChroma, normalizeHex, setChromaValue, type ChromaKey, type Clip } from '@clipora/core';
import { useEffect, useState } from 'react';
import { edit } from '../state/editor';
import { setKeyColor, startPicking, stopPicking, toggleChroma, usePicker } from '../state/chromaActions';
import { SliderField } from './controls';
import { withClip } from './kf';

const LABELS: Record<ChromaKey, string> = { intensity: 'Intensity', shadow: 'Shadow', feather: 'Edge feather', spill: 'Spill removal' };

function Dropper() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10.2 2.6l3.2 3.2-1.4 1.4-3.2-3.2z" />
      <path d="M9.5 5.6L3.4 11.7 2.6 13.4l1.7-.8 6.1-6.1" />
    </svg>
  );
}

/** The inspector's Cutout tab: the chroma key for video and photo clips. */
export function ChromaSection({ c }: { c: Clip }) {
  const picking = usePicker((s) => s.clipId === c.id);
  const k = c.chroma;
  const [hex, setHex] = useState(k?.color ?? '');
  useEffect(() => setHex(k?.color ?? ''), [k?.color]);
  useEffect(() => () => stopPicking(), []);
  const pct = { toDisplay: (v: number) => v * 100, fromDisplay: (v: number) => v / 100, step: 0.01 };
  const set = (key: ChromaKey) => (d: Parameters<ReturnType<typeof withClip>>[0], v: number) => withClip(c.id, (cc) => setChromaValue(cc, key, v))(d);
  const commitHex = () => {
    const h = normalizeHex(hex);
    if (h) setKeyColor(c.id, h);
    else setHex(k?.color ?? '');
  };
  return (
    <>
      <div className="insp-section">
        <h4 className="toggle-head">
          <span className="h4-title">Chroma key</span>
          <button
            type="button"
            role="switch"
            aria-checked={!!k}
            aria-label="Chroma key"
            className={'switch' + (k ? ' on' : '')}
            onClick={() => toggleChroma(c.id, !k)}
          >
            <span />
          </button>
        </h4>
        {!k && <p className="kf-hint">Takes one colour out of the picture, such as a green screen. Turn it on, then click the colour to remove on the preview.</p>}
        {k && (
          <>
            <div className="field">
              <span>Colour</span>
              <div className="key-color-row">
                <button
                  type="button"
                  className={'btn key-pick' + (picking ? ' on' : '')}
                  aria-pressed={picking}
                  aria-label="Pick the colour from the preview"
                  title="Pick the colour from the preview"
                  onClick={() => (picking ? stopPicking() : startPicking(c.id))}
                >
                  <Dropper />
                  <span className="key-swatch" style={{ background: k.color }} />
                </button>
                <input
                  className="key-hex"
                  aria-label="Key colour"
                  value={hex}
                  spellCheck={false}
                  onChange={(e) => setHex(e.target.value)}
                  onBlur={commitHex}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                />
                <input type="color" className="key-native" aria-label="Choose the key colour" value={k.color} onChange={(e) => setKeyColor(c.id, e.target.value)} />
              </div>
            </div>
            <p className="kf-hint" style={{ marginTop: 4 }}>
              {picking ? 'Click the colour to remove on the preview. Esc stops picking.' : 'Press the dropper, then click the background on the preview.'}
            </p>
          </>
        )}
      </div>
      {k && (
        <>
          <div className="insp-section">
            {CHROMA_KEYS.map((key) => (
              <SliderField key={key} label={LABELS[key]} value={k[key]} min={0} max={1} {...pct} apply={set(key)} />
            ))}
          </div>
          <div className="insp-section">
            <div className="tr-actions">
              <button
                className="btn"
                onClick={() =>
                  edit(
                    withClip(c.id, (cc) => {
                      cc.chroma = newChroma(cc.chroma?.color);
                    }),
                  )
                }
              >
                Reset
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
