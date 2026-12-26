/**
 * Step 144: Clipora inside another site's page. Browsers that keep a site's storage from pages embedded in other
 * sites (Chrome from 159, Safari, Firefox's strict mode) throw "Access is denied" the moment the page reads
 * localStorage or sessionStorage, and Clipora didn't start. Where that happens, each becomes a copy kept for this visit only,
 * so Clipora opens and works; settings and drafts then last until the page closes.
 */
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => void m.delete(k),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
  };
}

/** Puts a visit-only copy in place of localStorage or sessionStorage where reading it throws. True if it had to. */
function guard(name: 'localStorage' | 'sessionStorage'): boolean {
  try {
    window[name].getItem('clipora.probe');
    return false;
  } catch {
    try {
      Object.defineProperty(window, name, { value: memoryStorage(), configurable: true });
    } catch {
      /* nothing more to do */
    }
    return true;
  }
}

export const storageKeptForVisitOnly = typeof window !== 'undefined' && [guard('localStorage'), guard('sessionStorage')].some(Boolean);
