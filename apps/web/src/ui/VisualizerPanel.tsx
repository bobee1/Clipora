import { useEffect, useRef, useState } from 'react';
import {
  BANDS_MAX,
  BANDS_MIN,
  clipById,
  normalizeVisualizer,
  setVisualizer,
  VISUALIZER_COLORS,
  VISUALIZER_STYLES,
  type Clip,
  type ClipVisualizer,
  type VisualizerStyle,
} from '@clipora/core';
import { drawShapes } from '../engine/visualizer';
import { useEditor } from '../state/editor';
import { addVisualizer, fitVisualizerToSound, followable, setVisualizerStyle, setVisualizerValue } from '../state/visualizerActions';
import { ColorField, SliderField } from './controls';
import { endDrag, startDrag } from './dnd';

/** Made-up levels for a tile: a few soft peaks that drift, so each style can be seen moving. */
function demoLevels(n: number, t: number): Float32Array {
  return Float32Array.from({ length: n }, (_, i) => {
    const x = i / n;
    const a = 0.55 + 0.4 * Math.sin(t * 5.1 + x * 9);
    const b = 0.5 + 0.5 * Math.sin(t * 3.3 - x * 14);
    return Math.max(0.06, Math.min(1, (a * 0.6 + b * 0.5) * (1 - x * 0.45)));
  });
}

function demoWave(n: number, t: number): Float32Array {
  return Float32Array.from({ length: n }, (_, i) => {
    const x = i / n;
    return 0.6 * Math.sin(x * 20 + t * 8) * Math.sin(x * Math.PI) * (0.6 + 0.4 * Math.sin(t * 3 + x * 5));
  });
}

/** A small canvas that shows a style; it moves while the pointer is on it. */
function StylePreview({ style, w, h, play }: { style: VisualizerStyle; w: number; h: number; play: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr;
    cv.height = h * dpr;
    const v = { ...normalizeVisualizer({ style }), bands: style === 'ring' ? 28 : 14, glow: false };
    let raf = 0;
    const t0 = performance.now();
    const frame = () => {
      const t = play ? (performance.now() - t0) / 1000 : 0.4;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.translate(w / 2, h / 2);
      const bw = style === 'ring' ? h : w * 0.86;
      const bh = style === 'ring' ? h : h * 0.7;
      drawShapes(ctx, v, style === 'wave' ? null : demoLevels(v.bands, t), style === 'wave' ? demoWave(48, t) : null, bw, bh);
      if (play) raf = requestAnimationFrame(frame);
    };
    frame();
    return () => cancelAnimationFrame(raf);
  }, [style, w, h, play]);
  return <canvas ref={ref} style={{ width: w, height: h }} aria-hidden="true" />;
}

function StyleTile({ id, name, hint }: { id: VisualizerStyle; name: string; hint: string }) {
  const [hover, setHover] = useState(false);
  return (
    <button
      type="button"
      className="vis-tile"
      aria-label={`Add visualizer: ${name}`}
      title={`${hint}. Click to add at the playhead, or drag onto the timeline`}
      data-vis={id}
      draggable
      onDragStart={(e) => startDrag(e, { type: 'visualizer', style: id })}
      onDragEnd={endDrag}
      onClick={() => addVisualizer(id)}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
    >
      <StylePreview style={id} w={104} h={52} play={hover} />
      <span>{name}</span>
    </button>
  );
}

/** The Audio panel's Visualizer section: styles to add. */
export function VisualizerGallery() {
  return (
    <div data-testid="vis-gallery">
      <div className="subhead">Audio visualizer</div>
      <p className="muted" style={{ margin: '0 0 8px' }}>
        Shapes that move with the music and voices. It follows all the sound from the playhead on; pick one sound for it in its settings.
      </p>
      <div className="vis-grid">
        {VISUALIZER_STYLES.map((s) => (
          <StyleTile key={s.id} {...s} />
        ))}
      </div>
    </div>
  );
}

const pct = (v: number) => Math.round(v * 100);

