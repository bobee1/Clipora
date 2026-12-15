import { useEffect, useMemo, useRef, useState } from 'react';
import { isMac, keyCaps, SHORTCUT_GROUPS, SHORTCUTS } from './shortcuts';
import { IconClose } from './icons';

/** Every keyboard shortcut, grouped and searchable. Opens with Ctrl+/ or ?, or the keyboard button in the top bar. */
export function ShortcutSheet({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('');
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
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
    return SHORTCUT_GROUPS.map((g) => ({ g, items: SHORTCUTS.filter((s) => s.group === g && hit(s)) })).filter((x) => x.items.length);
  }, [q]);
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal shortcut-sheet" role="dialog" aria-labelledby="sc-title" aria-modal="true">
        <div className="modal-head">
          <h3 id="sc-title">Keyboard shortcuts</h3>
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
          <div className="sc-groups">
            {groups.map(({ g, items }) => (
              <section key={g} className="sc-group">
                <h4>{g}</h4>
                <ul>
                  {items.map((s) => (
                    <li key={s.id} data-shortcut={s.id}>
                      <span className="sc-label">{s.label}</span>
                      <span className="sc-keys">
                        {s.keys.map((k, i) => (
                          <span key={k} className="sc-combo">
                            {i > 0 && <span className="sc-or">or</span>}
                            {keyCaps(k).map((c, j) => (
                              <kbd key={j} className="kbd">
                                {c}
                              </kbd>
                            ))}
                          </span>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {!groups.length && <p className="muted">No shortcut matches "{q}".</p>}
          </div>
          <p className="kf-hint" style={{ marginTop: 10 }}>
            {isMac ? '⌘ is the Command key.' : 'On a Mac, use ⌘ where this says Ctrl.'} Shortcuts don't run while you type in a box.
          </p>
        </div>
      </div>
    </div>
  );
}
