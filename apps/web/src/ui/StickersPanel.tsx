import { useEffect, useMemo, useRef, useState } from 'react';
import { clipById, type Clip } from '@clipora/core';
import { edit, editor } from '../state/editor';
import { addSticker, clearRecentStickers, useRecentStickers } from '../state/stickerActions';
import { CATEGORIES, searchStickers, stickerById, STICKERS, type StickerCat, type StickerDef } from '../stickers/library';
import { drawSticker, REST_TIME } from '../stickers/render';
import { ColorField, SliderField } from './controls';
import { endDrag, startDrag } from './dnd';
import { withClip } from './kf';

let fontsReady: Promise<unknown> | null = null;
const whenFonts = () => (fontsReady ??= document.fonts?.ready ?? Promise.resolve());

/** A sticker drawn on a small canvas: still, or moving while `play` is true. */
export function StickerCanvas({ def, size, color, play, speed = 1, motion = true }: { def: StickerDef; size: number; color?: string; play: boolean; speed?: number; motion?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const a = def.aspect ?? 1;
  // Wide stickers fit the tile's width.
  const w = a >= 1 ? size * Math.min(a, 1.35) : size * a;
  const h = w / a;
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    const g = cv.getContext('2d')!;
    let raf = 0;
    let stop = false;
    const t0 = performance.now();
    const paint = (t: number, moving: boolean) => {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, cv.width, cv.height);
      // A margin, so motion and outlines stay inside the tile.
      const k = 0.82;
      g.translate(cv.width / 2, cv.height / 2);
      drawSticker(g, def, t, cv.width * k, cv.height * k, moving, color ?? def.tint ?? '#ffffff');
    };
    void whenFonts().then(() => {
      if (stop) return;
      if (!play) {
        paint(REST_TIME, false);
        return;
      }
      const loop = () => {
        if (stop) return;
        paint(REST_TIME + ((performance.now() - t0) / 1000) * speed, motion);
        raf = requestAnimationFrame(loop);
      };
      loop();
    });
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
    };
  }, [def, w, h, color, play, speed, motion]);
  return <canvas ref={ref} style={{ width: w, height: h }} aria-hidden="true" />;
}

function StickerTile({ def }: { def: StickerDef }) {
  const [hover, setHover] = useState(false);
  const moving = def.motion !== 'none' || def.animated;
  return (
    <button
      type="button"
      className="sticker-tile"
      aria-label={`Add sticker: ${def.name}`}
      title={`${def.name}: click to add at the playhead, or drag onto the timeline`}
      draggable
      onDragStart={(e) => startDrag(e, { type: 'sticker', id: def.id })}
      onDragEnd={endDrag}
      onClick={() => addSticker(def.id)}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      data-sticker={def.id}
    >
      <StickerCanvas def={def} size={58} play={hover} />
      {moving && <span className="sticker-moves" title="Moves" aria-hidden="true" />}
    </button>
  );
}

type Nav = 'recent' | StickerCat;

export function StickersTab() {
  const recent = useRecentStickers();
  const [nav, setNav] = useState<Nav>(() => (recent.length ? 'recent' : 'emoji'));
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    if (q.trim()) return searchStickers(q);
    if (nav === 'recent') return recent.map((id) => stickerById(id)!).filter(Boolean);
    return STICKERS.filter((s) => s.cat === nav);
  }, [q, nav, recent]);
  const title = q.trim() ? `${list.length} found` : nav === 'recent' ? 'Recently used' : CATEGORIES.find((c) => c.id === nav)?.label;
  return (
    <div className="asset-body">
      <nav className="asset-nav" aria-label="Sticker groups">
        {recent.length > 0 && (
          <button className={nav === 'recent' && !q ? 'on' : ''} onClick={() => (setNav('recent'), setQ(''))}>
            Recent
          </button>
        )}
        {CATEGORIES.map((c) => (
          <button key={c.id} className={nav === c.id && !q ? 'on' : ''} onClick={() => (setNav(c.id), setQ(''))}>
            {c.label}
          </button>
        ))}
      </nav>
      <div className="asset-content">
        <input
          className="input sticker-search"
          type="search"
          placeholder="Search stickers"
          aria-label="Search stickers"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setQ('');
            e.stopPropagation();
          }}
        />
        <div className="subhead sticker-head">
          <span>{title}</span>
          {nav === 'recent' && !q && (
            <button className="reset" onClick={() => (clearRecentStickers(), setNav('emoji'))}>
              Clear
            </button>
          )}
        </div>
        {list.length === 0 ? (
          <p className="muted">No stickers match “{q.trim()}”. Try a word like heart, arrow, party or sale.</p>
        ) : (
          <div className="sticker-grid" data-testid="sticker-grid">
            {list.map((s) => (
              <StickerTile key={s.id} def={s} />
            ))}
          </div>
        )}
        <p className="kf-hint">Hover to see a sticker move. Every sticker is drawn by Clipora, so it stays sharp at any size.</p>
      </div>
    </div>
  );
}

