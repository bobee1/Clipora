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
