// Step 135 check: the desktop app updates itself. Run like desktop.mjs (a display, and DESKTOP_EXE or ELECTRON_PATH).
// The updater's link to GitHub is stood in for (CLIPORA_UPDATE_FAKE): a newer version is found soon after the app
// opens and downloaded quietly, a bar then offers Restart to update or Later, Settings > App shows where the update
// stands with Check for updates and Restart to update, and restarting hands over to the installer. A check that
// finds nothing says the version is the newest; a failed check is quiet unless asked for, and then says why. A copy
// that can't update itself (not installed) says so and offers no check.
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { _electron } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(process.env.DESKTOP_DIR || path.join(here, '../../desktop'));
const EXE = process.env.DESKTOP_EXE;
const BIN = EXE || process.env.ELECTRON_PATH || path.join(DIR, 'node_modules/electron/dist/electron');
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const errs = [];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'clipora-update-profile-'));
const log = path.join(profile, 'install.log');

async function launch(fake) {
  const env = { ...process.env, CLIPORA_DESKTOP_TEST: '1', CLIPORA_UPDATE_FIRST_MS: '800', CLIPORA_UPDATE_FAKE_LOG: log };
  if (fake) env.CLIPORA_UPDATE_FAKE = fake;
  else delete env.CLIPORA_UPDATE_FAKE;
  // The test tool's own start of the app can hang on GitHub's Windows machine, though the app itself starts in about
  // a second there (desktopstart.mjs, step 138): give up after 30 s and try again, up to three times, and show the
  // stages the app reached (its startup log) when a try fails.
  const slog = path.join(os.tmpdir(), `clipora-startup-${process.pid}.jsonl`);
  const start = () => _electron.launch({ executablePath: BIN, args: ['--no-sandbox', `--user-data-dir=${profile}`, ...(EXE ? [] : [DIR])], env: { ...env, CLIPORA_STARTUP_LOG: slog }, timeout: 30000 });
  let app;
  for (let i = 1; !app; i++) {
    fs.rmSync(slog, { force: true });
    try {
      app = await start();
    } catch (e) {
      const seen = fs.existsSync(slog) ? fs.readFileSync(slog, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((l) => `${l.stage} ${l.t} s`).join(', ') : 'nothing logged';
      console.log(`note: start ${i} didn't connect within 30 s (the app reached: ${seen})`);
      if (i >= 3) throw e;
    }
  }
  const w = await app.firstWindow();
  w.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await w.waitForSelector('text=Create a new video', { timeout: 60000 });
  return { app, w };
}
const openApp = async (w) => {
  await w.locator('.ratio-pick').first().click();
  await w.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
};
const settings = async (w) => {
  await w.click('[aria-label="Settings"]');
  await w.locator('[data-testid=update-state]').waitFor({ timeout: 10000 });
};
const line = (w) => w.locator('[data-testid=update-state]').textContent();

// 1. A newer version: found and downloaded on its own, then offered.
{
  const { app, w } = await launch('available');
  const bar = w.locator('[data-testid=update-bar]');
  await bar.waitFor({ timeout: 15000 });
  ok(/Clipora 9\.9\.9 is ready to install/.test(await bar.textContent()), 'soon after opening, a bar says the new version is ready to install');
  ok((await bar.getByRole('button', { name: 'Restart to update' }).count()) === 1 && (await bar.getByRole('button', { name: 'Later' }).count()) === 1, 'it offers Restart to update and Later');
  await w.click('[data-testid=update-bar-later]');
  ok((await bar.count()) === 0, 'Later puts the bar away');
  await openApp(w);
  await settings(w);
  ok(/Clipora 9\.9\.9 is ready\. Restart to update, or it installs when you next close Clipora/.test(await line(w)), 'Settings > App says it is ready, and installs on close otherwise');
  ok((await w.locator('[data-testid=update-restart]').count()) === 1, 'with a Restart to update button there');
  const closed = new Promise((r) => app.process().on('exit', () => r(true)));
  await w.click('[data-testid=update-restart]');
  ok(await Promise.race([closed, new Promise((r) => setTimeout(() => r(false), 15000))]), 'Restart to update closes Clipora');
  ok(fs.existsSync(log) && /install 9\.9\.9/.test(fs.readFileSync(log, 'utf8')), 'and hands over to the installer of the new version');
}

// 2. Nothing newer: a check says so.
{
  const { app, w } = await launch('none');
  await openApp(w);
  await settings(w);
  await w.waitForFunction(() => /newest version/.test(document.querySelector('[data-testid=update-state]')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => {});
  ok(/You have the newest version\. Checked just now\./.test(await line(w)), `the automatic check finds nothing newer (${await line(w)})`);
  await w.click('[data-testid=update-check]');
  await w.waitForTimeout(800);
  ok(/You have the newest version/.test(await line(w)) && (await w.locator('[data-testid=update-bar]').count()) === 0, 'Check for updates says the same, and no bar shows');
  await app.close();
}

// 3. No connection: the automatic check stays quiet; a check asked for says why.
{
  const { app, w } = await launch('error');
  await openApp(w);
  await settings(w);
  await w.waitForTimeout(1500);
  ok(/looks for updates when it opens/.test(await line(w)), `a failed automatic check says nothing alarming (${await line(w)})`);
  await w.click('[data-testid=update-check]');
  await w.waitForFunction(() => /no connection/.test(document.querySelector('[data-testid=update-state]')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => {});
  ok(/Couldn’t look for updates: there’s no connection\./.test(await line(w)), 'a check asked for says there is no connection');
  await app.close();
}

// 4. Without the stand-in: the installed Windows app has its real updater; any other copy says it doesn't update
// itself (the Mac app points to Releases instead).
{
  const { app, w } = await launch(null);
  await openApp(w);
  await settings(w);
  const winInstalled = !!EXE && process.platform === 'win32';
  const mac = !!EXE && process.platform === 'darwin';
  if (winInstalled) ok((await w.locator('[data-testid=update-check]').count()) === 1, `the installed Windows app has its own updater, with Check for updates (${await line(w)})`);
  else if (mac) ok(/Mac app doesn’t update itself yet/.test(await line(w)) && (await w.locator('[data-testid=update-releases]').count()) === 1, 'the Mac app says how to update and offers Open Releases');
  else ok(/doesn’t update itself/.test(await line(w)) && (await w.locator('[data-testid=update-check]').count()) === 0, 'a copy that isn’t installed says it doesn’t update itself and offers no check');
  await app.close();
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
fs.rmSync(profile, { recursive: true, force: true });
