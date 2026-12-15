import { useState } from 'react';
import { createStore, useStore } from '../state/createStore';

interface ConfirmState {
  open: boolean;
  title: string;
  body: string;
  action: string;
  danger: boolean;
  resolve: ((ok: boolean) => void) | null;
}

const confirmStore = createStore<ConfirmState>({ open: false, title: '', body: '', action: 'OK', danger: false, resolve: null });

/** In-page confirmation (browser confirm() boxes are blocked inside embedded pages). */
export function confirmDialog(o: { title: string; body?: string; action?: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    confirmStore.set({ open: true, title: o.title, body: o.body ?? '', action: o.action ?? 'OK', danger: !!o.danger, resolve });
  });
}

export function ConfirmHost() {
  const s = useStore(confirmStore, (x) => x);
  if (!s.open) return null;
  const done = (ok: boolean) => {
    s.resolve?.(ok);
    confirmStore.set({ open: false, resolve: null });
  };
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && done(false)}>
      <div className="modal" role="alertdialog" aria-labelledby="cf-title" style={{ width: 'min(420px, 92vw)' }}>
        <div className="modal-head">
          <h3 id="cf-title">{s.title}</h3>
        </div>
        <div className="modal-body">
          {s.body && <p style={{ margin: '4px 0 0', color: 'var(--text-2)' }}>{s.body}</p>}
          <div className="modal-actions">
            <button className="btn" onClick={() => done(false)}>
              Cancel
            </button>
            <button
              className="btn primary"
              autoFocus
              style={s.danger ? { background: '#d9364f' } : undefined}
              onClick={() => done(true)}
            >
              {s.action}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface PromptState {
  open: boolean;
  title: string;
  label: string;
  value: string;
  action: string;
  resolve: ((v: string | null) => void) | null;
}

const promptStore = createStore<PromptState>({ open: false, title: '', label: '', value: '', action: 'OK', resolve: null });

/** In-page text question; resolves to the trimmed text, or null when cancelled. */
export function promptDialog(o: { title: string; label: string; value?: string; action?: string }): Promise<string | null> {
  return new Promise((resolve) => {
    promptStore.set({ open: true, title: o.title, label: o.label, value: o.value ?? '', action: o.action ?? 'OK', resolve });
  });
}

function PromptBox({ s }: { s: PromptState }) {
  const [v, setV] = useState(s.value);
  const done = (val: string | null) => {
    s.resolve?.(val);
    promptStore.set({ open: false, resolve: null });
  };
  const ok = v.trim().length > 0;
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && done(null)}>
      <form
        className="modal"
        role="dialog"
        aria-labelledby="pr-title"
        style={{ width: 'min(420px, 92vw)' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) done(v.trim());
        }}
        onKeyDown={(e) => e.key === 'Escape' && done(null)}
      >
        <div className="modal-head">
          <h3 id="pr-title">{s.title}</h3>
        </div>
        <div className="modal-body">
          <label className="field" style={{ display: 'grid', gap: 6, marginTop: 6 }}>
            <span>{s.label}</span>
            <input className="input" autoFocus value={v} maxLength={80} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.select()} />
          </label>
          <div className="modal-actions">
            <button type="button" className="btn" onClick={() => done(null)}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={!ok}>
              {s.action}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export function PromptHost() {
  const s = useStore(promptStore, (x) => x);
  if (!s.open) return null;
  return <PromptBox key={s.title + s.value} s={s} />;
}
