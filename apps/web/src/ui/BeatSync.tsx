import { useCallback, useMemo, useRef, useState } from 'react';
import { beatSpacing, mainTrack, musicBeats } from '@clipora/core';
import { useEditor } from '../state/editor';
import { autoBeats } from '../state/audioActions';
import { applyBeatSync, beatTargets, musicClips, type BeatMode } from '../state/beatSyncActions';
import { usePopup } from './controls';
import { IconBeatSync } from './icons';

const MODES: { id: BeatMode; label: string; hint: string }[] = [
  { id: 'cut', label: 'Cut to beats', hint: 'Trims each clip on the main track so it ends on a beat. The next clip starts right there.' },
  { id: 'split', label: 'Split on beats', hint: 'Cuts the selected clips at the beats inside them, so one long shot changes on every beat.' },
  { id: 'place', label: 'Line up', hint: 'Moves the selected text, stickers and overlays so they start on beats, one after another.' },
];
const STEPS = [
  { n: 1, label: 'Every beat' },
  { n: 2, label: 'Every 2' },
  { n: 4, label: 'Every 4' },
];

// Remembered between openings, like the other panels' last choices.
let lastMode: BeatMode = 'cut';
let lastEvery = 1;

export function BeatSyncButton({ disabled }: { disabled: boolean }) {
  const [pos, setPos] = useState<{ bottom: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const closedAt = useRef(0);
  const close = useCallback(() => {
    closedAt.current = performance.now();
    setPos(null);
  }, []);
  const toggle = () => {
    if (pos) return close();
    // A press on this button while open closes the popover on pointer down; don't reopen it on the click.
    if (performance.now() - closedAt.current < 300) return;
    const r = btn.current!.getBoundingClientRect();
    // The timeline sits at the bottom of the screen, so the popover opens upward from the toolbar.
    setPos({ bottom: window.innerHeight - r.top + 6, left: Math.max(8, Math.min(r.left - 12, window.innerWidth - 328)) });
  };
  return (
    <>
      <button
        ref={btn}
        className={'icon-btn' + (pos ? ' on' : '')}
        onClick={toggle}
        disabled={disabled}
        aria-label="Beat sync"
        aria-haspopup="dialog"
        aria-expanded={!!pos}
        title="Beat sync: cut or line up clips on the music's beats"
      >
        <IconBeatSync />
      </button>
      {pos && <BeatSyncPopover bottom={pos.bottom} left={pos.left} close={close} />}
    </>
  );
}

function BeatSyncPopover({ bottom, left, close }: { bottom: number; left: number; close: () => void }) {
  const ref = usePopup(true, close);
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const sources = useMemo(() => musicClips(project), [project]);
  const [pick, setPick] = useState<string | null>(null);
  const source = sources.find((c) => c.id === pick) ?? sources[0];
  const beats = useMemo(() => (source ? musicBeats(project, source.id) : []), [project, source]);
  const [mode, setModeState] = useState<BeatMode>(lastMode);
  const [every, setEveryState] = useState(lastEvery);
  const mainSelected = useMemo(() => {
    const main = mainTrack(project).id;
    return selection.some((id) => project.clips.find((c) => c.id === id)?.trackId === main);
  }, [project, selection]);
  const [scope, setScope] = useState<'selected' | 'all'>(mainSelected ? 'selected' : 'all');
  const targets = useMemo(() => beatTargets(project, mode, selection, scope), [project, mode, selection, scope]);
  const setMode = (m: BeatMode) => setModeState((lastMode = m));
  const setEvery = (n: number) => setEveryState((lastEvery = n));
  const spacing = beatSpacing(beats);
  const bpm = spacing ? Math.round(60 / spacing) : 0;
  const info = MODES.find((m) => m.id === mode)!;
  const verb = mode === 'cut' ? 'Cut' : mode === 'split' ? 'Split' : 'Line up';
  const n = targets.length;
  const why =
    mode === 'place'
      ? 'Select text, stickers or other clips above the main track to line them up.'
      : mode === 'split'
        ? 'Select the video or photo clips to split.'
        : 'Select clips on the main track, or choose the whole main track.';

  return (
    <div className="beat-pop" ref={ref} role="dialog" aria-label="Beat sync" style={{ bottom, left, maxHeight: `calc(100vh - ${bottom + 8}px)` }}>
      <div className="beat-pop-head">
        <IconBeatSync size={16} />
        <span>Beat sync</span>
      </div>
      {!source ? (
        <p className="kf-hint" data-testid="beat-sync-empty">
          Add music on an audio track first. Beat sync follows the beats in it.
        </p>
      ) : (
        <>
          <label className="beat-pop-field">
            <span>Music</span>
            <select className="input" aria-label="Music to follow" value={source.id} onChange={(e) => setPick(e.target.value)}>
              {sources.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {beats.length ? (
            <p className="beat-pop-info" data-testid="beat-sync-info">
              {beats.length} {beats.length === 1 ? 'beat' : 'beats'}
              {bpm ? `, about ${bpm} a minute` : ''}
            </p>
          ) : (
            <div className="beat-pop-find">
              <span>No beats marked in this music yet.</span>
              <button className="btn small" onClick={() => autoBeats(source.id, 1)}>
                Find beats
              </button>
            </div>
          )}
          <div className="seg" role="radiogroup" aria-label="Beat sync mode">
            {MODES.map((m) => (
              <button key={m.id} role="radio" aria-checked={mode === m.id} className={mode === m.id ? 'on' : ''} onClick={() => setMode(m.id)}>
                {m.label}
              </button>
            ))}
          </div>
          <p className="kf-hint">{info.hint}</p>
          <div className="beat-pop-field">
            <span>Beats</span>
            <div className="seg" role="radiogroup" aria-label="Beat step">
              {STEPS.map((s) => (
                <button key={s.n} role="radio" aria-checked={every === s.n} className={every === s.n ? 'on' : ''} onClick={() => setEvery(s.n)}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          {mode === 'cut' && (
            <div className="beat-pop-field">
              <span>Clips</span>
              <div className="seg" role="radiogroup" aria-label="Clips to cut">
                {(['selected', 'all'] as const).map((s) => (
                  <button key={s} role="radio" aria-checked={scope === s} className={scope === s ? 'on' : ''} onClick={() => setScope(s)}>
                    {s === 'selected' ? 'Selected' : 'Whole main track'}
                  </button>
                ))}
              </div>
            </div>
          )}
          {!n && <p className="kf-hint beat-pop-why">{why}</p>}
          <div className="beat-pop-actions">
            <button
              className="btn primary"
              disabled={!beats.length || !n}
              onClick={() => {
                if (applyBeatSync({ mode, sourceId: source.id, every, scope })) close();
              }}
            >
              {n ? `${verb} ${n} ${n === 1 ? 'clip' : 'clips'}` : verb}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
