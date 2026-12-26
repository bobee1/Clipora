import { clipLength } from '../state/prefs';
import { useEffect, useState } from 'react';
import {
  BORDER_COLORS,
  LAYOUTS,
  PIP_SPOTS,
  addClip,
  applyLayout,
  applyPip,
  canLayout,
  clipById,
  createClip,
  layoutById,
  layoutGroup,
  layoutOrder,
  removeLayout,
  setBorder,
  swapLayout,
  updateLayout,
  visualStackAt,
  type Clip,
  type Id,
  type LayoutDef,
  type LayoutOptions,
  type PipShape,
  type PipSize,
  type PipSpot,
  type Project,
  type SizeOf, wholeFrames } from '@clipora/core';
import { edit, editor, getPlayhead, onPlayhead, toast, useEditor } from '../state/editor';
import { allMedia, getMedia } from '../media/library';
import { SliderField } from './controls';
import { maskPath } from '../engine/mask';

export const mediaSize: SizeOf = (id) => {
  const a = getMedia(id)?.asset;
  return a && a.width && a.height ? { w: a.width, h: a.height } : null;
};

const STORE = 'clipora.layout';
interface Prefs extends LayoutOptions {
  size: PipSize;
  shape: PipShape;
}
const DEFAULTS: Prefs = { gap: 0, round: 0, fit: 'fill', size: 'm', shape: 'rect' };
function loadPrefs(): Prefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Prefs>) };
  } catch {
    return DEFAULTS;
  }
}

function usePlayheadTick(): number {
  const [t, setT] = useState(getPlayhead());
  useEffect(() => {
    let raf = 0;
    return onPlayhead((v) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setT(v));
    });
  }, []);
  return t;
}

/** The clips a split screen would use: two or more selected video or photo clips, or else those at the playhead. */
export function layoutCandidates(p: Project, selection: Id[], t: number): Id[] {
  const sel = layoutOrder(p, selection);
  if (sel.length >= 2) return sel.map((c) => c.id);
  return layoutOrder(
    p,
    visualStackAt(p, t)
      .filter(canLayout)
      .map((c) => c.id),
  ).map((c) => c.id);
}

/** The layout group shown in the panel: the selected clip's, or else one at the playhead. */
function activeGroup(p: Project, selection: Id[], cands: Id[]): string | null {
  for (const id of [...selection, ...cands]) {
    const g = clipById(p, id)?.layout?.group;
    if (g) return g;
  }
  return null;
}

const SPOT_NAMES: Record<PipSpot, string> = {
  tl: 'top left',
  tc: 'top centre',
  tr: 'top right',
  ml: 'middle left',
  mc: 'centre',
  mr: 'middle right',
  bl: 'bottom left',
  bc: 'bottom centre',
  br: 'bottom right',
};

