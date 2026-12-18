import { useEffect, useRef, useState } from 'react';
import {
  ADJUST_INFO,
  FILTER_CATEGORIES,
  FILTERS,
  NEUTRAL_GRADE,
  adjustValue,
  canGrade,
  clipById,
  filterById,
  fullGrade,
  hasAdjust,
  hasHsl,
  hasCurves,
  type AdjustKey,
  type Clip,
  type FilterCategory,
  valueAt,
} from '@clipora/core';
import { editor, getPlayhead, useEditor } from '../state/editor';
import { setPropAt } from '../state/keys';
import {
  adjustToAll,
  applyAdjustPreset,
  applyFilter,
  deletePreset,
  filterToAll,
  gradeTarget,
  loadPresets,
  removeFilter,
  resetClipAdjust,
  savePreset,
  type AdjustValues,
  type SavedPreset,
} from '../state/gradeActions';
import { gradePicture, type Grade } from '../engine/grade';
import { addAdjustLayer } from '../state/layerActions';
import { endDrag, startDrag } from './dnd';
import { SliderField } from './controls';
import { kfControl, localT, withClip } from './kf';
import { KeyCurveField } from './CurveEditor';
import { HslSection } from './HslPanel';
import { CurvesSection } from './ToneCurves';
import { WheelsSection } from './ColorWheels';
import { LutSection } from './LutPanel';
import { AutoColorSection } from './AutoColorPanel';

const TW = 160;
const TH = 90;

