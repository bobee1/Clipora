import { useState } from 'react';
import { HSL_INFO, hasHsl, hslOf, resetHsl, setHsl, type Clip, type HslAdjust, type HslColor } from '@clipora/core';
import { edit } from '../state/editor';
import { SliderField } from './controls';
import { withClip } from './kf';

let lastColor: HslColor = 'red';

const PARTS: { part: keyof HslAdjust; label: string }[] = [
  { part: 'h', label: 'Hue' },
  { part: 's', label: 'Saturation' },
  { part: 'l', label: 'Lightness' },
];

/** The Adjust tab's HSL section: pick one of eight colours and change its hue, saturation and lightness. */
export function HslSection({ c }: { c: Clip }) {
  const [color, setColor] = useState<HslColor>(lastColor);
  const info = HSL_INFO.find((x) => x.id === color)!;
  const v = hslOf(c, color);
  const pick = (id: HslColor) => {
    lastColor = id;
    setColor(id);
  };
  return (
    <div className="insp-section grade-section hsl-section" data-testid="hsl-section">
      <h4>HSL</h4>
      <div className="hsl-dots" role="radiogroup" aria-label="HSL colour">
        {HSL_INFO.map((x, i) => (
          <button
            key={x.id}
            type="button"
            role="radio"
            aria-checked={x.id === color}
            aria-label={x.label + (hasHsl(c, x.id) ? ', changed' : '')}
            title={x.label}
            className={'hsl-dot' + (x.id === color ? ' on' : '') + (hasHsl(c, x.id) ? ' edited' : '')}
            style={{ ['--dot' as string]: x.swatch }}
            tabIndex={x.id === color ? 0 : -1}
            onClick={() => pick(x.id)}
            onKeyDown={(e) => {
              const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              e.stopPropagation();
              const next = HSL_INFO[(i + step + HSL_INFO.length) % HSL_INFO.length]!;
              pick(next.id);
              const row = (e.currentTarget.parentElement as HTMLElement | null)?.querySelectorAll<HTMLButtonElement>('.hsl-dot');
              row?.[(i + step + HSL_INFO.length) % HSL_INFO.length]?.focus();
            }}
          />
        ))}
      </div>
      <p className="hsl-name">{info.label}</p>
      {PARTS.map(({ part, label }) => (
        <SliderField
          key={part}
          label={label}
          ariaLabel={`${info.label} ${label.toLowerCase()}`}
          value={v[part]}
          min={-1}
          max={1}
          step={0.01}
          toDisplay={(x) => x * 100}
          fromDisplay={(x) => x / 100}
          apply={(d, x) => withClip(c.id, (cc) => setHsl(cc, color, part, x))(d)}
        />
      ))}
      <div className="tr-actions">
        <button
          className="btn"
          disabled={!hasHsl(c, color)}
          onClick={() => edit((d) => withClip(c.id, (cc) => resetHsl(cc, color))(d))}
        >
          Reset {info.label.toLowerCase()}
        </button>
        <button className="btn" disabled={!hasHsl(c)} onClick={() => edit((d) => withClip(c.id, (cc) => resetHsl(cc))(d))}>
          Reset all colours
        </button>
      </div>
    </div>
  );
}
