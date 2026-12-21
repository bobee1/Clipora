import { useEffect, useMemo, useState } from 'react';
import { BEAT_COLOR_SETS, beatColorSetOf, DEFAULT_BEAT_HITS, velocityMarks, type BeatHitOptions, type Clip } from '@clipora/core';
import { useEditor } from '../state/editor';
import { musicClips } from '../state/beatSyncActions';
import { applyBeatHits, applyBeatHitsToAllText, removeBeatHits, velocityBeats } from '../state/velocityActions';
import { PlainSlider } from './controls';

/** Remembered between clips, so the next clip gets the same hits. */
let last: BeatHitOptions = { ...DEFAULT_BEAT_HITS };

/**
 * The Animation tab's On the beat part: a zoom punch, a shake or a white flash on each beat of the music (or a
 * steady tempo), to go with a velocity edit or on its own.
 */
export function BeatHitsSection({ c }: { c: Clip }) {
  const project = useEditor((s) => s.project);
  const music = useMemo(() => musicClips(project).filter((m) => m.id !== c.id), [project, c.id]);
  const saved = c.beatHits;
  const on = !!saved;
  const [o, setO] = useState<BeatHitOptions>(() => {
    if (saved) return { zoom: saved.zoom, shake: saved.shake, flash: saved.flash, glitch: saved.glitch ?? 0, bounce: saved.bounce ?? 0, colors: saved.colors, every: saved.every, source: saved.source, bpm: saved.bpm ?? last.bpm };
    const src = c.velocity ? c.velocity.source : last.source && music.some((m) => m.id === last.source) ? last.source : (music[0]?.id ?? null);
    return { ...last, source: src, bpm: c.velocity?.bpm ?? last.bpm, every: c.velocity?.every ?? last.every };
  });
  useEffect(() => {
    if (saved) setO({ zoom: saved.zoom, shake: saved.shake, flash: saved.flash, glitch: saved.glitch ?? 0, bounce: saved.bounce ?? 0, colors: saved.colors, every: saved.every, source: saved.source, bpm: saved.bpm ?? last.bpm });
  }, [c.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const source = o.source && music.some((m) => m.id === o.source) ? o.source : null;
  const b = useMemo(() => velocityBeats(project, c, source, o.bpm ?? 120), [project, c, source, o.bpm]);
  const count = b.beats ? velocityMarks(c.start, c.duration, b.beats, o.every).length : 0;
  const text = c.kind === 'text';
  const anything = text ? o.zoom > 0 || o.shake > 0 || (o.bounce ?? 0) > 0 || !!o.colors?.length : o.zoom > 0 || o.shake > 0 || o.flash > 0 || (o.glitch ?? 0) > 0;
  const set = beatColorSetOf(o.colors);
  const change = (patch: Partial<BeatHitOptions>, apply = on) => {
    const next = { ...o, source, ...patch };
    setO(next);
    last = next;
    const some = text
      ? next.zoom > 0 || next.shake > 0 || (next.bounce ?? 0) > 0 || !!next.colors?.length
      : next.zoom > 0 || next.shake > 0 || next.flash > 0 || (next.glitch ?? 0) > 0;
    if (apply && some) applyBeatHits(c.id, next);
    else if (apply) removeBeatHits(c.id);
  };
  return (
    <div className="insp-section beat-hits" data-testid="beat-hits">
      <h4 className="toggle-head">
        <span className="h4-title">On the beat</span>
        {on && <span className="anim-dot" aria-label="set" />}
      </h4>
      <p className="kf-hint">{text ? 'The text pops, bounces, shakes or changes colour on each beat.' : 'A zoom punch, a shake, a white flash or a glitch on each beat.'}</p>
      <PlainSlider label={text ? 'Pop' : 'Zoom'} ariaLabel="Beat zoom" value={o.zoom} min={0} max={100} step={5} show={(x) => (x ? `${x}` : 'Off')} set={(x) => change({ zoom: x })} />
      {text && <PlainSlider label="Bounce" ariaLabel="Beat bounce" value={o.bounce ?? 0} min={0} max={100} step={5} show={(x) => (x ? `${x}` : 'Off')} set={(x) => change({ bounce: x })} />}
      <PlainSlider label="Shake" ariaLabel="Beat shake" value={o.shake} min={0} max={100} step={5} show={(x) => (x ? `${x}` : 'Off')} set={(x) => change({ shake: x })} />
      {!text && <PlainSlider label="Flash" ariaLabel="Beat flash" value={o.flash} min={0} max={100} step={5} show={(x) => (x ? `${x}` : 'Off')} set={(x) => change({ flash: x })} />}
      {!text && <PlainSlider label="Glitch" ariaLabel="Beat glitch" value={o.glitch ?? 0} min={0} max={100} step={5} show={(x) => (x ? `${x}` : 'Off')} set={(x) => change({ glitch: x })} />}
      {text && (
        <div className="field">
          <span>Colour</span>
          <div className="seg beat-colors" role="group" aria-label="Colour on each beat">
            <button type="button" className={!set && !o.colors?.length ? 'on' : ''} aria-pressed={!o.colors?.length} onClick={() => change({ colors: undefined })}>
              Off
            </button>
            {BEAT_COLOR_SETS.map((cs) => (
              <button key={cs.id} type="button" className={set === cs.id ? 'on' : ''} aria-pressed={set === cs.id} data-colors={cs.id} title={cs.name} onClick={() => change({ colors: [...cs.colors] })}>
                {cs.colors.map((col) => (
                  <i key={col} className="beat-swatch" style={{ background: col }} />
                ))}
                <span className="sr-only">{cs.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <label className="field">
        <span>Follow</span>
        <select aria-label="Beats for the hits" value={source ?? 'tempo'} onChange={(e) => change({ source: e.target.value === 'tempo' ? null : e.target.value })}>
          {music.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
          <option value="tempo">A steady tempo</option>
        </select>
      </label>
      {source === null && (
        <label className="field">
          <span>Tempo</span>
          <span className="velocity-bpm">
            <input
              type="number"
              aria-label="Hits tempo in beats a minute"
              min={30}
              max={300}
              step={1}
              value={o.bpm ?? 120}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                if (n >= 30 && n <= 300) change({ bpm: n });
              }}
            />
            <span className="muted">beats a minute</span>
          </span>
        </label>
      )}
      <div className="field">
        <span>Use</span>
        <div className="seg" role="group" aria-label="Which beats to hit">
          {([1, 2, 4] as const).map((n) => (
            <button key={n} type="button" className={o.every === n ? 'on' : ''} aria-pressed={o.every === n} onClick={() => change({ every: n })}>
              {n === 1 ? 'Every beat' : n === 2 ? 'Every 2nd' : 'Every 4th'}
            </button>
          ))}
        </div>
      </div>
      <p className="kf-hint" data-testid="beat-hits-info">
        {b.beats
          ? count
            ? `${count} ${count === 1 ? 'hit' : 'hits'} in this clip.${on ? ' If you move the clip or the music, press Apply again to line them up.' : ''}`
            : 'No beats fall inside this clip. Move it under the music, or use a steady tempo.'
          : b.why === 'loading'
            ? 'The music is still loading.'
            : music.length
              ? 'No beats were found in that music. Try a steady tempo.'
              : 'Add music to follow its beats, or use a steady tempo.'}
      </p>
      <div className="velocity-actions">
        <button className="btn primary" data-testid="beat-hits-apply" disabled={!count || !anything} onClick={() => change({}, true)}>
          {on ? 'Apply again' : 'Apply on the beat'}
        </button>
        {on && (
          <button className="btn" data-testid="beat-hits-remove" onClick={() => removeBeatHits(c.id)}>
            Remove
          </button>
        )}
        {text && (
          <button className="btn" data-testid="beat-hits-all-text" disabled={!b.beats || !anything} onClick={() => applyBeatHitsToAllText(c.id, { ...o, source })}>
            Apply to all text
          </button>
        )}
      </div>
    </div>
  );
}