/** A small made-up photo for the tiles: sky, sun, hills, water and a warm shape, so every look reads. */
let sample: HTMLCanvasElement | null = null;
export function samplePhoto(): HTMLCanvasElement {
  if (sample) return sample;
  const c = document.createElement('canvas');
  c.width = TW * 2;
  c.height = TH * 2;
  const g = c.getContext('2d')!;
  g.scale(2, 2);
  const sky = g.createLinearGradient(0, 0, 0, TH * 0.6);
  sky.addColorStop(0, '#5fa8e8');
  sky.addColorStop(1, '#f6d6a8');
  g.fillStyle = sky;
  g.fillRect(0, 0, TW, TH);
  g.fillStyle = '#fff4cf';
  g.beginPath();
  g.arc(TW * 0.72, TH * 0.3, 11, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#4f8f4a';
  g.beginPath();
  g.moveTo(0, TH * 0.62);
  g.quadraticCurveTo(TW * 0.3, TH * 0.38, TW * 0.62, TH * 0.6);
  g.lineTo(TW, TH * 0.55);
  g.lineTo(TW, TH);
  g.lineTo(0, TH);
  g.fill();
  g.fillStyle = '#2f6d8f';
  g.fillRect(0, TH * 0.74, TW, TH * 0.26);
  g.fillStyle = '#e8b48c';
  g.beginPath();
  g.arc(TW * 0.26, TH * 0.58, 9, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#d9483b';
  g.fillRect(TW * 0.2, TH * 0.66, 13, 18);
  g.fillStyle = '#1c1d22';
  g.fillRect(TW * 0.84, TH * 0.6, 8, 22);
  return c;
}

/** Paints the sample photo through a grade into a tile's canvas. */
function paintTile(canvas: HTMLCanvasElement, grade: Grade) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const src = samplePhoto();
  const out = gradePicture(src, src.width, src.height, canvas.width, canvas.height, grade, 1);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(out ?? src, 0, 0, canvas.width, canvas.height);
}

const adjustGrade = (v: AdjustValues): Grade => ({ filter: null, intensity: 0, adjust: { ...NEUTRAL_GRADE, ...v } });

function LookTile({
  label,
  grade,
  on,
  onPick,
  drag,
  data,
  extra,
}: {
  label: string;
  grade: Grade;
  on: boolean;
  onPick: () => void;
  drag?: (e: React.DragEvent) => void;
  data?: string;
  extra?: React.ReactNode;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = JSON.stringify(grade);
  useEffect(() => {
    if (ref.current) paintTile(ref.current, grade);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="look-tile-wrap">
      <button
        type="button"
        className={'tr-tile look-tile' + (on ? ' on' : '')}
        aria-pressed={on}
        aria-label={label}
        title={label}
        data-look={data}
        draggable={!!drag}
        onDragStart={drag}
        onDragEnd={drag ? endDrag : undefined}
        onClick={onPick}
      >
        <canvas ref={ref} width={TW * 2} height={TH * 2} />
        <span className="tr-name">{label.replace(/^(Filter|Adjust preset): /, '')}</span>
      </button>
      {extra}
    </div>
  );
}

/** Which clip the panels act on, for showing what is already applied. */
function useTargetId(kind: 'filter' | 'adjust'): string | null {
  return useEditor(() => gradeTarget(kind)?.id ?? null);
}

const PRESETS_EVENT = 'clipora-presets';
function usePresets(): SavedPreset[] {
  const [list, setList] = useState<SavedPreset[]>(() => loadPresets());
  useEffect(() => {
    const f = () => setList(loadPresets());
    window.addEventListener(PRESETS_EVENT, f);
    return () => window.removeEventListener(PRESETS_EVENT, f);
  }, []);
  return list;
}
const presetsChanged = () => window.dispatchEvent(new Event(PRESETS_EVENT));

export function FiltersTab() {
  const [cat, setCat] = useState<FilterCategory | 'All'>('All');
  const targetId = useTargetId('filter');
  const current = useEditor((s) => (targetId ? clipById(s.project, targetId)?.filter?.id ?? null : null));
  const list = cat === 'All' ? FILTERS : FILTERS.filter((f) => f.category === cat);
  return (
    <div className="asset-content" style={{ padding: 12 }}>
      <p className="kf-hint" style={{ marginTop: 0, marginBottom: 10 }}>
        {targetId
          ? 'Click a filter to put it on the selected clip. Drag one onto any clip on the timeline.'
          : 'Select a clip to filter just that clip. With nothing selected, a filter goes on the timeline as a layer that colours everything below it.'}
      </p>
      <div className="chips" role="tablist" aria-label="Filter groups">
        {(['All', ...FILTER_CATEGORIES] as const).map((c) => (
          <button key={c} type="button" role="tab" aria-selected={cat === c} className={'chip' + (cat === c ? ' on' : '')} onClick={() => setCat(c)}>
            {c}
          </button>
        ))}
      </div>
      <div className="tr-grid">
        <LookTile
          label="Filter: None"
          data="none"
          grade={adjustGrade({})}
          on={!current && !!targetId}
          onPick={() => {
            const t = gradeTarget('filter');
            if (t) removeFilter(t.id);
          }}
        />
        {list.map((f) => (
          <LookTile
            key={f.id}
            label={`Filter: ${f.name}`}
            data={f.id}
            grade={{ filter: fullGrade(f.grade), intensity: 1, adjust: NEUTRAL_GRADE }}
            on={current === f.id}
            onPick={() => applyFilter(f.id)}
            drag={(e) => startDrag(e, { type: 'filter', id: f.id })}
          />
        ))}
      </div>
    </div>
  );
}

const QUICK: { name: string; values: AdjustValues }[] = [
  { name: 'Brighten', values: { exposure: 0.22, shadows: 0.15 } },
  { name: 'Darken', values: { exposure: -0.22, highlights: -0.1 } },
  { name: 'Warm', values: { temperature: 0.35 } },
  { name: 'Cool', values: { temperature: -0.35 } },
  { name: 'Punchy', values: { contrast: 0.25, saturation: 0.25 } },
  { name: 'Soft', values: { contrast: -0.2, fade: 0.2 } },
  { name: 'Lift shadows', values: { shadows: 0.45 } },
  { name: 'Tame highlights', values: { highlights: -0.45 } },
  { name: 'Dark edges', values: { vignette: 0.55 } },
  { name: 'Film grain', values: { grain: 0.45 } },
  { name: 'Crisp', values: { sharpen: 0.55, contrast: 0.08 } },
  { name: 'Muted', values: { saturation: -0.4 } },
];

/** The Adjust values of a clip at the playhead, without the zeros. */
function valuesOf(c: Clip): AdjustValues {
  const lt = localT(c, getPlayhead());
  const out: AdjustValues = {};
  for (const a of ADJUST_INFO) {
    const v = adjustValue(c, a.key, lt);
    if (Math.abs(v) > 1e-4) out[a.key] = Math.round(v * 100) / 100;
  }
  return out;
}

export function AdjustTab() {
  const saved = usePresets();
  const targetId = useTargetId('adjust');
  const target = useEditor((s) => (targetId ? clipById(s.project, targetId) : undefined));
  return (
    <div className="asset-content" style={{ padding: 12 }}>
      <p className="kf-hint" style={{ marginTop: 0, marginBottom: 10 }}>
        {targetId
          ? 'One-tap settings for the selected clip. Fine-tune them in the Adjust tab on the right.'
          : 'With nothing selected, a preset goes on the timeline as an adjustment layer over everything below it.'}
      </p>
      <button type="button" className="btn primary add-layer" onClick={() => addAdjustLayer()}>
        Add adjustment layer
      </button>
      <div className="subhead">Quick adjust</div>
      <div className="tr-grid">
        {QUICK.map((q) => (
          <LookTile key={q.name} label={`Adjust preset: ${q.name}`} data={'quick-' + q.name} grade={adjustGrade(q.values)} on={false} onPick={() => applyAdjustPreset(q.values)} />
        ))}
      </div>
      <div className="subhead" style={{ marginTop: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        My presets
        <button
          className="btn small"
          disabled={!target || !hasAdjust(target)}
          onClick={() => {
            if (!target) return;
            if (savePreset(valuesOf(target))) presetsChanged();
          }}
        >
          Save current
        </button>
      </div>
      {!saved.length && <p className="kf-hint">Adjust a clip, then save its settings here to use them again on other clips.</p>}
      <div className="tr-grid">
        {saved.map((p) => (
          <LookTile
            key={p.id}
            label={`Adjust preset: ${p.name}`}
            data={'saved-' + p.id}
            grade={adjustGrade(p.values)}
            on={false}
            onPick={() => applyAdjustPreset(p.values)}
            extra={
              <button
                type="button"
                className="look-del"
                aria-label={`Delete ${p.name}`}
                title={`Delete ${p.name}`}
                onClick={() => {
                  deletePreset(p.id);
                  presetsChanged();
                }}
              >
                ×
              </button>
            }
          />
        ))}
      </div>
    </div>
  );
}

const GROUPS: { id: 'light' | 'color' | 'effects'; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'color', label: 'Color' },
  { id: 'effects', label: 'Effects' },
];

/** The inspector's Adjust tab: the clip's filter and its sliders. */
export function AdjustSection({ c, t }: { c: Clip; t: number }) {
  const fps = useEditor((s) => s.project.fps);
  const isClip = canGrade(c);
  if (!isClip && c.kind !== 'filter' && c.kind !== 'adjust') return null;
  const showFilter = isClip || c.kind === 'filter';
  const showSliders = isClip || c.kind === 'adjust';
  const lt = localT(c, t);
  const def = filterById(c.filter?.id);
  const set = (key: AdjustKey | 'filter') => (d: Parameters<ReturnType<typeof withClip>>[0], v: number) =>
    withClip(c.id, (cc) => setPropAt(cc, key, getPlayhead(), d.fps, v))(d);
  return (
    <>
      {!isClip && (
        <p className="kf-hint layer-hint">
          This {c.kind === 'filter' ? 'filter' : 'adjustment'} layer changes everything below it on the timeline while it plays. Trim it to set when.
        </p>
      )}
      {isClip && <AutoColorSection key={'ac' + c.id} c={c} />}
      {showFilter && <div className="insp-section grade-section">
        <h4>Filter</h4>
        {def && c.filter ? (
          <>
            <p className="grade-name">{def.name}</p>
            <SliderField
              label="Intensity"
              value={Math.max(0, Math.min(1, valueAt(c.filter.intensity, lt)))}
              min={0}
              max={1}
              step={0.01}
              toDisplay={(v) => v * 100}
              fromDisplay={(v) => v / 100}
              suffix="%"
              apply={set('filter')}
              keyframe={kfControl(c, 'filter', t, fps)}
            />
            <KeyCurveField c={c} t={t} props={['filter']} />
            <div className="tr-actions">
              <button className="btn" onClick={() => editor.set({ assetTab: 'filters' })}>
                Change
              </button>
              {isClip && (
                <button className="btn" onClick={() => filterToAll(c.id)}>
                  Apply to all
                </button>
              )}
              <button className="btn" onClick={() => removeFilter(c.id)}>
                {isClip ? 'Remove' : 'Delete layer'}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="kf-hint">No filter yet.</p>
            <button className="btn" onClick={() => editor.set({ assetTab: 'filters' })}>
              Browse filters
            </button>
          </>
        )}
      </div>}
      {showSliders && GROUPS.map((g) => (
        <div className="insp-section grade-section" key={g.id}>
          <h4>{g.label}</h4>
          {ADJUST_INFO.filter((a) => a.group === g.id).map((a) => (
            <SliderField
              key={a.key}
              label={a.label}
              value={adjustValue(c, a.key, lt)}
              min={a.min}
              max={a.max}
              step={0.01}
              toDisplay={(v) => v * 100}
              fromDisplay={(v) => v / 100}
              apply={set(a.key)}
              keyframe={kfControl(c, a.key, t, fps)}
            />
          ))}
          <KeyCurveField c={c} t={t} props={ADJUST_INFO.filter((a) => a.group === g.id).map((a) => a.key)} />
        </div>
      )).flatMap((el, i) => (GROUPS[i]!.id === 'color' ? [el, <HslSection key="hsl" c={c} />, <CurvesSection key="curves" c={c} />, <WheelsSection key="wheels" c={c} />, <LutSection key="lut" c={c} />] : [el]))}
      {showSliders && <div className="insp-section">
        <div className="tr-actions">
          <button className="btn" disabled={!hasAdjust(c) && !hasHsl(c) && !hasCurves(c) && !c.lut && !c.wheels} onClick={() => resetClipAdjust(c.id)}>
            Reset
          </button>
          {isClip && (
            <button className="btn" onClick={() => adjustToAll(c.id)}>
              Apply to all
            </button>
          )}
          <button
            className="btn"
            disabled={!hasAdjust(c)}
            onClick={() => {
              if (savePreset(valuesOf(c))) {
                presetsChanged();
                editor.set({ assetTab: 'adjust' });
              }
            }}
          >
            Save as preset
          </button>
        </div>
      </div>}
    </>
  );
}
