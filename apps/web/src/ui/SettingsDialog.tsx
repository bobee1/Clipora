import { ModelsSection } from './ModelsPanel';
import { AppSection } from './InstallApp';
import { LAYOUT_CHOICES } from '@clipora/core';
import { setLayoutChoice, useLayoutChoice } from '../state/screen';
import { useEffect, useState } from 'react';
import { LegalLinks } from './LegalLinks';
import { EDIT_PREF_DEFAULTS, EDIT_PREF_LIMITS, type EditPrefs } from '@clipora/core';
import { createStore, useStore } from '../state/createStore';
import { resetPrefs, setPref, usePrefs } from '../state/prefs';
import { setPreviewAxis, useSkimOn } from '../state/skim';
import { toast } from '../state/editor';
import { IconClose } from './icons';
import { OfflineSection } from './OfflinePanel';

/** Whether the settings window is open. */
export const settingsStore = createStore<{ open: boolean }>({ open: false });
export const useSettingsOpen = () => useStore(settingsStore, (s) => s.open);
export const openSettings = () => settingsStore.set({ open: true });
const closeSettings = () => settingsStore.set({ open: false });

const FIELDS: { k: keyof EditPrefs; label: string; hint: string }[] = [
  { k: 'photo', label: 'Photo length', hint: 'A still photo added to the timeline' },
  { k: 'text', label: 'Text and sticker length', hint: 'Text, stickers and colour clips' },
  { k: 'effect', label: 'Effect and filter length', hint: 'Effects and filters added as their own clip' },
  { k: 'transition', label: 'Transition length', hint: 'A transition put on a cut' },
  { k: 'freeze', label: 'Freeze frame length', hint: 'A freeze frame of the video' },
];

function SecondsField({ k, label, hint, value }: { k: keyof EditPrefs; label: string; hint: string; value: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const [lo, hi] = EDIT_PREF_LIMITS[k];
  const commit = () => {
    if (text.trim() === '') return setText(String(value));
    setPref(k, text);
  };
  return (
    <label className="pref-row">
      <span className="pref-text">
        <span className="pref-label">{label}</span>
        <span className="pref-hint">{hint}</span>
      </span>
      <span className="pref-input">
        <input
          className="input"
          type="number"
          inputMode="decimal"
          min={lo}
          max={hi}
          step={0.1}
          aria-label={label + ' in seconds'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
        s
      </span>
    </label>
  );
}

function fmtBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(0, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(n < 100 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

function StorageRow() {
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);
  const [kept, setKept] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void navigator.storage?.estimate?.().then((e) => live && setEst({ usage: e.usage ?? 0, quota: e.quota ?? 0 })).catch(() => {});
    void navigator.storage?.persisted?.().then((p) => live && setKept(p)).catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const keep = async () => {
    try {
      const ok = (await navigator.storage?.persist?.()) ?? false;
      setKept(ok);
      toast(ok ? 'This browser will keep your projects when it needs space' : 'This browser did not agree to keep them; saving a project file keeps a copy', 4000);
    } catch {
      toast('This browser cannot keep storage on request', 3000);
    }
  };
  return (
    <>
      <div className="pref-row">
        <span className="pref-text">
          <span className="pref-label">Space used</span>
          <span className="pref-hint">Projects, media and saved clips in this browser</span>
        </span>
        <span className="pref-value" data-testid="storage-used">
          {est ? `${fmtBytes(est.usage)}${est.quota ? ` of ${fmtBytes(est.quota)}` : ''}` : 'Unknown'}
        </span>
      </div>
      <div className="pref-row">
        <span className="pref-text">
          <span className="pref-label">Keep my projects</span>
          <span className="pref-hint">Asks the browser not to clear Clipora's storage when the disk is low</span>
        </span>
        {kept ? (
          <span className="pref-value" data-testid="storage-kept">Kept</span>
        ) : (
          <button className="btn" onClick={() => void keep()} disabled={kept === null && !navigator.storage?.persist}>
            Keep
          </button>
        )}
      </div>
    </>
  );
}

/** Which layout the editor uses: picked from the window's size, or the computer or phone layout always. */
function ScreenSection() {
  const choice = useLayoutChoice();
  return (
    <section className="pref-section" aria-label="Screen">
      <h4>Screen</h4>
      <div className="pref-row">
        <span className="pref-text">
          <span className="pref-label">Layout</span>
          <span className="pref-hint">Automatic uses the phone layout in windows under 900 by 560 pixels, and the computer layout in bigger ones</span>
        </span>
        <div className="seg" role="radiogroup" aria-label="Layout">
          {LAYOUT_CHOICES.map((c) => (
            <button key={c.id} role="radio" aria-checked={choice === c.id} className={'seg-btn' + (choice === c.id ? ' on' : '')} onClick={() => setLayoutChoice(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Editor settings: lengths of new clips, the preview axis and this browser's storage. Kept for every project. */
export function SettingsDialog() {
  const open = useSettingsOpen();
  const prefs = usePrefs();
  const skimOn = useSkimOn();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeSettings();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);
  if (!open) return null;
  const changed = (Object.keys(EDIT_PREF_DEFAULTS) as (keyof EditPrefs)[]).some((k) => prefs[k] !== EDIT_PREF_DEFAULTS[k]);
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && closeSettings()}>
      <div className="modal settings-dialog" role="dialog" aria-labelledby="settings-title" aria-modal="true">
        <div className="modal-head">
          <h3 id="settings-title">Settings</h3>
          <button className="icon-btn" aria-label="Close" onClick={closeSettings}>
            <IconClose />
          </button>
        </div>
        <div className="modal-body">
          <section className="pref-section" aria-label="New clips">
            <h4>New clips</h4>
            <p className="pref-note">How long clips are when you add them. Clips already on the timeline keep their length.</p>
            {FIELDS.map((f) => (
              <SecondsField key={f.k} {...f} value={prefs[f.k]} />
            ))}
          </section>
          <section className="pref-section" aria-label="Timeline">
            <h4>Timeline</h4>
            <div className="pref-row">
              <span className="pref-text">
                <span className="pref-label">Preview axis</span>
                <span className="pref-hint">Point at the timeline to see that frame without moving the playhead (S)</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={skimOn}
                aria-label="Preview axis setting"
                className={'switch' + (skimOn ? ' on' : '')}
                onClick={() => setPreviewAxis(!skimOn)}
              >
                <span />
              </button>
            </div>
          </section>
          <ScreenSection />
          <section className="pref-section" aria-label="Storage">
            <h4>Storage</h4>
            <StorageRow />
          </section>
          <AppSection />
          <ModelsSection />
          <OfflineSection />
          <section className="pref-section" aria-label="About">
            <h4>About Clipora</h4>
            <p className="pref-note">Clipora runs in this browser; your media and projects stay on this device.</p>
            <LegalLinks build />
          </section>
          <div className="modal-actions">
            <button className="btn" onClick={resetPrefs} disabled={!changed}>
              Reset lengths
            </button>
            <button className="btn primary" onClick={closeSettings}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
