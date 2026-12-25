import { checkForUpdates, installUpdate, RELEASES_URL, updateLater, updateLine, useUpdates } from '../state/updates';
import { desktop, desktopName } from '../platform/desktop';
import { useEffect, useState } from 'react';
import { deviceWord, isIosApp, isNativeApp, nativeFolder, nativeInfo, type NativeInfo } from '../platform/nativeApp';
import { closeInstallSteps, currentGuide, installApp, installOffered, useInstall } from '../platform/install';
import { toast } from '../state/editor';
import { IconClose, IconInstall } from './icons';

/** The projects screen's Install app button; gone once Clipora runs as an installed app. */
export function InstallButton() {
  const s = useInstall();
  if (!installOffered() || s.standalone || s.justInstalled) return null;
  return (
    <button className="btn install-btn" data-testid="install-btn" onClick={() => void runInstall()} title="Install Clipora: open it from your home screen, Dock or Start menu, in its own window">
      <IconInstall size={16} /> Install app
    </button>
  );
}

export async function runInstall(): Promise<void> {
  const r = await installApp();
  if (r === 'dismissed') toast('Not installed. You can install Clipora any time from Install app.');
}

/** Settings > App: whether Clipora is installed, and the way to install it. */
export function AppSection() {
  const s = useInstall();
  const g = currentGuide(s);
  const d = desktop();
  if (isNativeApp()) return <PhoneAppSection />;
  if (d)
    return (
      <section className="pref-section" aria-label="App">
        <h4>App</h4>
        <div className="pref-row">
          <span className="pref-text">
            <span className="pref-label">Clipora for {desktopName()}</span>
            <span className="pref-hint" data-testid="install-state">
              You're using the desktop app, version {d.version}.{' '}
              {d.platform === 'darwin' ? 'It opens from Applications or the Dock' : 'It opens from the Start menu or desktop'}, works offline, and
              opens .clipora project files.
            </span>
          </span>
        </div>
        <UpdateRow />
      </section>
    );
  return (
    <section className="pref-section" aria-label="App">
      <h4>App</h4>
      <div className="pref-row">
        <span className="pref-text">
          <span className="pref-label">Install Clipora</span>
          <span className="pref-hint" data-testid="install-state">
            {!installOffered()
              ? 'Open Clipora at its own address to install it.'
              : g.state === 'installed'
                ? 'Clipora is running as an installed app.'
                : s.justInstalled
                  ? 'Installed. Open Clipora from your home screen, Dock or Start menu.'
                  : g.state === 'unsupported'
                    ? g.why
                    : 'Open Clipora from your home screen, Dock or Start menu, in its own window. It works offline once installed.'}
          </span>
        </span>
        {installOffered() && g.state !== 'installed' && g.state !== 'unsupported' && !s.justInstalled && (
          <button className="btn" onClick={() => void runInstall()}>
            <IconInstall size={14} /> Install
          </button>
        )}
      </div>
    </section>
  );
}

/** Settings > App in the phone apps (Android, step 140; iPhone and iPad, step 142): the version, and how updates come. */
function PhoneAppSection() {
  const [i, setI] = useState<NativeInfo | null>(null);
  useEffect(() => {
    void nativeInfo().then(setI);
  }, []);
  const ios = isIosApp();
  const name = ios ? deviceWord() : 'Android';
  const release = i?.build === 'release';
  return (
    <section className="pref-section" aria-label="App">
      <h4>App</h4>
      <div className="pref-row">
        <span className="pref-text">
          <span className="pref-label">Clipora for {name}</span>
          <span className="pref-hint" data-testid="install-state">
            You're using the {name} app{i?.version ? `, version ${i.version}` : ''}. It opens from your home screen, works offline, and saves to{' '}
            {nativeFolder()}.
          </span>
        </span>
      </div>
      <div className="pref-row">
        <span className="pref-text">
          <span className="pref-label">Updates</span>
          <span className="pref-hint" data-testid="update-line">
            {ios
              ? release
                ? 'New versions come through the App Store or TestFlight and install over this one; your projects stay.'
                : 'This is a test build for checking Clipora on a simulator. To run on a real iPhone or iPad it has to be signed with an Apple developer account.'
              : release
                ? "New versions are on Clipora's Releases page. Install the newer app over this one; your projects stay."
                : 'This is a test build. A newer version installs only after removing this one, which removes its projects, so save the ones you want as project files first.'}
          </span>
        </span>
        {!ios && (
          <button className="btn" onClick={() => window.open(RELEASES_URL, '_blank', 'noopener')}>
            Open Releases
          </button>
        )}
      </div>
    </section>
  );
}

/** The steps for browsers that have no install prompt of their own (Safari, Firefox on Android). */
export function InstallSteps() {
  const s = useInstall();
  useEffect(() => {
    if (!s.open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeInstallSteps();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [s.open]);
  if (!s.open) return null;
  const g = currentGuide(s);
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && closeInstallSteps()}>
      <div className="modal install-steps" role="dialog" aria-labelledby="install-title" aria-modal="true" data-testid="install-steps">
        <div className="modal-head">
          <h3 id="install-title">Install Clipora</h3>
          <button className="icon-btn" aria-label="Close" onClick={closeInstallSteps}>
            <IconClose />
          </button>
        </div>
        <div className="modal-body">
          {g.state === 'steps' && (
            <>
              <p className="pref-note">Clipora then opens in its own window, from its icon, and works offline.</p>
              <ol className="install-list">
                {g.steps.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ol>
            </>
          )}
          {g.state === 'unsupported' && <p className="pref-note">{g.why}</p>}
          {g.state === 'installed' && <p className="pref-note">Clipora is already running as an installed app.</p>}
          <div className="modal-actions">
            <button className="btn primary" onClick={closeInstallSteps}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Settings > App > Updates, in the desktop app (step 135). */
function UpdateRow() {
  const u = useUpdates((s) => s);
  if (!desktop()?.onUpdate) return null;
  return (
    <div className="pref-row">
      <span className="pref-text">
        <span className="pref-label">Updates</span>
        <span className="pref-hint" data-testid="update-state">
          {updateLine(u)}
        </span>
      </span>
      {u.supported && u.state === 'ready' ? (
        <button className="btn primary" data-testid="update-restart" onClick={() => void installUpdate()}>
          Restart to update
        </button>
      ) : u.supported ? (
        <button className="btn" data-testid="update-check" disabled={u.state === 'checking' || u.state === 'downloading'} onClick={() => void checkForUpdates()}>
          Check for updates
        </button>
      ) : u.reason === 'mac' ? (
        <button className="btn" data-testid="update-releases" onClick={() => window.open(RELEASES_URL, '_blank')}>
          Open Releases
        </button>
      ) : null}
    </div>
  );
}

/** A bar across the bottom once a new version is downloaded: restart now, or later (it installs on close). */
export function UpdateBar() {
  const u = useUpdates((s) => s);
  if (u.state !== 'ready' || u.later) return null;
  return (
    <div className="update-bar" role="status" data-testid="update-bar">
      <span>Clipora {u.version} is ready to install.</span>
      <button className="btn primary" data-testid="update-bar-restart" onClick={() => void installUpdate()}>
        Restart to update
      </button>
      <button className="btn" data-testid="update-bar-later" onClick={updateLater} title="It installs when you next close Clipora">
        Later
      </button>
    </div>
  );
}
