import { useMemo, useState } from 'react';
import { AUTO_STYLES, shortDuration, type AutoStyleId } from '@clipora/core';
import { useEditor } from '../state/editor';
import { autoEditMedia, autoEditSongs, autoPlan, makeAutoEdit, type AutoEditChoice } from '../state/autoEditActions';

const LENGTHS: { v: number | 'song'; label: string }[] = [
  { v: 'song', label: 'Whole song' },
  { v: 15, label: '15 s' },
  { v: 30, label: '30 s' },
  { v: 60, label: '60 s' },
];
const PACES: { v: number | null; label: string }[] = [
  { v: null, label: 'Style' },
  { v: 1, label: '1 beat' },
  { v: 2, label: '2 beats' },
  { v: 4, label: '4 beats' },
];

/** Auto edit: pick videos, pictures and a song; Clipora cuts them to the beat in a style. */
export function AutoEditPanel() {
  useEditor((s) => s.mediaVersion);
  const media = autoEditMedia();
  const songs = autoEditSongs();
  const [off, setOff] = useState<Set<string>>(() => new Set());
  const [musicId, setMusicId] = useState<string | null>(() => songs[0]?.asset.id ?? null);
  const [style, setStyle] = useState<AutoStyleId>('smooth');
  const [every, setEvery] = useState<number | null>(null);
  const [length, setLength] = useState<number | 'song'>('song');
  const song = musicId && songs.some((s) => s.asset.id === musicId) ? musicId : null;
  const len = !song && length === 'song' ? 15 : length;
  const picked = media.filter((m) => !off.has(m.asset.id)).map((m) => m.asset.id);
  const choice: AutoEditChoice = { media: picked, musicId: song, style, every: song ? every : null, length: len };
  const plan = useMemo(() => autoPlan(choice), [picked.join(), song, style, every, len, media.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (id: string) =>
    setOff((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  return (
    <div className="auto-edit" data-testid="auto-edit">
      <p className="art-hint">Pick videos, pictures and a song. Clipora cuts them to the beat and adds the edit at the end of the timeline.</p>
      <div className="art-head">
        Videos and pictures <span className="muted">({picked.length} of {media.length})</span>
        <span className="auto-all">
          <button className="link-btn" onClick={() => setOff(new Set())}>
            All
          </button>
          <button className="link-btn" onClick={() => setOff(new Set(media.map((m) => m.asset.id)))}>
            None
          </button>
        </span>
      </div>
      {media.length === 0 ? (
        <p className="muted">Import some videos or pictures first.</p>
      ) : (
        <div className="auto-media" role="group" aria-label="Media to use">
          {media.map((m) => {
            const on = !off.has(m.asset.id);
            const n = picked.indexOf(m.asset.id) + 1;
            return (
              <button
                key={m.asset.id}
                className={'auto-tile' + (on ? ' on' : '')}
                aria-pressed={on}
                aria-label={`Use ${m.asset.name}`}
                data-media={m.asset.id}
                style={{ backgroundImage: m.poster ? `url(${m.poster})` : undefined }}
                onClick={() => toggle(m.asset.id)}
              >
                {on && <span className="auto-num">{n}</span>}
                <span className="auto-name">{m.asset.kind === 'video' ? shortDuration(m.asset.duration) : 'Picture'}</span>
              </button>
            );
          })}
        </div>
      )}
      <label className="field">
        <span>Song</span>
        <select aria-label="Song" value={song ?? ''} onChange={(e) => setMusicId(e.target.value || null)}>
          <option value="">No song (steady pace)</option>
          {songs.map((s) => (
            <option key={s.asset.id} value={s.asset.id}>
              {s.asset.name} ({shortDuration(s.asset.duration)})
            </option>
          ))}
        </select>
      </label>
      {songs.length === 0 && <p className="muted art-hint">Add a song in the Audio panel to cut to its beats.</p>}
      <div className="art-head">Style</div>
      <div className="auto-styles" role="group" aria-label="Edit style">
        {AUTO_STYLES.map((s) => (
          <button key={s.id} className={'auto-style' + (style === s.id ? ' on' : '')} aria-pressed={style === s.id} data-style={s.id} onClick={() => setStyle(s.id)}>
            <strong>{s.name}</strong>
            <span>{s.blurb}</span>
          </button>
        ))}
      </div>
      <div className="art-head">Cut every</div>
      <div className="seg" role="group" aria-label="Cut every">
        {PACES.map((p) => (
          <button key={String(p.v)} className={every === p.v ? 'on' : ''} aria-pressed={every === p.v} disabled={!song && p.v !== null} onClick={() => setEvery(p.v)}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="art-head">Length</div>
      <div className="seg" role="group" aria-label="Length">
        {LENGTHS.map((l) => (
          <button key={String(l.v)} className={len === l.v ? 'on' : ''} aria-pressed={len === l.v} disabled={!song && l.v === 'song'} onClick={() => setLength(l.v)}>
            {l.label}
          </button>
        ))}
      </div>
      <p className="auto-sum" data-testid="auto-summary">
        {'why' in plan ? plan.why : `${plan.pieces.length} shots, ${shortDuration(plan.length)}${song ? `, cut to ${plan.beats.length} beats` : ''}.`}
      </p>
      <button className="btn primary auto-make" data-testid="auto-make" disabled={'why' in plan} onClick={() => makeAutoEdit(choice)}>
        Make the edit
      </button>
    </div>
  );
}
