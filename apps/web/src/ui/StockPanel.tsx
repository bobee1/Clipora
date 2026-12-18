import { useEffect, useMemo, useRef, useState } from 'react';
import { STOCK_KINDS, searchStock, type StockDef, type StockKind } from '@clipora/core';
import { drawStock } from '../media/stock';
import { addStock, useStock } from '../state/stockActions';
import { endDrag, startDrag } from './dnd';
import { IconPlus } from './icons';

const PW = 192;
const PH = 108;

/** A small moving picture of a library clip: a still until the pointer is over it, then it plays. */
function Preview({ def }: { def: StockDef }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const x = c.getContext('2d')!;
    if (!live) {
      drawStock(def.id, x, PW, PH, def.duration * 0.35);
      return;
    }
    let raf = 0;
    const t0 = performance.now() - def.duration * 0.35 * 1000;
    const tick = () => {
      drawStock(def.id, x, PW, PH, (((performance.now() - t0) / 1000) % def.duration + def.duration) % def.duration);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [def, live]);
  return <canvas ref={ref} width={PW} height={PH} className="stock-preview" onMouseEnter={() => setLive(true)} onMouseLeave={() => setLive(false)} onFocus={() => setLive(true)} onBlur={() => setLive(false)} aria-hidden="true" />;
}

function StockCard({ def }: { def: StockDef }) {
  const making = useStock((s) => s.making[def.id]);
  const busy = making !== undefined;
  return (
    <div
      className={'stock-card' + (busy ? ' busy' : '')}
      data-stock={def.id}
      draggable
      title={`${def.note}. Drag onto the timeline, or press + to add it at the playhead.`}
      onDragStart={(e) => startDrag(e, { type: 'stock', id: def.id })}
      onDragEnd={endDrag}
      onDoubleClick={() => void addStock(def.id)}
    >
      <Preview def={def} />
      {def.blend && <span className="stock-badge">{def.blend === 'screen' ? 'Screen' : 'Overlay'}</span>}
      {busy && <span className="stock-making" role="status">Making {Math.round((making ?? 0) * 100)}%</span>}
      <span className="stock-foot">
        <span className="stock-name">
          <b>{def.name}</b>
          <span>{def.duration} s{def.seamless ? ' · loops' : ''}</span>
        </span>
        <button type="button" className="icon-btn" aria-label={`Add ${def.name}`} disabled={busy} onClick={() => void addStock(def.id)}>
          <IconPlus />
        </button>
      </span>
    </div>
  );
}

/** Media panel: the library of moving backgrounds, overlays and elements. */
export function StockLibrary() {
  const [kind, setKind] = useState<StockKind | 'all'>('all');
  const [q, setQ] = useState('');
  const list = useMemo(() => (q.trim() ? searchStock(q) : searchStock('', kind === 'all' ? undefined : kind)), [kind, q]);
  return (
    <div data-testid="stock-library">
      <input
        className="input sticker-search"
        type="search"
        placeholder="Search the library"
        aria-label="Search the library"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setQ('')}
      />
      <div className="chips" role="group" aria-label="Library kinds">
        {([{ id: 'all', label: 'All' }, ...STOCK_KINDS] as const).map((k) => (
          <button key={k.id} type="button" className={'chip' + (kind === k.id && !q ? ' on' : '')} aria-pressed={kind === k.id && !q} onClick={() => (setKind(k.id), setQ(''))}>
            {k.label}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <p className="muted">Nothing in the library matches “{q}”.</p>
      ) : (
        <div className="stock-grid">
          {list.map((d) => (
            <StockCard key={d.id} def={d} />
          ))}
        </div>
      )}
      <p className="muted" style={{ fontSize: 12 }}>
        Clipora's own clips, made on this device and free to use. Overlays go above your video and mix in, so it shows through. Point at one to see it move.
      </p>
    </div>
  );
}
