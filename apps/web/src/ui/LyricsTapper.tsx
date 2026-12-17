/** The bar shown while tapping along with a song: the line to tap next, and the keys to use. */
import { useEffect } from 'react';
import { lyricLines } from '@clipora/core';
import { cancelTapping, finishTapping, tap, undoTap, useLyrics } from '../state/lyricsActions';

export function LyricsTapper() {
  const tapping = useLyrics((s) => s.tapping);
  const text = useLyrics((s) => s.text);
  const taps = useLyrics((s) => s.taps);
  useEffect(() => {
    if (!tapping) return;
    const key = (e: KeyboardEvent) => {
      const k = e.key;
      if (k === ' ' || k === 't' || k === 'T' || k === 'ArrowDown') tap();
      else if (k === 'Backspace') undoTap();
      else if (k === 'Enter') finishTapping();
      else if (k === 'Escape') cancelTapping();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [tapping]);
  if (!tapping) return null;
  const lines = lyricLines(text);
  const next = lines[taps.length];
  const after = lines[taps.length + 1];
  const now = taps.length ? lines[taps.length - 1] : null;
  return (
    <div className="lyrics-tapper" role="dialog" aria-label="Tap along with the song" data-testid="lyrics-tapper">
      <div className="lt-count">
        Line {Math.min(taps.length + 1, lines.length)} of {lines.length}
      </div>
      {now && <div className="lt-now">{now}</div>}
      <div className="lt-next">{next ?? ''}</div>
      {after && <div className="lt-after">{after}</div>}
      <button className="btn primary lt-tap" onClick={() => tap()}>
        Tap when this line starts
      </button>
      <div className="lt-row">
        <button className="btn small" onClick={() => undoTap()} disabled={!taps.length}>
          Undo tap
        </button>
        <button className="btn small" onClick={() => finishTapping()} disabled={!taps.length}>
          Done
        </button>
        <button className="btn small ghost" onClick={() => cancelTapping()}>
          Cancel
        </button>
      </div>
      <p className="lt-keys">Space or T taps, Backspace takes a tap back, Enter finishes, Esc cancels.</p>
    </div>
  );
}
