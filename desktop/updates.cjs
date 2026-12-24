// The desktop app's updates (step 135). The installed Windows app looks for a newer release on GitHub soon after it
// opens and every few hours, downloads it quietly, and tells the page, which offers Restart to update. If the
// person carries on instead, the update installs when they next close Clipora. Nothing is downloaded while
// Clipora isn't installed (running from the repo) or on a system with no installer updates.
//
// CLIPORA_UPDATE_FAKE (checks only) stands in for GitHub: "available" finds 9.9.9 and downloads it, "none" finds
// nothing new, "error" fails; installing writes CLIPORA_UPDATE_FAKE_LOG instead.
const { app, ipcMain } = require('electron');
const fs = require('node:fs');

const FIRST_LOOK_MS = 15 * 1000;
const EVERY_MS = 4 * 60 * 60 * 1000;

let state = { state: 'idle', version: null, percent: 0, checkedAt: null, error: null };
let send = () => {};
let updater = null;
let fake = process.env.CLIPORA_UPDATE_FAKE || '';
let manual = false;

function set(next) {
  state = { ...state, ...next };
  send(state);
}

/** Whether this copy of Clipora can update itself: the installed Windows app (or the stand-in, when checked). */
function canUpdate() {
  if (fake) return true;
  return app.isPackaged && process.platform === 'win32';
}

function realUpdater() {
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = null;
  autoUpdater.on('checking-for-update', () => set({ state: 'checking', error: null }));
  autoUpdater.on('update-not-available', () => set({ state: 'latest', checkedAt: Date.now() }));
  autoUpdater.on('update-available', (info) => set({ state: 'downloading', version: info.version, percent: 0, checkedAt: Date.now() }));
  autoUpdater.on('download-progress', (p) => set({ state: 'downloading', percent: Math.round(p.percent || 0) }));
  autoUpdater.on('update-downloaded', (info) => set({ state: 'ready', version: info.version, percent: 100 }));
  autoUpdater.on('error', (e) => set({ state: 'error', error: manual ? friendly(e) : null, checkedAt: Date.now() }));
  return {
    check: () => autoUpdater.checkForUpdates().catch(() => {}),
    install: () => autoUpdater.quitAndInstall(false, true),
  };
}

function fakeUpdater() {
  const later = (ms, fn) => setTimeout(fn, ms);
  return {
    check: () => {
      set({ state: 'checking', error: null });
      later(300, () => {
        if (fake === 'none') return set({ state: 'latest', checkedAt: Date.now() });
        if (fake === 'error') return set({ state: 'error', error: manual ? friendly(new Error('net::ERR_INTERNET_DISCONNECTED')) : null, checkedAt: Date.now() });
        set({ state: 'downloading', version: '9.9.9', percent: 0, checkedAt: Date.now() });
        let p = 0;
        const t = setInterval(() => {
          p += 25;
          if (p < 100) return set({ state: 'downloading', percent: p });
          clearInterval(t);
          set({ state: 'ready', percent: 100 });
        }, 200);
      });
    },
    install: () => {
      if (process.env.CLIPORA_UPDATE_FAKE_LOG) fs.writeFileSync(process.env.CLIPORA_UPDATE_FAKE_LOG, `install ${state.version}\n`);
      app.quit();
    },
  };
}

/** A plain reason for a failed manual check. */
function friendly(e) {
  const m = String((e && e.message) || e || '');
  if (/ERR_INTERNET_DISCONNECTED|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION/i.test(m)) return 'offline';
  if (/404|Unable to find latest version|No published versions/i.test(m)) return 'none-published';
  return 'failed';
}

function check(byHand) {
  if (!updater) return;
  if (state.state === 'downloading' || state.state === 'ready' || state.state === 'checking') return;
  manual = !!byHand;
  updater.check();
}

/** Starts looking for updates, and answers the page's requests. sendTo is called with each new state. */
function startUpdates(sendTo) {
  send = sendTo;
  // why a copy can't update itself: running from the code, or the Mac app (unsigned Mac apps can't replace themselves)
  const reason = canUpdate() ? null : app.isPackaged && process.platform === 'darwin' ? 'mac' : 'not-installed';
  ipcMain.handle('clipora:update-state', () => ({ ...state, supported: canUpdate(), reason }));
  ipcMain.handle('clipora:update-check', () => {
    check(true);
    return true;
  });
  ipcMain.handle('clipora:update-install', () => {
    if (state.state === 'ready' && updater) setImmediate(() => updater.install());
    return state.state === 'ready';
  });
  if (!canUpdate()) return;
  updater = fake ? fakeUpdater() : realUpdater();
  const first = Number(process.env.CLIPORA_UPDATE_FIRST_MS || FIRST_LOOK_MS);
  setTimeout(() => check(false), first);
  setInterval(() => check(false), EVERY_MS).unref?.();
}

module.exports = { startUpdates, friendly };
