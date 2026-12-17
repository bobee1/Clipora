/**
 * Relight: one-tap light set-ups, then the light's place (dragged on a small map of the picture), colour,
 * brightness, size and how much the rest darkens; with a person matte, the light can fall mainly on the person.
 */
import { useRef } from 'react';
import { clipById, RELIGHT_PRESETS, RELIGHT_SIZE_MAX, RELIGHT_SIZE_MIN, setRelight, setRelightValue, type Clip } from '@clipora/core';
import { beginGesture, edit, endGesture, gestureUpdate, useEditor } from '../state/editor';
import { getMedia } from '../media/library';
import { hasMatte } from '../engine/mattes';
import { ColorField, SliderField } from './controls';
import { Switch } from './MotionPanel';
import { withClip } from './kf';

const pct = { toDisplay: (v: number) => v * 100, fromDisplay: (v: number) => v / 100, suffix: '%' };

export function RelightSection({ c }: { c: Clip }) {
  useEditor((s) => s.mediaVersion);
  const r = c.relight;
  const pad = useRef<HTMLDivElement>(null);
  const m = getMedia(c.mediaId);
  const aspect = m ? (m.asset.width * (c.crop?.w ?? 1)) / Math.max(1, m.asset.height * (c.crop?.h ?? 1)) : 16 / 9;
  const matte = !!c.mediaId && hasMatte(c.mediaId);

  const moveTo = (e: React.PointerEvent) => {
    const b = pad.current!.getBoundingClientRect();
    const x = Math.round(((e.clientX - b.left) / b.width) * 1000) / 1000;
    const y = Math.round(((e.clientY - b.top) / b.height) * 1000) / 1000;
    gestureUpdate((d) => {
      const cc = clipById(d, c.id);
      if (!cc) return false;
      setRelightValue(cc, 'x', x);
      setRelightValue(cc, 'y', y);
    });
  };

  return (
    <div className="insp-section relight-section" data-testid="relight">
      <h4>
        <span className="h4-title">Relight</span>
        {r && (
          <button className="reset" onClick={() => edit(withClip(c.id, (cc) => void setRelight(cc, null)))}>
            Remove
          </button>
        )}
      </h4>
      <div className="relight-looks" role="group" aria-label="Light set-ups">
        <button type="button" className={'retouch-look' + (!r ? ' on' : '')} aria-pressed={!r} onClick={() => edit(withClip(c.id, (cc) => void setRelight(cc, null)))}>
          None
        </button>
        {RELIGHT_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={'retouch-look relight-look' + (r?.preset === p.id ? ' on' : '')}
            aria-pressed={r?.preset === p.id}
            data-preset={p.id}
            onClick={() => edit(withClip(c.id, (cc) => void setRelight(cc, p.id)))}
          >
            <i style={{ background: p.color }} />
            {p.name}
          </button>
        ))}
      </div>
      {!r ? (
        <p className="kf-hint">Adds a light to the picture: pick a set-up, then drag the light where you want it.</p>
      ) : (
        <>
          <div
            ref={pad}
            className="relight-pad"
            data-testid="relight-pad"
            role="slider"
            aria-label="Light position"
            aria-valuetext={`${Math.round(r.x * 100)}% across, ${Math.round(r.y * 100)}% down`}
            tabIndex={0}
            style={{ aspectRatio: String(Math.max(0.4, Math.min(2.5, aspect))), width: aspect < 1.3 ? `${Math.round(Math.max(0.4, aspect) * 160)}px` : '100%', background: `radial-gradient(circle at ${r.x * 100}% ${r.y * 100}%, ${r.color} 0%, transparent ${Math.round(r.size * 70)}%), #1b1c22` }}
            onPointerDown={(e) => {
              (e.target as Element).setPointerCapture?.(e.pointerId);
              beginGesture();
              moveTo(e);
            }}
            onPointerMove={(e) => {
              if (e.buttons & 1) moveTo(e);
            }}
            onPointerUp={() => endGesture()}
            onPointerCancel={() => endGesture()}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 0.1 : 0.02;
              const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
              const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
              if (!dx && !dy) return;
              e.preventDefault();
              e.stopPropagation();
              edit(withClip(c.id, (cc) => {
                setRelightValue(cc, 'x', (cc.relight?.x ?? 0.5) + dx);
                setRelightValue(cc, 'y', (cc.relight?.y ?? 0.5) + dy);
              }));
            }}
          >
            <span className="relight-dot" style={{ left: `${Math.max(0, Math.min(1, r.x)) * 100}%`, top: `${Math.max(0, Math.min(1, r.y)) * 100}%`, background: r.color }} />
          </div>
          <ColorField label="Light colour" value={r.color} apply={(d, v) => withClip(c.id, (cc) => void setRelightValue(cc, 'color', v))(d)} />
          <SliderField label="Brightness" value={r.strength} min={0} max={1} step={0.01} {...pct} apply={(d, v) => withClip(c.id, (cc) => void setRelightValue(cc, 'strength', v))(d)} />
          <SliderField label="Light size" value={r.size} min={RELIGHT_SIZE_MIN} max={RELIGHT_SIZE_MAX} step={0.01} {...pct} apply={(d, v) => withClip(c.id, (cc) => void setRelightValue(cc, 'size', v))(d)} />
          <SliderField label="Darken the rest" value={r.ambient} min={0} max={1} step={0.01} {...pct} apply={(d, v) => withClip(c.id, (cc) => void setRelightValue(cc, 'ambient', v))(d)} />
          <h4 className="toggle-head">
            <span className="h4-title">Light the person</span>
            <Switch label="Light the person" on={!!r.person} disabled={!matte && !r.person} onClick={() => edit(withClip(c.id, (cc) => void setRelightValue(cc, 'person', !r.person)))} />
          </h4>
          <p className="kf-hint" data-testid="relight-person-hint">
            {matte
              ? 'The light falls mainly on the person, and less on what is behind them.'
              : 'Run Remove background on this clip once, so Clipora knows where the person is. The light then falls mainly on them.'}
          </p>
        </>
      )}
    </div>
  );
}
