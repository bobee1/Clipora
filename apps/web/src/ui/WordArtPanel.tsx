import { applyWordArt, clipById, WORD_ART, type Clip, type Project, type TextStyle, type WordArtLook } from '@clipora/core';
import { useId } from 'react';
import { edit } from '../state/editor';
import { styleTargets } from '../state/captionActions';
import { ColorField, SliderField } from './controls';

/** A small "Aa" in a word art style, drawn the way the video draws it: 3D side, outer outline, outline, fill. */
export function ArtIcon({ l }: { l: WordArtLook }) {
  const gid = useId().replace(/:/g, '');
  const fill = l.fill ? `url(#g${gid})` : l.color;
  const sw = l.strokeWidth * 0.5;
  const ow = (l.strokeWidth + (l.outline2?.width ?? 0)) * 0.5;
  const e = l.extrude;
  const steps = e ? Math.max(1, Math.round(e.depth * 30)) : 0;
  const ea = e ? (e.angle * Math.PI) / 180 : 0;
  const t = (dx: number, dy: number, extra: Record<string, unknown>) => (
    <text x={28 + dx} y={23 + dy} textAnchor="middle" fontSize="22" fontWeight="800" fontFamily="Inter, sans-serif" strokeLinejoin="round" paintOrder="stroke" {...extra}>
      Aa
    </text>
  );
  const a = l.fill ? (l.fill.angle * Math.PI) / 180 : 0;
  return (
    <svg viewBox="0 0 56 32" width="56" height="32" aria-hidden="true">
      {l.fill && (
        <defs>
          <linearGradient id={`g${gid}`} x1={0.5 - Math.cos(a) / 2} y1={0.5 - Math.sin(a) / 2} x2={0.5 + Math.cos(a) / 2} y2={0.5 + Math.sin(a) / 2}>
            {l.fill.stops.map((c, i) => (
              <stop key={i} offset={i / (l.fill!.stops.length - 1)} stopColor={c} />
            ))}
          </linearGradient>
        </defs>
      )}
      {l.glow > 0 && t(0, 0, { fill: l.glowColor, stroke: l.glowColor, strokeWidth: 3, opacity: 0.5, style: { filter: 'blur(2px)' } })}
      {e && Array.from({ length: steps }, (_, i) => steps - i).map((i) => <g key={i}>{t((Math.cos(ea) * i * e.depth * 30) / steps, (Math.sin(ea) * i * e.depth * 30) / steps, { fill: e.color, stroke: e.color, strokeWidth: ow })}</g>)}
      {l.outline2 && t(0, 0, { fill: 'none', stroke: l.outline2.color, strokeWidth: ow * 2 })}
      {t(0, 0, { fill, stroke: sw > 0 ? l.strokeColor : 'none', strokeWidth: sw * 2 })}
    </svg>
  );
}

