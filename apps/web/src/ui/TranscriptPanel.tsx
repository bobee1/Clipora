/** Edit by transcript: the captions as running text. Pick words and cut them, or cut the filler words in one go. */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { captionGroups, isFiller, repeatIndexes, transcriptOf } from '@clipora/core';
import { getPlayhead, onPlayhead, useEditor } from '../state/editor';
import { player } from '../engine/player';
import {
  clearWordSelection,
  cutWords,
  removeFillerWords,
  selectRange,
  selectWord,
  shownGroup,
  transcriptUi,
  useTranscriptUi,
} from '../state/transcriptActions';

/** A pause this long starts a new paragraph. */
const PARAGRAPH_GAP = 1.2;

export function TranscriptAsset({ onCaptions }: { onCaptions: () => void }) {
  const project = useEditor((s) => s.project);
  const want = useTranscriptUi((s) => s.group);
  const sel = useTranscriptUi((s) => s.sel);
  const groups = useMemo(() => captionGroups(project), [project]);
  const group = shownGroup(project, want);
  const words = useMemo(() => (group ? transcriptOf(project, group) : []), [project, group]);
  const fillers = useMemo(() => {
    const rep = new Set(repeatIndexes(words));
    return words.map((w, i) => isFiller(w.w) || rep.has(i));
  }, [words]);
  const nFill = fillers.filter(Boolean).length;
  const [now, setNow] = useState(getPlayhead());
  useEffect(() => onPlayhead(setNow), []);
  const drag = useRef<number | null>(null);
  useEffect(() => {
    const up = () => (drag.current = null);
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);
  // Words change after a cut or an undo: keep only choices that still exist.
  useEffect(() => {
    const s = transcriptUi.get().sel;
    if (s.some((i) => i >= words.length)) clearWordSelection();
  }, [words.length]);

  if (!group) {
    return (
      <div className="transcript-asset" data-testid="transcript">
        <div className="subhead">Edit by transcript</div>
        <p className="kf-hint" style={{ marginTop: 0 }}>
          Cut your video by deleting words from its text. Make captions first, from the speech in the project or from a subtitle file.
        </p>
        <button className="btn primary" style={{ width: '100%' }} onClick={onCaptions}>
          Go to Captions
        </button>
      </div>
    );
  }

  const speaking = (() => {
    for (let i = words.length - 1; i >= 0; i--) if (now >= words[i]!.t0 - 1e-6) return now <= words[i]!.t1 + 0.25 ? i : -1;
    return -1;
  })();
  const chosen = new Set(sel);
  const approx = words.some((w) => w.approx);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      if (sel.length) cutWords(sel);
    } else if (e.key === 'Escape' && sel.length) {
      e.stopPropagation();
      clearWordSelection();
    } else if ((e.key === 'a' || e.key === 'A') && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.stopPropagation();
      if (words.length) selectRange(0, words.length - 1);
    }
  };

  const paragraphs: number[][] = [];
  words.forEach((w, i) => {
    if (!paragraphs.length || w.t0 - words[i - 1]!.t1 > PARAGRAPH_GAP) paragraphs.push([]);
    paragraphs[paragraphs.length - 1]!.push(i);
  });

  return (
    <div className="transcript-asset" data-testid="transcript">
      <div className="subhead">Edit by transcript</div>
      {groups.length > 1 && (
        <label className="field">
          <span>Captions</span>
          <select className="input" aria-label="Caption set" value={group} onChange={(e) => transcriptUi.set({ group: e.target.value, sel: [], anchor: -1 })}>
            {groups.map((g, i) => (
              <option key={g} value={g}>
                Caption set {i + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="transcript-tools">
        <button className="btn small" data-testid="remove-fillers" disabled={!nFill} onClick={() => removeFillerWords()} title="Cuts um, uh and the like, and words said twice in a row">
          Remove filler words{nFill ? ` (${nFill})` : ''}
        </button>
        <button className="btn small danger" data-testid="cut-words" disabled={!sel.length} onClick={() => cutWords(sel)}>
          Delete {sel.length ? (sel.length === 1 ? '1 word' : `${sel.length} words`) : 'words'}
        </button>
      </div>
      <p className="kf-hint">
        Click a word to go to it. Drag or Shift-click to pick more, then press Delete to cut them from the video.
        {' Music that auto ducking turns down keeps playing; lock a track to leave it as it is.'}
        {approx && ' These captions have no word times, so each word’s time is estimated from its line.'}
      </p>
      <div className="transcript-text" role="listbox" aria-multiselectable="true" aria-label="Transcript" tabIndex={0} onKeyDown={onKey} onPointerMove={(e) => {
          // Dragging picks every word from where it started to the word under the pointer.
          if (drag.current === null || !(e.buttons & 1)) return;
          const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-i]');
          if (el && e.currentTarget.contains(el)) selectRange(drag.current, Number(el.dataset.i));
        }}>
        {paragraphs.map((para, k) => (
          <p key={k}>
            {para.map((i) => {
              const w = words[i]!;
              return (
                <Fragment key={i}>
                <span
                  role="option"
                  aria-selected={chosen.has(i)}
                  data-i={i}
                  className={'tw' + (chosen.has(i) ? ' on' : '') + (fillers[i] ? ' filler' : '') + (i === speaking ? ' now' : '')}
                  title={fillers[i] ? 'Filler word' : undefined}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    (e.currentTarget.parentElement?.parentElement as HTMLElement | null)?.focus();
                    if (e.shiftKey) selectWord(i, true);
                    else {
                      selectWord(i);
                      player.seek(w.t0 + 1e-3);
                    }
                    drag.current = e.shiftKey ? transcriptUi.get().anchor : i;
                    e.preventDefault();
                  }}
                >
                  {w.w}
                </span>{' '}
                </Fragment>
              );
            })}
          </p>
        ))}
      </div>
    </div>
  );
}
