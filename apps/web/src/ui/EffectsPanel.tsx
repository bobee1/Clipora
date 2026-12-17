import { useEffect, useRef, useState } from 'react';
import { AREA_PRESETS, EFFECT_CATEGORIES, EFFECTS, clipById, effectById, type Clip, type EffectCategory } from '@clipora/core';
import { EffectAreaSection } from './EffectAreaPanel';
import { editor, useEditor } from '../state/editor';
import { addAreaEffect, changeEffect, pickEffect, setEffectValue } from '../state/layerActions';
import { deleteSelection } from '../state/actions';
import { effectPass } from '../engine/effects';
import { endDrag, startDrag } from './dnd';
import { SliderField } from './controls';
import { samplePhoto } from './GradePanel';

const TW = 160;
const TH = 90;
/** The moment a tile shows at rest; a few pulsing effects get the moment their pulse peaks. */
const STILL_AT: Record<string, number> = { strobe: 0.61, heartbeat: 0.6, 'zoom-pulse': 0.31 };
const stillFor = (id: string) => STILL_AT[id] ?? 1.3;

function paint(canvas: HTMLCanvasElement, index: number, time: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const src = samplePhoto();
  const out = effectPass(src, canvas.width, canvas.height, index, 0.75, 0.5, time);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(out ?? src, 0, 0, canvas.width, canvas.height);
}

/** A tile for Mosaic or Blur area: the sample picture with the effect in an area in the middle. */
function AreaTile({ id, name, effect, shape }: { id: string; name: string; effect: string; shape: 'rect' | 'ellipse' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const src = samplePhoto();
    const out = effectPass(src, cv.width, cv.height, EFFECTS.findIndex((x) => x.id === effect), 0.8, 0.5, 1);
    ctx.drawImage(src, 0, 0, cv.width, cv.height);
    if (!out) return;
    ctx.save();
    ctx.beginPath();
    const w = cv.height * 0.55, h = cv.height * 0.55;
    if (shape === 'ellipse') ctx.ellipse(cv.width / 2, cv.height / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    else ctx.rect(cv.width / 2 - w / 2, cv.height / 2 - h / 2, w, h);
    ctx.clip();
    ctx.drawImage(out, 0, 0, cv.width, cv.height);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 2;
    ctx.stroke();
  }, [effect, shape]);
  return (
    <button
      type="button"
      className="tr-tile look-tile"
      aria-label={`Area effect: ${name}`}
      title={`${name}: hides part of the picture. Click to add at the playhead, then move and size the box on the preview`}
      data-area-effect={id}
      onClick={() => addAreaEffect(id)}
    >
      <canvas ref={ref} width={TW * 2} height={TH * 2} />
      <span className="tr-name">{name}</span>
    </button>
  );
}

