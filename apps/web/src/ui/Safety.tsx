import { Component, useEffect, useState, type ReactNode } from 'react';
import { createStore, useStore } from '../state/createStore';
import { app, closeProject, saveNow } from '../state/actions';
import { canExport } from '../export/encode';

declare const __CLIPORA_BUILD__: string;
/** The build's commit and date, shown on the crash screen and in copied error details. */
export const BUILD = typeof __CLIPORA_BUILD__ === 'string' ? __CLIPORA_BUILD__ : 'dev';

/** For the checks: makes the editor's screen throw on its next draw, as a real fault would. */
export const crashTest = createStore<{ armed: boolean }>({ armed: false });

function CrashTrigger() {
  const armed = useStore(crashTest, (s) => s.armed);
  // Stays armed until the catcher has it, since React draws a failed screen a second time before giving up.
  if (armed) throw new Error('Test fault (from the checks)');
  return null;
}

type Saved = 'saving' | 'saved' | 'failed';
type CrashState = { error: Error | null; saved: Saved; at: string; copied: boolean };

/** What gets copied for a bug report: no project content, only the fault and where it ran. */
export function errorDetails(e: Error): string {
  return [
    `Clipora ${BUILD}`,
    `Time: ${new Date().toISOString()}`,
    `Screen: ${app.get().screen}`,
    `Browser: ${navigator.userAgent}`,
    `Error: ${e.name}: ${e.message}`,
    (e.stack || '').split('\n').slice(0, 12).join('\n'),
  ].join('\n');
}

/**
 * Catches a fault anywhere in the screens below it and shows a recovery screen instead of a blank page. The project
 * lives outside React, so it is saved first; Back to projects or Reload carry on from that save.
 */
export class CrashBoundary extends Component<{ children: ReactNode }, CrashState> {
  override state: CrashState = { error: null, saved: 'saving', at: '', copied: false };

  static getDerivedStateFromError(error: Error): Partial<CrashState> {
    return { error, saved: 'saving', copied: false };
  }

  override componentDidCatch(error: Error) {
    crashTest.set({ armed: false });
    console.error('Clipora fault:', error);
    saveNow(true).then(
      () => this.setState({ saved: 'saved', at: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) }),
      () => this.setState({ saved: 'failed' }),
    );
  }

  private back = () => {
    const done = () => this.setState({ error: null });
    if (app.get().screen === 'home') return done();
    closeProject().catch(() => app.set({ screen: 'home' })).finally(done);
  };

  private copy = async () => {
    if (!this.state.error) return;
    try {
      await navigator.clipboard.writeText(errorDetails(this.state.error));
      this.setState({ copied: true });
    } catch {
      this.setState({ copied: false });
    }
  };

  override render() {
    const { error, saved, at, copied } = this.state;
    if (!error) return this.props.children;
    const note =
      saved === 'saving'
        ? 'Saving your project…'
        : saved === 'saved'
          ? `Your project was saved at ${at}, so nothing since your last change is lost.`
          : "Clipora couldn't save just now. Your last autosave is still kept.";
    return (
      <div className="crash" role="alertdialog" aria-labelledby="crash-title" data-testid="crash-screen">
        <div className="crash-card">
          <h1 id="crash-title">Something went wrong in Clipora</h1>
          <p data-testid="crash-saved">{note}</p>
          <p className="crash-error">{error.message || String(error)}</p>
          <div className="crash-actions">
            <button className="btn primary" onClick={() => location.reload()} disabled={saved === 'saving'}>
              Reload Clipora
            </button>
            <button className="btn" onClick={this.back} disabled={saved === 'saving'}>
              Back to projects
            </button>
            <button className="btn" onClick={this.copy}>
              {copied ? 'Copied' : 'Copy error details'}
            </button>
          </div>
          <p className="crash-build">Build {BUILD}</p>
        </div>
      </div>
    );
  }
}

/** The editor's screens with the fault catcher and the test trigger. */
export function Guarded({ children }: { children: ReactNode }) {
  return (
    <CrashBoundary>
      <CrashTrigger />
      {children}
    </CrashBoundary>
  );
}

const NOTICE_KEY = 'clipora.notice.browser';

/** What this browser can't do, if anything; null when it runs everything Clipora needs. */
export function browserGaps(): string | null {
  const store = typeof indexedDB !== 'undefined';
  const webgl = (() => {
    try {
      return !!document.createElement('canvas').getContext('webgl2');
    } catch {
      return false;
    }
  })();
  if (!store) return "This browser can't keep projects, so nothing you make here will be saved. Use a recent Chrome or Edge.";
  if (!webgl) return "This browser can't run Clipora's colour and effects engine, so the preview may be wrong. Use a recent Chrome or Edge.";
  if (!canExport()) return "This browser can edit but can't make video files. Use a recent Chrome or Edge to export.";
  return null;
}

/** A banner on the projects screen when the browser lacks something Clipora needs; can be closed, and stays closed. */
export function BrowserNotice({ gaps = browserGaps() }: { gaps?: string | null }) {
  const [shut, setShut] = useState(() => {
    try {
      return localStorage.getItem(NOTICE_KEY) === gaps;
    } catch {
      return false;
    }
  });
  if (!gaps || shut) return null;
  return (
    <div className="browser-notice" role="status" data-testid="browser-notice">
      <span>{gaps}</span>
      <button
        className="btn small"
        onClick={() => {
          try {
            localStorage.setItem(NOTICE_KEY, gaps);
          } catch {
            /* private mode: closes for now */
          }
          setShut(true);
        }}
      >
        Close
      </button>
    </div>
  );
}

export const MIN_W = 900;
export const MIN_H = 560;
const SMALL_KEY = 'clipora.notice.small';

/** Over everything on screens too small for the editor's panels; Continue anyway hides it for this visit. */
export function SmallScreenNotice() {
  const [size, setSize] = useState(() => [window.innerWidth, window.innerHeight]);
  const [go, setGo] = useState(() => sessionStorage.getItem(SMALL_KEY) === '1');
  useEffect(() => {
    const on = () => setSize([window.innerWidth, window.innerHeight]);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  if (go || (size[0]! >= MIN_W && size[1]! >= MIN_H)) return null;
  return (
    <div className="small-screen" role="dialog" aria-labelledby="small-title" data-testid="small-screen">
      <div className="crash-card">
        <h1 id="small-title">Clipora needs a bigger screen</h1>
        <p>
          The editor's timeline and panels need a window at least {MIN_W} by {MIN_H} pixels. Use a computer or tablet,
          or make this window larger. A phone app is planned.
        </p>
        <div className="crash-actions">
          <button
            className="btn"
            onClick={() => {
              sessionStorage.setItem(SMALL_KEY, '1');
              setGo(true);
            }}
          >
            Continue anyway
          </button>
        </div>
      </div>
    </div>
  );
}