export function LayoutIcon({ def, gap }: { def: LayoutDef; gap: number }) {
  const W = 64;
  const H = 36;
  const g = 2 + gap * 30;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
      {def.cells.map((c, i) => {
        const x = c.x * (W - g) + g;
        const y = c.y * (H - g) + g;
        const w = c.w * (W - g) - g;
        const h = c.h * (H - g) - g;
        if (c.poly) {
          const pts = c.poly.map((q) => `${(g / 2 + q.x * (W - g)).toFixed(1)} ${(g / 2 + q.y * (H - g)).toFixed(1)}`);
          const mx = c.poly.reduce((a, q) => a + q.x, 0) / c.poly.length;
          const my = c.poly.reduce((a, q) => a + q.y, 0) / c.poly.length;
          return (
            <g key={i}>
              <path d={`M${pts.join('L')}Z`} />
              <text x={g / 2 + mx * (W - g)} y={g / 2 + my * (H - g) + 3} textAnchor="middle">
                {i + 1}
              </text>
            </g>
          );
        }
        if (c.shape) {
          const side = Math.max(1, Math.min(w, h));
          const d = maskPath({ shape: c.shape, invert: false, x: 0, y: 0, rotation: 0, width: 1, height: 1, feather: 0, round: 0 }, side, side);
          return (
            <g key={i}>
              <path d={d} transform={`translate(${(x + w / 2).toFixed(1)} ${(y + h / 2).toFixed(1)})`} />
              <text x={x + w / 2} y={y + h / 2 + 3} textAnchor="middle">
                {i + 1}
              </text>
            </g>
          );
        }
        return (
          <g key={i}>
            <rect x={x} y={y} width={Math.max(1, w)} height={Math.max(1, h)} rx={2} />
            <text x={x + w / 2} y={y + h / 2 + 3} textAnchor="middle">
              {i + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Seg<T extends string>({ label, value, items, onPick }: { label: string; value: T; items: { id: T; label: string }[]; onPick: (v: T) => void }) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="seg" role="radiogroup" aria-label={label}>
        {items.map((it) => (
          <button key={it.id} type="button" role="radio" aria-checked={value === it.id} className={value === it.id ? 'on' : ''} onClick={() => onPick(it.id)}>
            {it.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function LayoutTab() {
  const t = usePlayheadTick();
  const p = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  useEditor((s) => s.mediaVersion);
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const setPrefs = (ch: Partial<Prefs>) => {
    const next = { ...prefs, ...ch };
    setPrefsState(next);
    localStorage.setItem(STORE, JSON.stringify(next));
  };

  const cands = layoutCandidates(p, selection, t);
  const group = activeGroup(p, selection, cands);
  const members = group ? layoutGroup(p, group) : [];
  const gl = members[0]?.layout;
  const def = layoutById(gl?.id);
  // With a layout showing, the sliders change it; otherwise they set what the next layout uses.
  const opts: LayoutOptions = gl ? { gap: gl.gap, round: gl.round, fit: gl.fit } : prefs;

  const setOpts = (ch: Partial<LayoutOptions>, d?: Project) => {
    setPrefs(ch);
    if (group && d) updateLayout(d, group, ch, mediaSize);
  };

  const pickLayout = (id: string) => {
    const want = layoutById(id)!.cells.length;
    if (!cands.length) {
      toast('Add video or photo clips first: stack them on overlay tracks, or select the clips to use.');
      return;
    }
    let placed: Id[] = [];
    edit((d) => {
      // Clips leaving an old layout for this one start from their whole picture.
      if (group) removeLayout(d, group);
      placed = applyLayout(d, id, cands, opts, mediaSize);
      return placed.length > 0;
    });
    if (placed.length) editor.set({ selection: placed });
    if (placed.length < want) toast(`${placed.length} of ${want} spaces filled. Put more clips over each other on overlay tracks to fill the rest.`);
  };

  const pipId = selection.length === 1 && clipById(p, selection[0]!) && canLayout(clipById(p, selection[0]!)!) ? selection[0]! : null;
  const pipClip = pipId ? clipById(p, pipId) : undefined;

  const placePip = (spot: PipSpot, ch: Partial<Prefs> = {}) => {
    if (!pipId) return;
    const o = { ...prefs, ...ch };
    setPrefs(ch);
    edit((d) => applyPip(d, pipId, { spot, size: o.size, shape: o.shape }, mediaSize));
  };

  const addAsPip = (mediaId: string) => {
    const a = getMedia(mediaId)?.asset;
    if (!a) return;
    const clip = createClip(a.kind, { name: a.name, mediaId, duration: wholeFrames(clipLength(a), editor.get().project.fps) });
    edit((d) => {
      addClip(d, clip, { at: getPlayhead(), toMain: false });
      applyPip(d, clip.id, { spot: 'tr', size: prefs.size, shape: prefs.shape }, mediaSize);
    }, [clip.id]);
  };

  // The border edits the selected clips, or the whole layout when one is showing and nothing in it is selected.
  const borderTargets: Clip[] = (() => {
    const sel = selection.map((id) => clipById(p, id)).filter((c): c is Clip => !!c && canLayout(c));
    if (sel.length) return sel;
    return members;
  })();
  const border = borderTargets[0]?.border;
  const setBorderAll = (d: Project, b: { color: string; width: number } | null, ids = borderTargets.map((c) => c.id)) => {
    for (const id of ids) setBorder(d, id, b);
  };

  const pictures = allMedia().filter((m) => m.asset.kind !== 'audio' && !m.asset.derived);

  return (
    <div className="asset-content layout-panel" style={{ padding: 12 }}>
      <div className="subhead">Split screen</div>
      <p className="kf-hint" style={{ marginTop: 0 }} data-testid="layout-hint">
        {cands.length === 0
          ? 'Stack video or photo clips on overlay tracks, or select them, then pick a layout.'
          : `Uses the ${cands.length} ${cands.length === 1 ? 'clip' : 'clips'} ${selection.length >= 2 ? 'you selected' : 'at the playhead'}, in track order from the main track up.`}
      </p>
      <div className="layout-grid">
        {LAYOUTS.map((l) => (
          <button
            key={l.id}
            type="button"
            className={'layout-tile' + (gl?.id === l.id ? ' on' : '')}
            aria-label={`Layout: ${l.name}`}
            aria-pressed={gl?.id === l.id}
            data-layout={l.id}
            title={`${l.name} (${l.cells.length} clips)`}
            onClick={() => pickLayout(l.id)}
          >
            <LayoutIcon def={l} gap={opts.gap} />
          </button>
        ))}
      </div>
      <Seg
        label="Picture in each space"
        value={opts.fit}
        items={[
          { id: 'fill', label: 'Fill' },
          { id: 'fit', label: 'Fit' },
        ]}
        onPick={(fit) => (group ? edit((d) => setOpts({ fit }, d)) : setPrefs({ fit }))}
      />
      <SliderField
        label="Spacing"
        value={opts.gap}
        min={0}
        max={0.1}
        step={0.005}
        toDisplay={(v) => v * 100}
        fromDisplay={(v) => v / 100}
        suffix="%"
        apply={(d, v) => setOpts({ gap: v }, d)}
      />
      <SliderField
        label="Round corners"
        value={opts.round}
        min={0}
        max={1}
        step={0.01}
        toDisplay={(v) => v * 100}
        fromDisplay={(v) => v / 100}
        suffix="%"
        apply={(d, v) => setOpts({ round: v }, d)}
      />
      {def && (
        <div className="layout-active" data-testid="layout-active">
          <span>
            {def.name} · {members.length} {members.length === 1 ? 'clip' : 'clips'}
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn small" disabled={members.length < 2} onClick={() => group && edit((d) => swapLayout(d, group, mediaSize))}>
              Swap clips
            </button>
            <button type="button" className="btn small" onClick={() => group && edit((d) => removeLayout(d, group))}>
              Remove layout
            </button>
          </div>
        </div>
      )}
      <p className="kf-hint">The spaces between clips show the canvas background, set under Background in the Project tab or a main clip's own tab.</p>

      <div className="subhead" style={{ marginTop: 16 }}>
        Picture in picture
      </div>
      {pipClip ? (
        <>
          <p className="kf-hint" style={{ marginTop: 0 }}>
            Pick a spot for {pipClip.name}.
          </p>
          <div className="pip-spots" role="group" aria-label="Picture in picture spot">
            {PIP_SPOTS.map((s) => (
              <button
                key={s}
                type="button"
                className={'pip-spot' + (pipClip.pip?.spot === s ? ' on' : '')}
                aria-label={`Place ${SPOT_NAMES[s]}`}
                aria-pressed={pipClip.pip?.spot === s}
                onClick={() => placePip(s)}
              >
                <span className={`pip-dot ${s}`} />
              </button>
            ))}
          </div>
          <Seg
            label="Size"
            value={prefs.size}
            items={[
              { id: 's', label: 'Small' },
              { id: 'm', label: 'Medium' },
              { id: 'l', label: 'Large' },
            ]}
            onPick={(size) => (pipClip.pip ? placePip(pipClip.pip.spot as PipSpot, { size }) : setPrefs({ size }))}
          />
          <Seg
            label="Shape"
            value={prefs.shape}
            items={[
              { id: 'rect', label: 'Rectangle' },
              { id: 'round', label: 'Rounded' },
              { id: 'circle', label: 'Circle' },
            ]}
            onPick={(shape) => (pipClip.pip ? placePip(pipClip.pip.spot as PipSpot, { shape }) : setPrefs({ shape }))}
          />
        </>
      ) : (
        <>
          <p className="kf-hint" style={{ marginTop: 0 }}>
            Select one video or photo clip to place it, or add one over the main track:
          </p>
          {pictures.length ? (
            <div className="pip-media">
              {pictures.map((m) => (
                <button
                  key={m.asset.id}
                  type="button"
                  className="pip-media-btn"
                  aria-label={`Add ${m.asset.name} as picture in picture`}
                  title={`Add ${m.asset.name} as picture in picture at the playhead`}
                  style={{ backgroundImage: m.poster ? `url(${m.poster})` : undefined }}
                  onClick={() => addAsPip(m.asset.id)}
                >
                  <span>+</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="kf-hint">Import video or photos in Media first.</p>
          )}
        </>
      )}

      <div className="subhead" style={{ marginTop: 16 }}>
        Border
      </div>
      {borderTargets.length ? (
        <>
          <p className="kf-hint" style={{ marginTop: 0 }}>
            {selection.length ? `For the ${borderTargets.length === 1 ? 'selected clip' : `${borderTargets.length} selected clips`}.` : 'For every clip in this layout.'}
          </p>
          <SliderField
            label="Border width"
            value={border?.width ?? 0}
            min={0}
            max={40}
            step={1}
            suffix="px"
            apply={(d, v) => setBorderAll(d, { color: border?.color ?? '#ffffff', width: v })}
          />
          <div className="border-colors" role="radiogroup" aria-label="Border color">
            {BORDER_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={border?.color === c}
                aria-label={`Border color ${c}`}
                className={'border-swatch' + (border?.color === c ? ' on' : '')}
                style={{ background: c }}
                onClick={() => edit((d) => setBorderAll(d, { color: c, width: border?.width || 8 }))}
              />
            ))}
            <label className="border-swatch custom" title="Any color">
              <input
                type="color"
                aria-label="Border custom color"
                value={border?.color ?? '#ffffff'}
                onChange={(e) => {
                  const v = e.target.value;
                  edit((d) => setBorderAll(d, { color: v, width: border?.width || 8 }));
                }}
              />
            </label>
          </div>
          {border && (
            <button type="button" className="btn small" style={{ marginTop: 8 }} onClick={() => edit((d) => setBorderAll(d, null))}>
              Remove border
            </button>
          )}
        </>
      ) : (
        <p className="kf-hint" style={{ marginTop: 0 }}>
          Select a video or photo clip to give it a border.
        </p>
      )}
    </div>
  );
}
