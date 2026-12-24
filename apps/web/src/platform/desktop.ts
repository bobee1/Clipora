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
}

export function desktop(): DesktopBridge | null {
  const d = (globalThis as { cliporaDesktop?: DesktopBridge }).cliporaDesktop;
  return d && typeof d.version === 'string' && typeof d.onOpenFile === 'function' ? d : null;
}

export const isDesktop = (): boolean => desktop() !== null;

/** What to call the computer in notes: "Windows", "this Mac" or "this computer". */
export const desktopName = (): string => {
  const p = desktop()?.platform;
  return p === 'win32' ? 'Windows' : p === 'darwin' ? 'macOS' : 'this computer';
};
