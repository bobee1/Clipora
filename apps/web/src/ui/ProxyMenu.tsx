import { useCallback, useState } from 'react';
import { useEditor } from '../state/editor';
import { getMedia } from '../media/library';
import { deleteProxies, proxyReport, setProxies, useProxies } from '../media/proxy';
import { usePopup } from './controls';

/**
 * Player bar: proxy media. A switch to edit heavy clips from small copies, what's ready, the copy being made, and a
 * way to delete the copies. Export always uses the full files.
 */
export function ProxyMenu() {
  useEditor((s) => s.mediaVersion);
  const on = useProxies((s) => s.on);
  const making = useProxies((s) => s.making);
  const progress = useProxies((s) => s.progress);
  const unsupported = useProxies((s) => s.unsupported);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = usePopup(open, close);
  const r = proxyReport();
  const busyName = making ? getMedia(making)?.asset.name : null;
  let status: string;
  if (unsupported) status = "This browser can't make proxies. Use a recent Chrome or Edge.";
  else if (!r.heavy) status = 'No heavy clips in this project.';
  else if (making && busyName) status = `Making a proxy for ${busyName}: ${Math.round(progress * 100)}%`;
  else if (!on) status = r.ready ? `${r.ready} of ${r.heavy} heavy clips have a proxy, not in use.` : `${r.heavy} heavy ${r.heavy === 1 ? 'clip' : 'clips'}, no proxies yet.`;
  else status = r.ready === r.heavy ? `All ${r.heavy} heavy ${r.heavy === 1 ? 'clip plays' : 'clips play'} from a proxy.` : `${r.ready} of ${r.heavy} proxies ready.`;
  const dot = on && r.heavy ? (r.ready === r.heavy ? ' ready' : ' working') : '';
  return (
    <div style={{ position: 'relative' }}>
      <button
        className={'ratio-btn proxy-btn' + (on ? ' on' : '')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Proxy media"
        title="Proxy media: smoother editing of heavy clips"
        onClick={() => setOpen((o) => !o)}
      >
        <i className={'proxy-dot' + dot} aria-hidden /> Proxy
      </button>
      {open && (
        <div className="menu proxy-menu" ref={ref} role="dialog" aria-label="Proxy media" data-testid="proxy-menu">
          <div className="proxy-head">
            <span>Use proxies for heavy clips</span>
            <button
              type="button"
              role="switch"
              aria-checked={on}
              aria-label="Use proxies for heavy clips"
              className={'switch' + (on ? ' on' : '')}
              disabled={unsupported}
              onClick={() => setProxies(!on)}
            >
              <span />
            </button>
          </div>
          <p className="proxy-hint">
            Clips bigger than 1280 × 720 play and scrub from a small copy while you edit. Export always uses the full files.
          </p>
          <p className="proxy-status" data-testid="proxy-status" aria-live="polite">
            {status}
          </p>
          {making && (
            <div className="proxy-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
              <span style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
          )}
          {!on && r.ready > 0 && (
            <button className="danger" onClick={() => void deleteProxies()}>
              Delete proxies
            </button>
          )}
        </div>
      )}
    </div>
  );
}
