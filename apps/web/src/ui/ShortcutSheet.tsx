import { useEffect, useMemo, useRef, useState } from 'react';
import { comboFromKey, comboProblem, conflictsFor } from '@clipora/core';
import {
  changedShortcutCount,
  currentKeymap,
  isChangedShortcut,
  isMac,
  keyCaps,
  resetAllShortcuts,
  resetShortcut,
  setShortcutKeys,
  SHORTCUT_GROUPS,
  shortcutById,
  SHORTCUTS,
  useKeymapVersion,
} from './shortcuts';
import { IconClose } from './icons';
import { toast } from '../state/editor';

const capsText = (combo: string) => keyCaps(combo).join(isMac ? '' : '+');

function Combo({ combo }: { combo: string }) {
  return (
    <>
      {keyCaps(combo).map((c, j) => (
        <kbd key={j} className="kbd">
          {c}
        </kbd>
      ))}
    </>
  );
}

/** A key the person pressed that another shortcut already uses, waiting for "Use here" or "Cancel". */
interface Pending {
  id: string;
  combo: string;
  others: string[];
}

/**
 * Every keyboard shortcut, grouped and searchable. Opens with Ctrl+/ or ?, or the keyboard button in the top bar.
 * "Change keys" lets the person put any shortcut on keys of their own; the change is kept in this browser.
 */
export function ShortcutSheet({ onClose }: { onClose: () => void }) {
  const version = useKeymapVersion();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(false);
  const [recording, setRecording] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const rec = useRef<string | null>(null);
  rec.current = recording;

  useEffect(() => {
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const id = rec.current;
      if (id) {
        // Recording a new key: every press is caught here, so nothing else runs.
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
          setRecording(null);
          setProblem(null);
          return;
        }
        const combo = comboFromKey(e);
        if (!combo) return; // only Ctrl, Shift or Alt so far
        const why = comboProblem(combo);
        if (why) {
          setProblem({
            id,
            text:
              why === 'browser'
                ? `Your browser keeps ${capsText(combo)} for itself. Try another key.`
                : `${capsText(combo)} is kept for closing windows and moving between boxes. Try another key.`,
          });
          return;
        }
        setProblem(null);
        setRecording(null);
        const others = conflictsFor(currentKeymap(), id, combo);
        if (others.length) setPending({ id, combo, others });
        else {
          setShortcutKeys(id, [combo]);
          toast(`${shortcutById(id)?.label}: ${capsText(combo)}`, 1600);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const groups = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (s: (typeof SHORTCUTS)[number]) => {
      const text = (s.label + ' ' + s.group + ' ' + s.keys.map((k) => keyCaps(k).join(' ')).join(' ')).toLowerCase();
      return words.every((w) => text.includes(w));
    };
    return SHORTCUT_GROUPS.map((g) => ({ g, items: SHORTCUTS.filter((s) => s.group === g && hit(s) && (!editing || !s.info)) })).filter(
      (x) => x.items.length,
    );
  }, [q, editing, version]);

  const changed = changedShortcutCount();
  const startRecording = (id: string) => {
    setPending(null);
    setProblem(null);
    // Nothing keeps focus, so Space or Enter is caught as the new key instead of pressing a button.
    (document.activeElement as HTMLElement | null)?.blur();
    setRecording(id);
  };
  const toggleEditing = () => {
    setEditing(!editing);
    setRecording(null);
    setPending(null);
    setProblem(null);
  };

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal shortcut-sheet' + (editing ? ' editing' : '')} role="dialog" aria-labelledby="sc-title" aria-modal="true">
        <div className="modal-head">
          <h3 id="sc-title">Keyboard shortcuts</h3>
          <button className={'btn small sc-edit-toggle' + (editing ? ' on' : '')} aria-pressed={editing} onClick={toggleEditing}>
            {editing ? 'Done changing' : 'Change keys'}
          </button>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <IconClose />
          </button>
        </div>
        <div className="modal-body">
          <input
            ref={box}
            className="input"
            type="search"
            placeholder="Search shortcuts"
            aria-label="Search shortcuts"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {editing && (
            <div className="sc-edit-bar">
              <span className="muted">Pick Change, then press the keys you want. Esc stops without changing.</span>
              <button className="btn small" disabled={!changed} onClick={() => resetAllShortcuts()}>
                Reset all keys{changed ? ` (${changed})` : ''}
              </button>
            </div>
          )}
          <div className="sc-groups">
            {groups.map(({ g, items }) => (
              <section key={g} className="sc-group">
                <h4>{g}</h4>
                <ul>
                  {items.map((s) => {
                    const own = !s.info && isChangedShortcut(s.id);
                    return (
                      <li key={s.id} data-shortcut={s.id} className={own ? 'own' : undefined}>
                        <span className="sc-label">{s.label}</span>
                        <span className="sc-keys">
                          {recording === s.id ? (
                            <span className="sc-recording" data-testid="sc-recording">
                              Press the new keys…
                            </span>
                          ) : s.keys.length ? (
                            s.keys.map((k, i) => (
                              <span key={k} className="sc-combo">
                                {i > 0 && <span className="sc-or">or</span>}
                                <Combo combo={k} />
                              </span>
                            ))
                          ) : (
                            <span className="sc-none">No key</span>
                          )}
                        </span>
                        {editing && !s.info && (
                          <span className="sc-actions">
                            <button className="btn small" aria-label={`Change ${s.label}`} onClick={() => startRecording(s.id)}>
                              Change
                            </button>
                            {own && (
                              <button className="btn small ghost" aria-label={`Reset ${s.label}`} onClick={() => resetShortcut(s.id)}>
                                Reset
                              </button>
                            )}
                          </span>
                        )}
                        {problem?.id === s.id && (
                          <p className="sc-problem" role="alert">
                            {problem.text}
                          </p>
                        )}
                        {pending?.id === s.id && (
                          <div className="sc-conflict" role="alert">
                            <span>
                              {capsText(pending.combo)} is used by {pending.others.map((o) => shortcutById(o)?.label).join(' and ')}.
                            </span>
                            <button
                              className="btn small primary"
                              onClick={() => {
                                setShortcutKeys(pending.id, [pending.combo]);
                                toast(`${s.label}: ${capsText(pending.combo)}`, 1600);
                                setPending(null);
                              }}
                            >
                              Use here
                            </button>
                            <button className="btn small" onClick={() => setPending(null)}>
                              Cancel
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {!groups.length && <p className="muted">No shortcut matches "{q}".</p>}
          </div>
          <p className="kf-hint" style={{ marginTop: 10 }}>
            {isMac ? '⌘ is the Command key.' : 'On a Mac, use ⌘ where this says Ctrl.'} Shortcuts don't run while you type in a box.
            {changed > 0 && !editing && ` ${changed} shortcut${changed === 1 ? ' is' : 's are'} on your own keys.`}
          </p>
        </div>
      </div>
    </div>
  );
}
