/**
 * The Clipora desktop app (step 134): the same editor, run by Electron from files on the computer. Its preload
 * script puts a small, fixed bridge on the page as window.cliporaDesktop; in a browser there is none.
 */
export interface DesktopBridge {
  /** The desktop app's own version, e.g. "0.2.0". */
  version: string;
  /** 'win32', 'darwin' or 'linux'. */
  platform: string;
  /** Called with each .clipora file the app is opened with (from the file manager, or a second launch). */
  onOpenFile(fn: (name: string, bytes: Uint8Array) => void): void;
  /** Updates (step 135): the state now and each change after. Older desktop apps have none of these. */
  onUpdate?(fn: (s: Partial<UpdateState>) => void): void;
  checkForUpdates?(): Promise<boolean>;
  installUpdate?(): Promise<boolean>;
}

export interface UpdateState {
  /** Whether this copy can update itself (the installed Windows app). */
  supported: boolean;
  state: 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' | 'error';
  version: string | null;
  percent: number;
  checkedAt: number | null;
  /** Set for a check the person asked for: 'offline', 'none-published' or 'failed'. */
  error: string | null;
  /** Why it can't update itself: 'mac' (the Mac app, which isn't signed by Apple) or 'not-installed'. */
  reason?: 'mac' | 'not-installed' | null;
}

export function desktop(): DesktopBridge | null {
  const d = (globalThis as { cliporaDesktop?: DesktopBridge }).cliporaDesktop;
  return d && typeof d.version === 'string' && typeof d.onOpenFile === 'function' ? d : null;
}

export const isDesktop = (): boolean => desktop() !== null;

/** What to call the computer in notes: "Windows", "this Mac" or "this computer". */
export const desktopName = (): string => {
  const p = desktop()?.platform;
  return p === 'win32' ? 'Windows' : p === 'darwin' ? 'Mac' : 'this computer';
};