function EffectTile({ id, name, index, on }: { id: string; name: string; index: number; on: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const raf = useRef(0);
  useEffect(() => {
    if (ref.current) paint(ref.current, index, stillFor(id));
    return () => cancelAnimationFrame(raf.current);
  }, [index, id]);
  const start = () => {
    cancelAnimationFrame(raf.current);
    const t0 = performance.now();
    const step = (now: number) => {
      if (ref.current) paint(ref.current, index, stillFor(id) + (now - t0) / 1000);
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };
  const stop = () => {
    cancelAnimationFrame(raf.current);
    if (ref.current) paint(ref.current, index, stillFor(id));
  };
  return (
    <button
      type="button"
      className={'tr-tile look-tile' + (on ? ' on' : '')}
      aria-pressed={on}
      aria-label={`Effect: ${name}`}
      title={`${name}: click to add at the playhead, or drag onto the timeline`}
      draggable
      data-effect={id}
      onDragStart={(e) => startDrag(e, { type: 'effect', id })}
      onDragEnd={endDrag}
      onClick={() => pickEffect(id)}
      onPointerEnter={start}
      onPointerLeave={stop}
      onFocus={start}
      onBlur={stop}
    >
      <canvas ref={ref} width={TW * 2} height={TH * 2} />
      <span className="tr-name">{name}</span>
    </button>
  );
}

export function EffectsTab() {
  const [cat, setCat] = useState<EffectCategory | 'All'>('All');
  const current = useEditor((s) => {
    if (s.selection.length !== 1) return null;
    const c = clipById(s.project, s.selection[0]!);
    return c?.kind === 'effect' ? c.effect?.id ?? null : null;
  });
  const list = cat === 'All' ? EFFECTS : EFFECTS.filter((f) => f.category === cat);
  return (
    <div className="asset-content" style={{ padding: 12 }}>
      <p className="kf-hint" style={{ marginTop: 0, marginBottom: 10 }}>
        {current
          ? 'Click an effect to swap the selected one. Drag one onto the timeline to add another.'
          : 'Click an effect to add it at the playhead, or drag it onto the timeline. It changes everything below it while it plays. Hover to preview.'}
      </p>
      <h4 className="fx-group-title">Hide part of the picture</h4>
      <div className="tr-grid" data-testid="area-effects">
        {AREA_PRESETS.map((a) => (
          <AreaTile key={a.id} id={a.id} name={a.name} effect={a.effect} shape={a.shape} />
        ))}
      </div>
      <h4 className="fx-group-title">All effects</h4>
      <div className="chips" role="tablist" aria-label="Effect groups">
        {(['All', ...EFFECT_CATEGORIES] as const).map((c) => (
          <button key={c} type="button" role="tab" aria-selected={cat === c} className={'chip' + (cat === c ? ' on' : '')} onClick={() => setCat(c)}>
            {c}
          </button>
        ))}
      </div>
      <div className="tr-grid">
        {list.map((f) => (
          <EffectTile key={f.id} id={f.id} name={f.name} index={EFFECTS.indexOf(f)} on={current === f.id} />
        ))}
      </div>
    </div>
  );
}

/** The inspector's Effect tab for an effect clip. */
export function EffectSection({ c }: { c: Clip }) {
  const def = effectById(c.effect?.id);
  if (!c.effect || !def) return null;
  return (
    <div className="insp-section">
      <h4>Effect</h4>
      <p className="grade-name">{def.name}</p>
      <p className="kf-hint layer-hint">
        {c.effect.area
          ? 'Changes what is below it, inside its area, while it plays. Move and size the area on the preview, and trim the clip to set when.'
          : 'Changes everything below it on the timeline while it plays. Trim the clip to set when.'}
      </p>
      <SliderField
        label="Strength"
        value={c.effect.intensity}
        min={0}
        max={1}
        step={0.01}
        toDisplay={(v) => v * 100}
        fromDisplay={(v) => v / 100}
        suffix="%"
        apply={(d, v) => setEffectValue(c.id, 'intensity', v)(d)}
      />
      {def.moves && (
        <SliderField
          label="Speed"
          value={c.effect.speed}
          min={0}
          max={1}
          step={0.01}
          toDisplay={(v) => v * 100}
          fromDisplay={(v) => v / 100}
          apply={(d, v) => setEffectValue(c.id, 'speed', v)(d)}
        />
      )}
      <label className="field">
        <span>Effect</span>
        <select className="input" aria-label="Effect" value={c.effect.id} onChange={(e) => changeEffect(c.id, e.target.value)}>
          {EFFECT_CATEGORIES.map((cat) => (
            <optgroup key={cat} label={cat}>
              {EFFECTS.filter((x) => x.category === cat).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <EffectAreaSection c={c} />
      <div className="tr-actions">
        <button className="btn" onClick={() => editor.set({ assetTab: 'effects' })}>
          Browse effects
        </button>
        <button className="btn" onClick={deleteSelection}>
          Delete
        </button>
      </div>
    </div>
  );
}
