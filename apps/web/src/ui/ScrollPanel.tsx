import {
  clipById,
  fitLength,
  isVertical,
  normalizeScroll,
  SCROLL_DIRS,
  SCROLL_SPEED,
  SCROLL_SPEED_MAX,
  SCROLL_SPEED_MIN,
  setScroll,
  type Clip,
  type TextScroll,
} from '@clipora/core';
import { edit, useEditor } from '../state/editor';
import { setScrollValue } from '../state/scrollActions';
import { baseSize } from '../engine/compositor';
import { ColorField, SliderField } from './controls';

const pct = (v: number) => Math.round(v * 100);

/** Rolling credits and tickers: which way the text moves, and how fast. */
export function ScrollSection({ c }: { c: Clip }) {
  const project = useEditor((s) => s.project);
  const s = normalizeScroll(c.text?.scroll);
  const set = (patch: Partial<TextScroll> | null) => setScrollValue(c.id, patch === null ? null : { ...(s ?? { dir: 'up' }), ...patch });
  const along = s && isVertical(s.dir) ? 'height' : 'width';
  const fitClip = () => {
    if (!s) return;
    const b = baseSize(project, c, null);
    const scale = c.transform.scale.value;
    const len = Math.round(fitLength(s, project.width, project.height, b.w * scale, b.h * scale) * 10) / 10;
    edit((d) => {
      const cc = clipById(d, c.id);
      if (cc) cc.duration = Math.max(0.5, len);
    });
  };
  return (
    <div className="insp-section" data-testid="scroll">
      <h4>Scroll</h4>
      <div className="retouch-looks" role="group" aria-label="Scroll direction">
        <button type="button" className={'retouch-look' + (!s ? ' on' : '')} aria-pressed={!s} onClick={() => set(null)}>
          Off
        </button>
        {SCROLL_DIRS.map((d) => (
          <button
            key={d.id}
            type="button"
            className={'retouch-look' + (s?.dir === d.id ? ' on' : '')}
            aria-pressed={s?.dir === d.id}
            data-scroll={d.id}
            title={isVertical(d.id) ? `Moves ${d.id} the frame, like credits` : `Runs ${d.id} across the frame, like a ticker`}
            onClick={() => set({ dir: d.id })}
          >
            {d.name}
          </button>
        ))}
      </div>
      {s && (
        <>
          <div className="field">
            <span>Timing</span>
            <div className="seg" role="group" aria-label="Scroll timing">
              <button type="button" className={s.fit !== false ? 'on' : ''} aria-pressed={s.fit !== false} onClick={() => set({ fit: true })} title="Comes in and leaves exactly over the clip">
                Fit the clip
              </button>
              <button type="button" className={s.fit === false ? 'on' : ''} aria-pressed={s.fit === false} onClick={() => set({ fit: false, speed: s.speed ?? SCROLL_SPEED })} title="Moves at the speed you set">
                Set speed
              </button>
            </div>
          </div>
          {s.fit === false && (
            <>
              <SliderField
                label="Speed"
                value={s.speed ?? SCROLL_SPEED}
                min={SCROLL_SPEED_MIN}
                max={SCROLL_SPEED_MAX}
                step={0.01}
                suffix="%"
                toDisplay={pct}
                fromDisplay={(x) => x / 100}
                apply={(d, v) => {
                  const cc = clipById(d, c.id);
                  if (cc) setScroll(cc, { ...s, speed: v });
                }}
              />
              <p className="kf-hint">How far it moves each second, as a share of the frame's {along}.</p>
              <div className="btn-row">
                <button className="btn small" onClick={fitClip} title="Sets the clip's length so the text passes once from edge to edge">
                  Make the clip fit
                </button>
              </div>
            </>
          )}
          {!isVertical(s.dir) && (
            <>
              <div className="field switch-field">
                <span>Strip behind</span>
                <button type="button" role="switch" aria-checked={!!s.band} aria-label="Strip behind" className={'switch' + (s.band ? ' on' : '')} onClick={() => set({ band: s.band ? null : '#c81e3a' })}>
                  <span />
                </button>
              </div>
              {s.band && (
                <ColorField
                  label="Strip colour"
                  value={s.band}
                  apply={(d, v) => {
                    const cc = clipById(d, c.id);
                    if (cc) setScroll(cc, { ...normalizeScroll(cc.text?.scroll)!, band: v });
                  }}
                />
              )}
            </>
          )}
        </>
      )}
      <p className="kf-hint">{s ? (isVertical(s.dir) ? 'The text rolls from one edge of the frame to the other; its place across stays where you put it.' : 'The text runs across the frame; its height stays where you put it.') : 'Make the text roll like credits or run across like a ticker.'}</p>
    </div>
  );
}
