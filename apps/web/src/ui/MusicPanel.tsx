import { useEffect, useMemo, useRef, useState } from 'react';
import { MUSIC, MUSIC_MOODS, musicLength, type MusicDef, type MusicMood } from '@clipora/core';
import { addMusic, musicPosition, stopMusicPreview, toggleMusicPreview, useMusic } from '../state/musicActions';
import { endDrag, startDrag } from './dnd';
import { IconPlus } from './icons';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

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

/** How far through the playing track the preview is, as a bar that can be clicked to jump. */
function Progress({ def }: { def: MusicDef }) {
  const len = musicLength(def);
  const [pos, setPos] = useState(0);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      setPos(musicPosition());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div
      className="music-progress"
      role="slider"
      aria-label={`Position in ${def.name}`}
      aria-valuemin={0}
      aria-valuemax={Math.round(len)}
      aria-valuenow={Math.round(pos)}
      aria-valuetext={mmss(pos)}
      tabIndex={0}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        void toggleMusicPreview(def.id, ((e.clientX - r.left) / r.width) * len);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          void toggleMusicPreview(def.id, Math.max(0, pos + (e.key === 'ArrowRight' ? 10 : -10)));
        }
      }}
    >
      <span style={{ width: `${Math.min(100, (pos / len) * 100)}%` }} />
    </div>
  );
}

function TrackRow({ def }: { def: MusicDef }) {
  const playing = useMusic((s) => s.playing === def.id);
  const making = useMusic((s) => s.making.includes(def.id));
  return (
    <div
      className={'audio-row music-row' + (playing ? ' playing' : '')}
      data-music={def.id}
      draggable
      title={`${def.name}: drag onto the timeline, or press + to add it at the playhead`}
      onDragStart={(e) => startDrag(e, { type: 'music', id: def.id })}
      onDragEnd={endDrag}
      onDoubleClick={() => void addMusic(def.id)}
    >
      <button type="button" className={'sfx-play' + (playing ? ' on' : '')} aria-label={playing ? `Stop ${def.name}` : `Play ${def.name}`} aria-pressed={playing} onClick={() => void toggleMusicPreview(def.id)}>
        {making ? <span className="spinner" aria-hidden="true" /> : <PlayGlyph on={playing} />}
      </button>
      <span className="meta">
        <b>{def.name}</b>
        <span>
          {def.mood} · {def.bpm} bpm · {mmss(musicLength(def))}
        </span>
        {playing && <Progress def={def} />}
      </span>
      <button type="button" className="icon-btn" aria-label={`Add ${def.name}`} disabled={making} onClick={() => void addMusic(def.id)}>
        <IconPlus />
      </button>
    </div>
  );
}

/** Audio panel: the music library, by mood, with search. */
export function MusicLibrary() {
  const [mood, setMood] = useState<MusicMood | 'all'>('all');
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => stopMusicPreview, []);
  const list = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return MUSIC.filter((d) => {
      if (words.length) {
        const hay = `${d.name} ${d.mood} ${d.tags}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      }
      return mood === 'all' || d.mood === mood;
    });
  }, [mood, q]);
  return (
    <div data-testid="music-library" ref={box}>
      <input
        className="input sticker-search"
        type="search"
        placeholder="Search music"
        aria-label="Search music"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setQ('')}
      />
      <div className="chips" role="group" aria-label="Music moods">
        {(['all', ...MUSIC_MOODS] as const).map((m) => (
          <button key={m} type="button" className={'chip' + (mood === m && !q ? ' on' : '')} aria-pressed={mood === m && !q} onClick={() => (setMood(m), setQ(''))}>
            {m === 'all' ? 'All' : m}
          </button>
        ))}
      </div>
      {list.length === 0 ? <p className="muted">No tracks match “{q}”.</p> : list.map((d) => <TrackRow key={d.id} def={d} />)}
      <p className="muted" style={{ fontSize: 12 }}>
        Clipora's own music, made on this device. Free to use in anything you make. Beats are marked when you add a track.
      </p>
    </div>
  );
}