/** Word art: ready-made looks (gradient fills, double outlines, 3D sides, glows) and the controls behind them. */
export function WordArtSection({ c }: { c: Clip }) {
  const s = c.text!;
  const on = s.wordArt?.id ?? null;
  const change = (fn: (x: TextStyle) => void) => (d: Project) => {
    const cc = clipById(d, c.id);
    if (!cc?.text) return false;
    for (const x of styleTargets(d, cc)) {
      x.text = { ...x.text! };
      fn(x.text);
    }
  };
  const pick = (id: string | null) => edit(change((x) => applyWordArt(x, id)));
  const stops = s.fill?.stops ?? null;
  const setStop = (i: number) => (d: Project, v: string) =>
    change((x) => {
      if (x.fill) x.fill = { ...x.fill, stops: x.fill.stops.map((c0, j) => (j === i ? v : c0)) };
    })(d);
  return (
    <div className="insp-section" data-testid="wordart">
      <h4>
        <span className="h4-title">Word art</span>
        {on && (
          <button className="reset" onClick={() => pick(null)} aria-label="Remove word art">
            Remove
          </button>
        )}
      </h4>
      <div className="art-grid" role="group" aria-label="Word art style">
        <button className={'art-tile' + (!on ? ' on' : '')} aria-pressed={!on} data-art="none" onClick={() => pick(null)}>
          <span className="art-none" aria-hidden="true">⊘</span>
          <span className="art-name">None</span>
        </button>
        {WORD_ART.map((d) => (
          <button key={d.id} className={'art-tile' + (on === d.id ? ' on' : '')} aria-pressed={on === d.id} data-art={d.id} onClick={() => pick(d.id)}>
            <ArtIcon l={d.look} />
            <span className="art-name">{d.label}</span>
          </button>
        ))}
      </div>

      <div className="art-part">
        <div className="art-head">Fill</div>
        <div className="seg" role="group" aria-label="Fill type">
          <button className={!stops ? 'on' : ''} aria-pressed={!stops} onClick={() => edit(change((x) => void (x.fill = null)))}>
            Solid
          </button>
          <button
            className={stops ? 'on' : ''}
            aria-pressed={!!stops}
            onClick={() => edit(change((x) => void (x.fill = x.fill ?? { stops: [x.color, x.color === '#ffffff' ? '#ff4f73' : '#ffffff'], angle: 90 })))}
          >
            Gradient
          </button>
        </div>
        {!stops && <ColorField label="Text colour" value={s.color} apply={(d, v) => change((x) => void (x.color = v))(d)} />}
        {stops && (
          <>
            {stops.map((col, i) => (
              <ColorField key={i} label={`Gradient colour ${i + 1}`} value={col} apply={setStop(i)} />
            ))}
            <div className="art-row">
              {stops.length < 3 ? (
                <button className="btn small" onClick={() => edit(change((x) => void (x.fill = { ...x.fill!, stops: [...x.fill!.stops, '#ffffff'] })))}>
                  Add a colour
                </button>
              ) : (
                <button className="btn small" onClick={() => edit(change((x) => void (x.fill = { ...x.fill!, stops: x.fill!.stops.slice(0, 2) })))}>
                  Remove colour 3
                </button>
              )}
            </div>
            <SliderField label="Gradient angle" value={s.fill!.angle} min={0} max={360} step={1} apply={(d, v) => change((x) => void (x.fill = { ...x.fill!, angle: v }))(d)} />
          </>
        )}
      </div>

      <div className="art-part">
        <label className="check-row">
          <input
            type="checkbox"
            checked={!!s.outline2}
            onChange={(e) => {
              const v = e.target.checked;
              edit(change((x) => void (x.outline2 = v ? { color: '#ffffff', width: 4 } : null)));
            }}
          />
          Second outline
        </label>
        {s.outline2 && (
          <>
            <ColorField label="Second outline colour" value={s.outline2.color} apply={(d, v) => change((x) => void (x.outline2 = { ...x.outline2!, color: v }))(d)} />
            <SliderField label="Second outline width" value={s.outline2.width} min={0} max={20} step={0.5} decimals={1} apply={(d, v) => change((x) => void (x.outline2 = { ...x.outline2!, width: v }))(d)} />
          </>
        )}
      </div>

      <div className="art-part">
        <label className="check-row">
          <input
            type="checkbox"
            checked={!!s.extrude}
            onChange={(e) => {
              const v = e.target.checked;
              edit(change((x) => void (x.extrude = v ? { color: '#000000', depth: 0.08, angle: 45 } : null)));
            }}
          />
          3D side
        </label>
        {s.extrude && (
          <>
            <ColorField label="3D side colour" value={s.extrude.color} apply={(d, v) => change((x) => void (x.extrude = { ...x.extrude!, color: v }))(d)} />
            <SliderField
              label="3D depth"
              value={s.extrude.depth}
              min={0}
              max={0.3}
              step={0.01}
              toDisplay={(v) => v * 100}
              fromDisplay={(v) => v / 100}
              apply={(d, v) => change((x) => void (x.extrude = { ...x.extrude!, depth: v }))(d)}
            />
            <SliderField label="3D direction" value={s.extrude.angle} min={0} max={360} step={1} apply={(d, v) => change((x) => void (x.extrude = { ...x.extrude!, angle: v }))(d)} />
          </>
        )}
      </div>
      <p className="muted art-hint">Outline width and glow are in the Text tab, and work with every style here.</p>
    </div>
  );
}
