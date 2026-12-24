import { desktop, type UpdateState } from '../platform/desktop';
import { createStore, useStore } from './createStore';

/** The desktop app's update, as its updater reports it (step 135); stays idle in a browser. */
export const updates = createStore<UpdateState & { later: boolean }>({
  supported: false,
  state: 'idle',
  version: null,
  percent: 0,
  checkedAt: null,
  error: null,
  later: false,
});
export const useUpdates = <T,>(pick: (s: UpdateState & { later: boolean }) => T) => useStore(updates, pick);

export function startUpdates(): void {
  const d = desktop();
  if (!d?.onUpdate) return;
  d.onUpdate((s) => updates.set({ ...s }));
}

export const checkForUpdates = () => desktop()?.checkForUpdates?.();
export const installUpdate = () => desktop()?.installUpdate?.();
export const updateLater = () => updates.set({ later: true });

/** Where new versions of the desktop app are published. */
export const RELEASES_URL = 'https://github.com/bobee1/Clipora/releases/latest';

/** One line for Settings > App about where the update stands. */
export function updateLine(s: UpdateState, now = Date.now()): string {
  if (!s.supported)
    return s.reason === 'mac'
      ? 'The Mac app doesn’t update itself yet. To update, download the newest version from Releases and replace the app.'
      : 'This copy runs from the Clipora code, so it doesn’t update itself.';
  switch (s.state) {
    case 'checking':
      return 'Looking for a newer version…';
    case 'downloading':
      return `Downloading Clipora ${s.version ?? ''}: ${s.percent}%`.replace('  ', ' ');
    case 'ready':
      return `Clipora ${s.version} is ready. Restart to update, or it installs when you next close Clipora.`;
    case 'latest':
      return `You have the newest version.${s.checkedAt ? ` Checked ${ago(now - s.checkedAt)}.` : ''}`;
    case 'error':
      return s.error === 'offline'
        ? 'Couldn’t look for updates: there’s no connection.'
        : s.error === 'none-published'
          ? 'No version has been published for the app to update to yet.'
          : s.error
            ? 'Couldn’t look for updates just now. Try again later.'
            : 'Clipora looks for updates when it opens and every few hours.';
    default:
      return 'Clipora looks for updates when it opens and every few hours.';
  }
}

function ago(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const h = Math.round(m / 60);
  return `${h} hour${h === 1 ? '' : 's'} ago`;
}
