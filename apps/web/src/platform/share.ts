import { shareType, type ShareResult } from '@clipora/core';
import { isNativeApp, nativeShare } from './nativeApp';

/** A file ready for the share sheet: the exported blob with its name and a plain type. */
export function shareableFile(filename: string, blob: Blob): File | null {
  const type = shareType(filename);
  if (!type) return null;
  return new File([blob], filename, { type });
}

/** Inside another page the share sheet may be closed off; a top-level page, or one allowed to share, can use it. */
function allowedHere(): boolean {
  try {
    if (window.top === window) return true;
    const fp = (document as unknown as { featurePolicy?: { allowsFeature(f: string): boolean } }).featurePolicy;
    return !!fp?.allowsFeature('web-share');
  } catch {
    return false;
  }
}

/** Whether these files can go to the share sheet here (phones, and Chrome, Edge and Safari on some computers). */
export function canShareFiles(files: File[]): boolean {
  if (files.length && isNativeApp()) return files.length === 1; // the phone's own share sheet, one file at a time
  if (!files.length || !allowedHere()) return false;
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (typeof nav.share !== 'function' || typeof nav.canShare !== 'function') return false;
  try {
    return nav.canShare({ files });
  } catch {
    return false;
  }
}

/** Opens the share sheet with the files. Must run straight from a tap or click. */
export async function shareFiles(files: File[], title: string): Promise<ShareResult> {
  if (isNativeApp()) {
    try {
      if (files.length !== 1) return 'failed';
      await nativeShare(files[0]!, title);
      return 'shared';
    } catch (e) {
      console.warn('The phone app could not share the file:', e);
      return 'failed';
    }
  }
  try {
    await navigator.share({ files, title });
    return 'shared';
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === 'AbortError') return 'cancelled';
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'blocked';
    return 'failed';
  }
}
