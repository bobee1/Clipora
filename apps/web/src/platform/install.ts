import { desktop, isDesktop } from './desktop';
import { isNativeApp } from './nativeApp';
import { installGuide, type InstallGuide } from '@clipora/core';
import { createStore, useStore } from '../state/createStore';

/** The browser's install prompt (beforeinstallprompt), kept until the Install app button uses it. */
interface PromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface InstallState {
  canPrompt: boolean;
  standalone: boolean;
  /** Installed during this visit (appinstalled), while the page itself still runs in the browser tab. */
  justInstalled: boolean;
  /** The steps window is open. */
  open: boolean;
}

let deferred: PromptEvent | null = null;

function isStandalone(): boolean {
  try {
    return matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: window-controls-overlay)').matches || (navigator as { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}

export const installStore = createStore<InstallState>({ canPrompt: false, standalone: isStandalone(), justInstalled: false, open: false });

/** Inside another page (the private preview) Clipora can't be installed, so it offers nothing. */
export const installOffered = (): boolean => {
  if (isDesktop() || isNativeApp()) return false; // the desktop and phone apps are installed already
  try {
    return window.top === window && location.protocol !== 'file:';
  } catch {
    return false;
  }
};

/** Listens for the browser's install prompt and for the app being installed. Called once, at start-up. */
export function startInstall(onInstalled: () => void): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // shown from Clipora's own button instead of the browser's mini bar
    deferred = e as PromptEvent;
    installStore.set({ canPrompt: true });
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installStore.set({ canPrompt: false, justInstalled: true, open: false });
    onInstalled();
  });
  try {
    matchMedia('(display-mode: standalone)').addEventListener('change', () => installStore.set({ standalone: isStandalone() }));
  } catch {
    /* old browsers */
  }
}

export function currentGuide(s: InstallState = installStore.get()): InstallGuide {
  return installGuide({ ua: navigator.userAgent, standalone: s.standalone, canPrompt: s.canPrompt && !!deferred, touchPoints: navigator.maxTouchPoints });
}

export const useInstall = () => useStore(installStore, (s) => s);

/** The Install app button: the browser's own prompt where it has one, otherwise the steps for this browser. */
export async function installApp(): Promise<'accepted' | 'dismissed' | 'steps'> {
  if (deferred) {
    const ev = deferred;
    deferred = null; // a prompt can be shown only once
    installStore.set({ canPrompt: false });
    await ev.prompt();
    const { outcome } = await ev.userChoice;
    return outcome;
  }
  installStore.set({ open: true });
  return 'steps';
}

export const closeInstallSteps = () => installStore.set({ open: false });

/**
 * Opening .clipora project files from the computer's file manager, once Clipora is installed (Chrome and Edge on a
 * computer): the app is started with the file, which opens as a new project.
 */
export function startFileLaunch(open: (f: File) => Promise<unknown>): void {
  // the desktop app hands over the files it was opened with (step 134)
  desktop()?.onOpenFile((name, bytes) => {
    void open(new File([bytes as BlobPart], name)).catch(() => {
      /* the file couldn't be read: nothing opens */
    });
  });
  const lq = (window as unknown as { launchQueue?: { setConsumer(fn: (p: { files?: { getFile(): Promise<File> }[] }) => void): void } }).launchQueue;
  if (!lq) return;
  lq.setConsumer((params) => {
    void (async () => {
      for (const h of params.files ?? []) {
        try {
          await open(await h.getFile());
        } catch {
          /* the file couldn't be read: nothing opens */
        }
      }
    })();
  });
}
