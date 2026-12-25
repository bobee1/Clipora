import { isDesktop } from '../platform/desktop';
import { deviceWord, isAndroid, isNativeApp } from '../platform/nativeApp';
import { useEffect } from 'react';
import { toolsOfflineText } from '@clipora/core';
import { forgetToolsOffline, refreshOffline, saveToolsOffline, useOffline, useOfflineReady, useOnline } from '../platform/offline';
import { toast } from '../state/editor';

const mb = (n: number) => `${Math.max(1, Math.round(n / 1048576))} MB`;

/** A small mark at the top of the screen while the device has no connection. */
export function OfflinePill() {
  const online = useOnline();
  const ready = useOfflineReady();
  if (online) return null;
  return (
    <span
      className="offline-pill"
      role="status"
      data-testid="offline-pill"
      title={
        ready === 'ready'
          ? 'No connection. Editing, saving and export work; AI tools work if their files are on this device.'
          : 'No connection. Clipora keeps working, but some of its files may not be on this device yet.'
      }
    >
      Offline
    </span>
  );
}

/** The Offline part of Settings: whether Clipora opens with no connection, and keeping the AI tools' files. */
export function OfflineSection() {
  const supported = useOffline((s) => s.supported);
  const counts = useOffline((s) => s.counts);
  const saving = useOffline((s) => s.saving);
  const online = useOnline();
  const ready = useOfflineReady();
  useEffect(() => {
    void refreshOffline();
  }, []);
  const app = isDesktop() ? 'computer' : isNativeApp() ? deviceWord() : null;
  if (app)
    return (
      <section className="pref-section" aria-label="Offline" data-testid="offline-section">
        <h4>Offline</h4>
        <div className="pref-row">
          <span className="pref-text">
            <span className="pref-label">Connection</span>
            <span className="pref-hint">Projects and media are on this {app}, so editing doesn't need the internet</span>
          </span>
          <span className="pref-value" data-testid="offline-connection">
            {online ? 'Online' : 'Offline'}
          </span>
        </div>
        <div className="pref-row">
          <span className="pref-text">
            <span className="pref-label">Open without internet</span>
            <span className="pref-hint">
              The {app === 'computer' ? 'desktop' : isAndroid() ? 'Android' : app} app's files, with the face, body and background finders and the engine the AI models run on, are on
              this {app}. A tool's model, such as speech or a voice, downloads on its first use and is kept.
            </span>
          </span>
          <span className="pref-value" data-testid="offline-ready">
            Ready
          </span>
        </div>
      </section>
    );
  const allTools = !!counts && counts.toolsTotal > 0 && counts.toolsHave >= counts.toolsTotal;
  const save = async () => {
    const r = await saveToolsOffline();
    if (r.ok) toast('The AI tools are saved on this device and work offline', 4000);
    else if (r.failed) toast(`${r.failed} of the AI tools' files could not be saved. Check the connection and save again.`, 6000);
  };
  const forget = async () => {
    try {
      await forgetToolsOffline();
      toast("The AI tools' files are removed from this device; tools you use download them again", 4000);
    } catch (e) {
      toast('Could not remove them: ' + (e as Error).message, 4000);
    }
  };
  return (
    <section className="pref-section" aria-label="Offline" data-testid="offline-section">
      <h4>Offline</h4>
      <div className="pref-row">
        <span className="pref-text">
          <span className="pref-label">Connection</span>
          <span className="pref-hint">Projects and media are on this device, so editing doesn't need the internet</span>
        </span>
        <span className="pref-value" data-testid="offline-connection">
          {online ? 'Online' : 'Offline'}
        </span>
      </div>
      <div className="pref-row">
        <span className="pref-text">
          <span className="pref-label">Open without internet</span>
          <span className="pref-hint">
            {supported
              ? 'After the first visit, Clipora opens, edits and exports on this device with no connection'
              : 'Works when Clipora is opened from its own address, not inside another page'}
          </span>
        </span>
        <span className="pref-value" data-testid="offline-ready">
          {ready === 'ready' ? 'Ready' : ready === 'preparing' ? (counts ? `Getting ready (${counts.appHave} of ${counts.appTotal})` : 'Getting ready') : 'Not available here'}
        </span>
      </div>
      {supported && (
        <div className="pref-row">
          <span className="pref-text">
            <span className="pref-label">AI tools offline</span>
            <span className="pref-hint">
              The face, body and background finders and the engine the AI models run on
              {counts?.toolsBytes ? ` (${mb(counts.toolsBytes)})` : ''}. A tool's model, such as speech or a voice, is kept after
              its first use.
            </span>
            <span className="pref-hint" data-testid="offline-tools">
              {saving ? `Saving: ${saving.total ? Math.floor((100 * saving.done) / saving.total) : 0}%` : toolsOfflineText(counts)}
            </span>
          </span>
          {allTools ? (
            <button className="btn" data-testid="offline-forget" onClick={() => void forget()} disabled={!!saving}>
              Remove
            </button>
          ) : (
            <button className="btn" data-testid="offline-save" onClick={() => void save()} disabled={!!saving || !online || ready !== 'ready'}>
              {saving ? 'Saving' : 'Save AI tools'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