/** The Sticker tab of the inspector: which sticker, its motion and its colour. */
export function StickerSection({ c }: { c: Clip }) {
  const s = c.sticker;
  const def = (s && stickerById(s.id)) || stickerById('smile')!;
  const moving = s?.motion !== false;
  const hasMotion = def.motion !== 'none' || !!def.animated;
  const swaps = STICKERS.filter((x) => x.cat === def.cat && x.id !== def.id);
  const set = (fn: (cc: Clip) => void) => edit(withClip(c.id, fn));
  return (
    <>
      <div className="insp-section">
        <h4>
          <span className="h4-title">Sticker</span>
        </h4>
        <div className="sticker-current">
          <span className="sticker-preview">
            <StickerCanvas def={def} size={64} play={moving && hasMotion} color={s?.color} speed={s?.motionSpeed ?? 1} />
          </span>
          <span>
            <b>{def.name}</b>
            <span className="muted">{CATEGORIES.find((x) => x.id === def.cat)?.label}</span>
          </span>
        </div>
        {hasMotion && (
          <>
            <h4 className="toggle-head">
              <span className="h4-title">Motion</span>
              <button
                type="button"
                role="switch"
                aria-checked={moving}
                aria-label="Motion"
                className={'switch' + (moving ? ' on' : '')}
                onClick={() => set((cc) => cc.sticker && (moving ? (cc.sticker.motion = false) : delete cc.sticker.motion))}
              >
                <span />
              </button>
            </h4>
            {moving ? (
              <SliderField
                label="Motion speed"
                value={s?.motionSpeed ?? 1}
                min={0.25}
                max={4}
                step={0.05}
                decimals={2}
                suffix="×"
                apply={(d, v) => withClip(c.id, (cc) => cc.sticker && (Math.abs(v - 1) < 1e-3 ? delete cc.sticker.motionSpeed : (cc.sticker.motionSpeed = v)))(d)}
              />
            ) : (
              <p className="kf-hint">The sticker stays still. Animation presets in the next tab still work.</p>
            )}
          </>
        )}
        {def.tint && (
          <div className="sticker-color">
            <ColorField label="Color" value={s?.color ?? def.tint} apply={(d, v) => withClip(c.id, (cc) => cc.sticker && (cc.sticker.color = v))(d)} />
            {s?.color && s.color !== def.tint && (
              <button className="reset" onClick={() => set((cc) => cc.sticker && delete cc.sticker.color)}>
                Original color
              </button>
            )}
          </div>
        )}
      </div>
      {swaps.length > 0 && (
        <div className="insp-section">
          <h4>
            <span className="h4-title">Swap for</span>
          </h4>
          <div className="sticker-grid small" role="list" aria-label="Swap sticker">
            {swaps.map((x) => (
              <button
                key={x.id}
                type="button"
                role="listitem"
                className="sticker-tile"
                aria-label={`Swap for ${x.name}`}
                title={x.name}
                onClick={() =>
                  set((cc) => {
                    if (!cc.sticker) return;
                    // Keep the timing, place and size; a colour carries over only to another recolourable sticker.
                    if (cc.name === def.name) cc.name = x.name;
                    cc.sticker.id = x.id;
                    if (!x.tint) delete cc.sticker.color;
                  })
                }
              >
                <StickerCanvas def={x} size={40} play={false} />
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/** True when the selected clip is a sticker (used by tests and shortcuts). */
export const selectedSticker = (): Clip | undefined => {
  const s = editor.get();
  const c = s.selection.length === 1 ? clipById(s.project, s.selection[0]!) : undefined;
  return c?.kind === 'sticker' ? c : undefined;
};
