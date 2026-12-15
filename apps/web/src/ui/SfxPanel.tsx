import { useEffect, useMemo, useState } from 'react';
import { SFX, SFX_CATEGORIES, type SfxCategory, type SfxDef } from '../media/sfx';
import { addSfx, stopSfxPreview, toggleSfxPreview, useSfx } from '../state/sfxActions';
import { endDrag, startDrag } from './dnd';
import { IconPlus } from './icons';

const secs = (d: number) => (d < 10 ? d.toFixed(1) : Math.round(d).toString()) + 's';

function PlayGlyph({ on }: { on: boolean }) {
  return on ? (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <rect x="3" y="3" width="8" height="8" rx="1.5" fill="currentColor" />
    </svg>
  ) : (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M4 2.6v8.8a.6.6 0 0 0 .9.5l7-4.4a.6.6 0 0 0 0-1L4.9 2.1a.6.6 0 0 0-.9.5z" fill="currentColor" />
    </svg>
  );
}

function SfxRow({ def }: { def: SfxDef }) {
  const playing = useSfx((s) => s.playing === def.id);
  const making = useSfx((s) => s.making.includes(def.id));
  return (
    <div
      className={'audio-row sfx-row' + (playing ? ' playing' : '')}
      data-sfx={def.id}
      draggable
      title={`${def.name}: drag onto the timeline, or press + to add it at the playhead`}
      onDragStart={(e) => startDrag(e, { type: 'sfx', id: def.id })}
      onDragEnd={endDrag}
      onDoubleClick={() => void addSfx(def.id)}
    >
      <button type="button" className={'sfx-play' + (playing ? ' on' : '')} aria-label={playing ? `Stop ${def.name}` : `Play ${def.name}`} aria-pressed={playing} onClick={() => void toggleSfxPreview(def.id)}>
        <PlayGlyph on={playing} />
      </button>
      <span className="meta">
        <b>{def.name}</b>
        <span>
          {secs(def.duration)} · {def.category}
        </span>
      </span>
      <button type="button" className="icon-btn" aria-label={`Add ${def.name}`} disabled={making} onClick={() => void addSfx(def.id)}>
        <IconPlus />
      </button>
    </div>
  );
}

/** Audio panel: the sound effects library, by group, with search. */
export function SoundEffects() {
  const [cat, setCat] = useState<SfxCategory | 'all'>('all');
  const [q, setQ] = useState('');
  useEffect(() => stopSfxPreview, []);
  const list = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return SFX.filter((d) => {
      if (words.length) {
        const hay = `${d.name} ${d.category} ${d.tags}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      }
      return cat === 'all' || d.category === cat;
    });
  }, [cat, q]);
  return (
    <div data-testid="sound-effects">
      <input
        className="input sticker-search"
        type="search"
        placeholder="Search sound effects"
        aria-label="Search sound effects"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setQ('')}
      />
      <div className="chips" role="group" aria-label="Sound effect groups">
        {(['all', ...SFX_CATEGORIES] as const).map((c) => (
          <button key={c} type="button" className={'chip' + (cat === c && !q ? ' on' : '')} aria-pressed={cat === c && !q} onClick={() => (setCat(c), setQ(''))}>
            {c === 'all' ? 'All' : c}
          </button>
        ))}
      </div>
      {list.length ? list.map((d) => <SfxRow key={d.id} def={d} />) : <p className="muted">No sound effects match.</p>}
      <p className="muted" style={{ fontSize: 12 }}>
        Every sound here is made on this device, so you can use it anywhere.
      </p>
    </div>
  );
}
