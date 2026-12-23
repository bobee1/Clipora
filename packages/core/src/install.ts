/**
 * Installing Clipora as an app (step 130). Chrome, Edge, Samsung Internet and Opera offer their own install prompt,
 * which Clipora shows from its Install app button. Where a browser has no prompt, the person is given the steps for
 * that browser instead; where a browser can't install web apps at all, they are told which browsers can.
 */
export type InstallWhere = 'ios-safari' | 'ios-other' | 'mac-safari' | 'android' | 'firefox-desktop' | 'desktop';

export interface InstallEnv {
  ua: string;
  /** Running as an installed app (display-mode standalone, or iOS's navigator.standalone). */
  standalone: boolean;
  /** The browser has offered its install prompt (beforeinstallprompt). */
  canPrompt: boolean;
  /** navigator.maxTouchPoints, to tell an iPad (which says it is a Mac) from a Mac. */
  touchPoints?: number;
}

export type InstallGuide =
  | { state: 'installed' }
  | { state: 'prompt' }
  | { state: 'steps'; where: InstallWhere; steps: string[] }
  | { state: 'unsupported'; where: InstallWhere; why: string };

/** Where the page is running, for the install steps. */
export function installWhere(ua: string, touchPoints = 0): InstallWhere {
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
  if (ios) return /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua) ? 'ios-other' : 'ios-safari';
  if (/Android/.test(ua)) return 'android';
  if (/Firefox\//.test(ua)) return 'firefox-desktop';
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua)) return 'mac-safari';
  return 'desktop';
}

/** What the Install app button does here: the browser's prompt, steps to follow, or why it can't. */
export function installGuide(env: InstallEnv): InstallGuide {
  if (env.standalone) return { state: 'installed' };
  if (env.canPrompt) return { state: 'prompt' };
  const where = installWhere(env.ua, env.touchPoints);
  switch (where) {
    case 'ios-safari':
      return {
        state: 'steps',
        where,
        steps: ['Tap the Share button (the square with an arrow) in the toolbar.', 'Scroll down and tap Add to Home Screen.', 'Tap Add. Clipora then opens from its icon on your home screen.'],
      };
    case 'ios-other':
      return {
        state: 'steps',
        where,
        steps: ['Tap the Share button (the square with an arrow).', 'Tap Add to Home Screen, then Add.', 'If Add to Home Screen isn’t there, open this page in Safari and do the same there.'],
      };
    case 'mac-safari':
      return { state: 'steps', where, steps: ['In the menu bar, choose File, then Add to Dock.', 'Click Add. Clipora then opens from the Dock in its own window.'] };
    case 'android':
      return { state: 'steps', where, steps: ['Open the browser’s menu (the three dots).', 'Tap Install app or Add to Home screen.', 'Clipora then opens from its icon like any other app.'] };
    case 'firefox-desktop':
      return { state: 'unsupported', where, why: 'Firefox on a computer can’t install web apps. Open Clipora in Chrome or Edge to install it, or keep using it here in the browser.' };
    default:
      return {
        state: 'steps',
        where,
        steps: ['Open the browser’s menu.', 'Choose Install Clipora (in Chrome it can be under Cast, save and share; in Edge under Apps).', 'If there is no such item, Clipora may already be installed on this computer.'],
      };
  }
}

/** A start-up request from an app shortcut or a link: a new project of some shape, or the sample project. */
export type LaunchAsk = { kind: 'new'; ratio: string } | { kind: 'sample' } | null;

/** Reads ?new=9:16 or ?sample=1 from the address the app was opened with. Unknown shapes are ignored. */
export function launchAsk(search: string, ratios: readonly string[]): LaunchAsk {
  const q = new URLSearchParams(search);
  const r = q.get('new');
  if (r !== null) return ratios.includes(r) ? { kind: 'new', ratio: r } : null;
  if (q.get('sample') === '1') return { kind: 'sample' };
  return null;
}
