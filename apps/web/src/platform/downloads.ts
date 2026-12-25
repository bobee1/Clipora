/**
 * Saving files. Inside the Claude app the page uses its downloads capability; in the phone apps (steps 140 and 142) the app
 * saves to its own folder (Downloads > Clipora, or the Files app); in a normal browser tab it falls back to an ordinary download link.
 */
import { isNativeApp, nativeFolder, nativeSave } from './nativeApp';

interface Downloads {
  save(o: { filename: string; data: Blob }): Promise<void>;
}

declare global {
  interface Window {
    claude?: { use?: (cap: string) => Promise<unknown> };
  }
}

let dl: Promise<Downloads | null> | null = null;

function capability(): Promise<Downloads | null> {
  dl ??= (async () => {
    try {
      if (window.claude?.use) return (await window.claude.use('downloads')) as Downloads;
    } catch {
      /* not inside the Claude app */
    }
    return null;
  })();
  return dl;
}

export type SaveResult = 'saved' | 'declined' | 'busy' | 'unavailable' | 'downloaded';

export async function saveFile(filename: string, data: Blob): Promise<SaveResult> {
  if (isNativeApp()) {
    try {
      await nativeSave(filename, data);
      return 'saved';
    } catch (e) {
      console.warn('The phone app could not save the file:', e);
      return 'unavailable';
    }
  }
  const cap = await capability();
  if (cap) {
    try {
      await cap.save({ filename, data });
      return 'saved';
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (code === 'declined') return 'declined';
      if (code === 'rate_limited') return 'busy';
      if (code === 'host_unavailable') return 'unavailable';
      throw e;
    }
  }
  if (window.claude) return 'unavailable';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return 'downloaded';
}

/** Where a saved file went, for the note after saving: " in Downloads > Clipora" in the Android app, " in Files >
 * On My iPhone > Clipora" in the iPhone app, else "". */
export const savedWhere = (): string => (isNativeApp() ? ` in ${nativeFolder()}` : '');

/** Starts asking for the capability early so the first save is quick. */
export function warmDownloads(): void {
  void capability();
}
