/** The editor screen is its own download; the projects screen starts fetching it once it is showing. */
let started: Promise<typeof import('./Editor')> | null = null;
export const loadEditor = () => (started ??= import('./Editor'));

/** Fetches the editor when the browser is idle (or after a moment), so opening a project doesn't wait for it. */
export function preloadEditor(): void {
  const go = () => void loadEditor().catch(() => (started = null));
  const idle = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (idle) idle(go, { timeout: 1500 });
  else setTimeout(go, 300);
}