/** A visualizer clip's settings in the inspector. */
export function VisualizerSection({ c }: { c: Clip }) {
  const project = useEditor((s) => s.project);
  useEditor((s) => s.mediaVersion);
  const v = normalizeVisualizer(c.visualizer);
  const sources = followable(project);
  const missing = v.source !== 'all' && !clipById(project, v.source);
  const set = (patch: Partial<ClipVisualizer>) => setVisualizerValue(c.id, patch);
  const apply = (patch: (x: ClipVisualizer, n: number | string) => Partial<ClipVisualizer>) => (d: import('@clipora/core').Project, n: number | string) => {
    const cc = clipById(d, c.id);
    if (cc) setVisualizer(cc, patch(normalizeVisualizer(cc.visualizer), n));
  };
  return (
    <div className="insp-section" data-testid="vis-settings">
      <h4>Visualizer</h4>
      <div className="retouch-looks" role="group" aria-label="Visualizer style">
        {VISUALIZER_STYLES.map((s) => (
          <button
            key={s.id}
            type="button"
            className={'retouch-look' + (v.style === s.id ? ' on' : '')}
            aria-pressed={v.style === s.id}
            data-vis-style={s.id}
            title={s.hint}
            onClick={() => setVisualizerStyle(c.id, s.id)}
          >
            {s.name}
          </button>
        ))}
      </div>
      <div className="field">
        <span>Follows</span>
        <select className="input" aria-label="Sound it follows" value={missing ? 'all' : v.source} onChange={(e) => set({ source: e.target.value })}>
          <option value="all">All sound</option>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      {missing && <p className="kf-hint">The clip it followed is gone, so it follows all sound.</p>}
      <div className="btn-row">
        <button className="btn small" onClick={() => fitVisualizerToSound(c.id)} title="Start and end it with the sound it follows">
          Fit to the sound
        </button>
      </div>
      <div className="vis-swatches" role="group" aria-label="Colour pairs">
        {VISUALIZER_COLORS.map(([a, b]) => (
          <button
            key={a + b}
            type="button"
            className={'vis-swatch' + (v.color === a && (v.color2 ?? a) === b ? ' on' : '')}
            aria-label={`Colours ${a} to ${b}`}
            style={{ background: `linear-gradient(90deg, ${a}, ${b})` }}
            onClick={() => set({ color: a, color2: b })}
          />
        ))}
      </div>
      <ColorField label="Colour" value={v.color} apply={apply((_, n) => ({ color: String(n) }))} />
      <ColorField label="Blends to" value={v.color2 ?? v.color} apply={apply((_, n) => ({ color2: String(n) }))} />
      {v.style !== 'wave' && (
        <SliderField label={v.style === 'dots' ? 'Columns' : 'Bars'} value={v.bands} min={BANDS_MIN} max={BANDS_MAX} step={1} apply={apply((_, n) => ({ bands: Number(n) }))} />
      )}
      <SliderField
        label="Sensitivity"
        value={v.sensitivity}
        min={0.25}
        max={3}
        step={0.05}
        suffix="%"
        toDisplay={pct}
        fromDisplay={(x) => x / 100}
        apply={apply((_, n) => ({ sensitivity: Number(n) }))}
      />
      {v.style !== 'wave' && (
        <SliderField label="Fall back" value={v.smooth} min={0} max={1} step={0.05} suffix="%" toDisplay={pct} fromDisplay={(x) => x / 100} apply={apply((_, n) => ({ smooth: Number(n) }))} />
      )}
      <div className="field switch-field">
        <span>Glow</span>
        <button type="button" role="switch" aria-checked={!!v.glow} aria-label="Glow" className={'switch' + (v.glow ? ' on' : '')} onClick={() => set({ glow: !v.glow })}>
          <span />
        </button>
      </div>
      {!sources.length && <p className="kf-hint">There is no sound in the project yet, so it lies flat. Add music or a video with sound.</p>}
    </div>
  );
}
