import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { BORDER_COLORS, COLLAGE_MAX, DEFAULT_COLLAGE, cellIndexAt, collagesFor, shortDuration, type CollageOptions, type LayoutFit } from '@clipora/core';
import { useEditor } from '../state/editor';
import { createStore, useStore } from '../state/createStore';
import { collageItems, collageMedia, collagePreview, makeCollage, saveCollagePhoto } from '../state/collageActions';
import { LayoutIcon } from './LayoutPanel';

const LENGTHS = [3, 5, 8, 10];
interface CollageChoice {
  picked: string[];
  layoutId: string | null;
  gap: number;
  round: number;
  fit: LayoutFit;
  background: string;
  duration: number;
  pop: boolean;
}
const collageChoice = createStore<CollageChoice>({
  picked: [],
  layoutId: null,
  gap: DEFAULT_COLLAGE.gap,
  round: DEFAULT_COLLAGE.round,
  fit: DEFAULT_COLLAGE.fit,
  background: DEFAULT_COLLAGE.background,
  duration: DEFAULT_COLLAGE.duration,
  pop: false,
});

const BACKGROUNDS = ['#ffffff', '#111111', '#f6efe4', ...BORDER_COLORS.filter((c) => c !== '#ffffff' && c !== '#000000')];

/** Collage: pick photos or clips, pick a grid, and add the collage to the timeline or save it as a photo. */
export function CollagePanel() {
  useEditor((s) => s.mediaVersion);
  const ratio = useEditor((s) => `${s.project.width}x${s.project.height}`);
  const media = collageMedia();
  // Kept while the panel is closed, so going to another tab and back doesn't lose the picks
  const st = useStore(collageChoice, (x) => x);
  const set = (c: Partial<CollageChoice>) => collageChoice.set(c);
  const { picked, layoutId, gap, round, fit, background, duration, pop } = st;
  const setPicked = (f: (s: string[]) => string[]) => set({ picked: f(collageChoice.get().picked) });
  const setLayoutId = (v: string) => set({ layoutId: v });
  const setGap = (v: number) => set({ gap: v });
  const setRound = (v: number) => set({ round: v });
  const setFit = (v: LayoutFit) => set({ fit: v });
  const setBackground = (v: string) => set({ background: v });
  const setDuration = (v: number) => set({ duration: v });
  const setPop = (v: boolean) => set({ pop: v });
  const [busy, setBusy] = useState(false);
  const live = picked.filter((id) => media.some((m) => m.asset.id === id));
  const grids = useMemo(() => collagesFor(live.length), [live.length]);
  const grid = grids.find((g) => g.id === layoutId) ?? grids[0];
  const opts: CollageOptions | null = grid ? { layoutId: grid.id, items: collageItems(live), gap, round, fit, background, duration, stagger: pop ? 0.25 : 0 } : null;
  const key = opts ? JSON.stringify({ ...opts, stagger: 0, ratio }) : '';

  // The preview is the collage itself, drawn as the export draws it
  const [preview, setPreview] = useState<string | null>(null);
  const turn = useRef(0);
  useEffect(() => {
    if (!opts) {
      setPreview(null);
      return;
    }
    const my = ++turn.current;
    const t = setTimeout(async () => {
      const blob = await collagePreview(opts, 320).catch(() => null);
      if (my !== turn.current) return;
      setPreview((old) => {
        if (old) URL.revokeObjectURL(old);
        return blob ? URL.createObjectURL(blob) : null;
      });
    }, 150);
    return () => clearTimeout(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dragging one photo onto another in the preview swaps them
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const cellAtEvent = (e: ReactPointerEvent): number => {
    if (!grid) return -1;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return cellIndexAt(grid, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  const swapPicks = (a: number, b: number) =>
    setPicked((s) => {
      const list = s.filter((id) => media.some((m) => m.asset.id === id));
      if (!list[a] || !list[b]) return s;
      [list[a], list[b]] = [list[b]!, list[a]!];
      return list;
    });
  const toggle = (id: string) =>
    setPicked((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= COLLAGE_MAX ? s : [...s, id]));

  return (
    <div className="collage" data-testid="collage">
      <p className="art-hint">Pick 2 to {COLLAGE_MAX} photos or clips in the order you want them, then a grid. The collage goes at the end of the timeline.</p>
      <div className="art-head">
        Photos and clips <span className="muted">({live.length} picked)</span>
        {live.length > 0 && (
          <span className="auto-all">
            <button className="link-btn" onClick={() => setPicked(() => [])}>
              Clear
            </button>
          </span>
        )}
      </div>
      {media.length === 0 ? (
        <p className="muted">Import some photos or videos first.</p>
      ) : (
        <div className="auto-media" role="group" aria-label="Photos and clips for the collage">
          {media.map((m) => {
            const n = live.indexOf(m.asset.id) + 1;
            const full = n === 0 && live.length >= COLLAGE_MAX;
            return (
              <button
                key={m.asset.id}
                className={'auto-tile' + (n ? ' on' : '')}
                aria-pressed={n > 0}
                aria-label={`Put ${m.asset.name} in the collage`}
                data-media={m.asset.id}
                disabled={full}
                title={full ? `A collage holds up to ${COLLAGE_MAX}` : undefined}
                style={{ backgroundImage: m.poster ? `url(${m.poster})` : undefined }}
                onClick={() => toggle(m.asset.id)}
              >
                {n > 0 && <span className="auto-num">{n}</span>}
                <span className="auto-name">{m.asset.kind === 'video' ? shortDuration(m.asset.duration) : 'Photo'}</span>
              </button>
            );
          })}
        </div>
      )}
      {live.length === 1 && <p className="muted art-hint">Pick at least one more.</p>}
      {grid && (
        <>
          <div className="art-head">Grid</div>
          <div className="layout-grid" role="group" aria-label="Collage grid">
            {grids.map((g) => (
              <button
                key={g.id}
                type="button"
                className={'layout-tile' + (grid.id === g.id ? ' on' : '')}
                aria-label={`Grid: ${g.name}`}
                aria-pressed={grid.id === g.id}
                data-collage={g.id}
                title={g.name}
                onClick={() => setLayoutId(g.id)}
              >
                <LayoutIcon def={g} gap={gap} />
              </button>
            ))}
          </div>
          <div className="collage-preview" data-testid="collage-preview">
            {preview ? (
              <div
                className={'collage-drag' + (drag ? ' dragging' : '')}
                onPointerDown={(e) => {
                  const i = cellAtEvent(e);
                  if (i < 0) return;
                  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                  setDrag({ from: i, over: i });
                }}
                onPointerMove={(e) => drag && setDrag({ ...drag, over: cellAtEvent(e) })}
                onPointerUp={(e) => {
                  if (!drag) return;
                  const to = cellAtEvent(e);
                  setDrag(null);
                  if (to >= 0 && to !== drag.from) swapPicks(drag.from, to);
                }}
                onPointerCancel={() => setDrag(null)}
              >
                <img src={preview} alt="Preview of the collage" draggable={false} />
                <svg className="collage-cells" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
                  {grid.cells.map((c, i) => {
                    const cls = drag && (i === drag.from ? 'from' : i === drag.over ? 'over' : '');
                    return c.poly ? (
                      <polygon key={i} className={cls || undefined} points={c.poly.map((q) => `${q.x},${q.y}`).join(' ')} />
                    ) : (
                      <rect key={i} className={cls || undefined} x={c.x} y={c.y} width={c.w} height={c.h} />
                    );
                  })}
                </svg>
              </div>
            ) : (
              <span className="muted">Drawing the preview</span>
            )}
          </div>
          <p className="muted art-hint">Drag a photo onto another in the preview to swap them.</p>
          <label className="field">
            <span>Spacing</span>
            <input type="range" aria-label="Spacing" min={0} max={0.08} step={0.005} value={gap} onChange={(e) => setGap(Number(e.target.value))} />
            <output>{Math.round((gap / 0.08) * 100)}</output>
          </label>
          <label className="field">
            <span>Corners</span>
            <input type="range" aria-label="Corners" min={0} max={1} step={0.05} value={round} onChange={(e) => setRound(Number(e.target.value))} />
            <output>{Math.round(round * 100)}</output>
          </label>
          <div className="art-head">Each picture</div>
          <div className="seg" role="group" aria-label="Each picture">
            {(['fill', 'fit'] as const).map((f) => (
              <button key={f} className={fit === f ? 'on' : ''} aria-pressed={fit === f} onClick={() => setFit(f)}>
                {f === 'fill' ? 'Fill its space' : 'Show all of it'}
              </button>
            ))}
          </div>
          <div className="art-head">Background</div>
          <div className="collage-colors" role="group" aria-label="Background colour">
            {BACKGROUNDS.map((c) => (
              <button key={c} className={'swatch' + (background === c ? ' on' : '')} aria-label={`Background ${c}`} aria-pressed={background === c} style={{ background: c }} onClick={() => setBackground(c)} />
            ))}
            <input type="color" aria-label="Another background colour" value={background} onChange={(e) => setBackground(e.target.value)} />
          </div>
          <div className="art-head">Length</div>
          <div className="seg" role="group" aria-label="Length">
            {LENGTHS.map((l) => (
              <button key={l} className={duration === l ? 'on' : ''} aria-pressed={duration === l} onClick={() => setDuration(l)}>
                {l} s
              </button>
            ))}
          </div>
          <label className="check-row">
            <input type="checkbox" checked={pop} onChange={(e) => setPop(e.target.checked)} /> Pop the pictures in one by one
          </label>
          <div className="collage-actions">
            <button className="btn primary" data-testid="collage-add" disabled={busy || !opts} onClick={() => opts && makeCollage(opts)}>
              Add to timeline
            </button>
            <button
              className="btn"
              data-testid="collage-photo"
              disabled={busy || !opts}
              onClick={async () => {
                if (!opts) return;
                setBusy(true);
                await saveCollagePhoto(opts);
                setBusy(false);
              }}
            >
              Save as photo
            </button>
          </div>
        </>
      )}
    </div>
  );
}
