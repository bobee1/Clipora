// Clipora for the desktop (step 134): the same editor as the website, in its own window, from files on this
// computer. It opens with no connection, opens .clipora project files from the file manager, and keeps one window
// (a second launch hands its file to the first). The page gets no access to the computer beyond a small bridge
// (preload.cjs); links to other sites open in the person's browser.
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell, desktopCapturer } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { respond } = require('./serve.cjs');
const { startUpdates } = require('./updates.cjs');

const ROOT = path.join(__dirname, 'app');

// CLIPORA_STARTUP_LOG=<file>: notes how long each stage of starting takes, in seconds since the process began, one
// JSON line each (step 138). CLIPORA_STARTUP_QUIT=1 closes the app once the editor has loaded, for timing starts.
const STARTUP_LOG = process.env.CLIPORA_STARTUP_LOG || '';
function stage(name) {
  if (!STARTUP_LOG) return;
  try {
    fs.appendFileSync(STARTUP_LOG, JSON.stringify({ stage: name, t: Math.round(process.uptime() * 1000) / 1000, pid: process.pid }) + '\n');
  } catch {
    /* a log that can't be written changes nothing */
  }
}
stage('main');
const START = 'app://clipora/';
const TEST = process.env.CLIPORA_DESKTOP_TEST === '1';

// No background calls to Google's update and component servers: the app updates by a new installer.
app.commandLine.appendSwitch('disable-component-update');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } },
]);

const gotLock = app.requestSingleInstanceLock();
stage(gotLock ? 'lock' : 'lock-taken');
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) {
      if (w.isMinimized()) w.restore();
      w.focus();
      for (const f of projectFiles(argv.slice(1))) sendFile(w, f);
    }
  });
}

/** The .clipora files named on a command line (the file manager passes the file that was opened). */
function projectFiles(args) {
  return args.filter((a) => typeof a === 'string' && /\.clipora$/i.test(a) && !a.startsWith('-')).map((a) => path.resolve(a));
}

// macOS: Finder hands over opened files as events, not on the command line (before or after the window exists).
const early = [];
app.on('open-file', (e, file) => {
  e.preventDefault();
  if (!/\.clipora$/i.test(file)) return;
  const w = BrowserWindow.getAllWindows()[0];
  if (w) {
    if (w.isMinimized()) w.restore();
    w.focus();
    sendFile(w, file);
  } else early.push(file);
});

const pending = [];
function sendFile(win, file) {
  fs.promises
    .readFile(file)
    .then((buf) => {
      const msg = { name: path.basename(file), bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) };
      if (win.webContents.isLoading()) pending.push(msg);
      else win.webContents.send('clipora:open-file', msg);
    })
    .catch((e) => dialog.showErrorBox('Clipora', `Couldn't open ${path.basename(file)}: ${e.message}`));
}

ipcMain.on('clipora:info', (e) => {
  e.returnValue = { version: app.getVersion(), platform: process.platform };
});

const isOurs = (url) => url.startsWith(START);
const isWeb = (url) => /^https:\/\//i.test(url);

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 360,
    minHeight: 480,
    backgroundColor: '#101014',
    title: 'Clipora',
    icon: path.join(__dirname, 'app', 'icon-512.png'),
    show: !TEST || process.env.CLIPORA_DESKTOP_SHOW === '1',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });
  if (!TEST) win.once('ready-to-show', () => win.show());
  win.once('ready-to-show', () => stage('ready-to-show'));

  // Only Clipora's own pages open in the window; web links open in the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isWeb(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (isOurs(url)) return;
    e.preventDefault();
    if (isWeb(url)) void shell.openExternal(url);
  });
  win.webContents.once('did-finish-load', () => {
    stage('loaded');
    if (process.env.CLIPORA_STARTUP_QUIT === '1') setTimeout(() => app.quit(), 300);
  });
  win.webContents.on('did-finish-load', () => {
    while (pending.length) win.webContents.send('clipora:open-file', pending.shift());
  });
  // Leaving with work not yet saved: the page asks, and the window asks the person.
  win.webContents.on('will-prevent-unload', (e) => {
    const r = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['Leave', 'Stay'],
      defaultId: 1,
      cancelId: 1,
      title: 'Clipora',
      message: 'Leave Clipora?',
      detail: 'Something is still being saved or exported.',
    });
    if (r === 0) e.preventDefault();
  });
  win.loadURL(START);
  for (const f of projectFiles(process.argv.slice(1))) sendFile(win, f);
  while (early.length) sendFile(win, early.shift());
  return win;
}

function setPermissions() {
  const s = session.defaultSession;
  // No spelling checks in text boxes (the website has none either), so nothing downloads a dictionary at start.
  s.setSpellCheckerEnabled(false);
  // camera and microphone (recording, voiceover), the screen (screen recording), clipboard writes, full screen
  const allowed = new Set(['media', 'display-capture', 'clipboard-sanitized-write', 'fullscreen', 'window-management']);
  s.setPermissionRequestHandler((wc, permission, done) => done(isOurs(wc.getURL()) && allowed.has(permission)));
  s.setPermissionCheckHandler((wc, permission) => !!wc && isOurs(wc.getURL()) && allowed.has(permission));
  // Screen recording: offer the whole screen (the browser's own picker isn't available in Electron on Windows).
  s.setDisplayMediaRequestHandler((_req, done) => {
    desktopCapturer
      .getSources({ types: ['screen'] })
      .then((sources) => done(sources[0] ? { video: sources[0], audio: process.platform === 'win32' ? 'loopback' : undefined } : {}))
      .catch(() => done({}));
  });
  // Saved files: the save dialog, or a set folder when checking the app.
  s.on('will-download', (_e, item) => {
    const dir = process.env.CLIPORA_DESKTOP_DOWNLOADS;
    if (dir) item.setSavePath(path.join(dir, item.getFilename()));
  });
}

function setMenu() {
  const mac = process.platform === 'darwin';
  const about = {
    label: 'About Clipora',
    click: (_m, w) => dialog.showMessageBox(w, { type: 'info', title: 'Clipora', message: `Clipora ${app.getVersion()}`, detail: 'The Clipora video editor for the desktop.' }),
  };
  const view = {
    label: 'View',
    submenu: [
      { role: 'togglefullscreen' },
      { type: 'separator' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { role: 'resetZoom' },
      { type: 'separator' },
      { label: 'Reload', click: (_m, w) => w?.webContents.reload() },
    ],
  };
  const help = { role: 'help', submenu: [...(mac ? [] : [about]), { label: 'Clipora on the web', click: () => shell.openExternal('https://clipora-6ti.pages.dev/') }] };
  const template = mac
    ? [
        // On a Mac, copy and paste in text boxes need the Edit menu. Clipora's own shortcuts (Cmd+Z, Cmd+C on clips
        // and so on) still reach the editor first.
        { label: 'Clipora', submenu: [about, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] },
        { label: 'File', submenu: [{ role: 'close' }] },
        { role: 'editMenu' },
        view,
        { role: 'windowMenu' },
        help,
      ]
    : [{ label: 'File', submenu: [{ role: 'quit', label: 'Exit' }] }, view, help];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  stage('ready');
  protocol.handle('app', (req) => respond(ROOT, req));
  setPermissions();
  setMenu();
  const win = createWindow();
  stage('window');
  startUpdates((st) => {
    for (const w of BrowserWindow.getAllWindows()) if (!w.webContents.isLoading()) w.webContents.send('clipora:update', st);
  });
  void win;
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
// The Windows taskbar groups the app's windows under its own name and icon.
if (process.platform === 'win32') app.setAppUserModelId('app.clipora.editor');
