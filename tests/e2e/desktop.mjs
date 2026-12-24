// Step 134 check: the Clipora desktop app (Electron, desktop/). Run under a display (xvfb-run on Linux) with
// ELECTRON_PATH set to the Electron binary and the editor copied into desktop/app (npm run web in desktop/). The app
// opens its own window from files on the computer, is cross-origin isolated (AI tools on every core), says in
// Settings that it's the desktop app, edits, plays and exports a video to a file, saves a .clipora project, opens
// that file when started with it and when a second launch is given it (keeping one window), keeps web links and
// other sites out of its window, and opens with no connection. With MODEL=1 a real AI model downloads into it.
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
const require = createRequire(import.meta.url);
const { _electron } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(process.env.DESKTOP_DIR || path.join(here, '../../desktop'));
// DESKTOP_EXE: a packaged app (electron-builder's output) instead of Electron running desktop/.
const EXE = process.env.DESKTOP_EXE;
const BIN = EXE || process.env.ELECTRON_PATH || path.join(DIR, 'node_modules/electron/dist/electron');
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'clipora-desktop-dl-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'clipora-desktop-profile-'));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const errs = [];
const version = JSON.parse(fs.readFileSync(path.join(DIR, 'package.json'), 'utf8')).version;
const args = (extra = []) => ['--no-sandbox', `--user-data-dir=${profile}`, ...(EXE ? [] : [DIR]), ...extra];
const env = { ...process.env, CLIPORA_DESKTOP_TEST: '1', CLIPORA_DESKTOP_DOWNLOADS: downloads };

async function launch(extra) {
  // The test tool's own start of the app can hang on GitHub's Windows machine, though the app itself starts in about
  // a second there (desktopstart.mjs, step 138): give up after 30 s and try again, up to three times, and show the
  // stages the app reached (its startup log) when a try fails.
  const slog = path.join(os.tmpdir(), `clipora-startup-${process.pid}.jsonl`);
  const start = () => _electron.launch({ executablePath: BIN, args: args(extra), env: { ...env, CLIPORA_STARTUP_LOG: slog }, timeout: 30000 });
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
  w.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|example\.com/.test(m.text()) && errs.push('console: ' + m.text()));
  await w.waitForLoadState();
  return { app, w };
}
const waitFile = async (re, ms = 60000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const f = fs.readdirSync(downloads).find((n) => re.test(n) && !n.endsWith('.crdownload'));
    if (f && fs.statSync(path.join(downloads, f)).size > 0) return path.join(downloads, f);
    await new Promise((r) => setTimeout(r, 300));
  }
  return null;
};

// 1. It opens in its own window, from its own files.
let { app, w } = await launch();
await w.waitForSelector('text=Create a new video', { timeout: 60000 });
ok((await w.title()) === 'Clipora' && w.url() === 'app://clipora/', `the window opens Clipora from the app's own files (${w.url()})`);
const info = await w.evaluate(() => ({ iso: crossOriginIsolated, cores: navigator.hardwareConcurrency, d: window.cliporaDesktop && { v: window.cliporaDesktop.version, p: window.cliporaDesktop.platform }, node: typeof window.require, proc: typeof window.process }));
ok(info.iso === true, 'the window is cross-origin isolated, so the AI tools can use every core');
ok(info.d?.v === version && info.d?.p === process.platform, `the page knows it's the desktop app (${JSON.stringify(info.d)})`);
ok(info.node === 'undefined' && info.proc === 'undefined', 'and gets no access to the computer beyond that');
ok((await w.locator('[data-testid="install-btn"]').count()) === 0, 'there is no Install app button');

// 2. Edit, play and export to a file.
await w.click('text=Open a sample project');
await w.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
await w.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await w.waitForTimeout(800);
await w.click('[aria-label="Settings"]');
ok(new RegExp(`desktop app, version ${version.replace(/\./g, '\\.')}`).test(await w.locator('[data-testid="install-state"]').textContent()), 'Settings > App says it is the desktop app, with its version');
ok((await w.locator('[data-testid="offline-ready"]').textContent()).trim() === 'Ready', 'Settings > Offline says it opens without internet');
await w.keyboard.press('Escape');
await w.waitForTimeout(300);
const t0 = await w.evaluate(() => window.__clipora.getPlayhead());
await w.evaluate(() => document.activeElement?.blur());
await w.keyboard.press('Space');
await w.waitForTimeout(1500);
await w.keyboard.press('Space');
const t1 = await w.evaluate(() => window.__clipora.getPlayhead());
ok(t1 > t0 + 0.5, `the sample plays (${t0.toFixed(2)} s to ${t1.toFixed(2)} s)`);
await w.evaluate(() => window.__clipora.editor.set({ toast: null }));
await w.click('.topbar .btn.primary');
await w.waitForSelector('.modal .export-grid');
await w.waitForTimeout(800);
await w.click('.modal .seg[aria-label="Codec"] button:text-is("H.264")').catch(() => {});
await w.click('.modal .seg[aria-label="Resolution"] button:text-is("480p")').catch(() => {});
const e0 = Date.now();
await w.click('.modal .btn.primary:has-text("Export")');
await w.waitForSelector('.export-files li', { timeout: 400000 });
const secs = ((Date.now() - e0) / 1000).toFixed(1);
await w.click('.modal .btn:has-text("Save video")');
const mp4 = await waitFile(/\.mp4$/);
const head = mp4 ? fs.readFileSync(mp4).subarray(4, 8).toString('latin1') : '';
ok(!!mp4 && head === 'ftyp' && fs.statSync(mp4).size > 50000, `the export is saved as an MP4 file (${mp4 ? path.basename(mp4) : 'none'}, ${mp4 ? Math.round(fs.statSync(mp4).size / 1024) : 0} KB, exported in ${secs} s)`);
await w.keyboard.press('Escape');
await w.waitForTimeout(300);

// 3. Save the project as a .clipora file.
const name = await w.evaluate(() => window.__clipora.editor.get().project.name);
const clips = await w.evaluate(() => window.__clipora.editor.get().project.clips.length);
await w.click('button[aria-label="Save project file"]');
const proj = await waitFile(/\.clipora$/);
ok(!!proj && fs.statSync(proj).size > 1000, `the project is saved as a .clipora file (${proj ? path.basename(proj) : 'none'})`);

// 4. Web links open in the browser, not in the window; other sites can't take over the window.
await w.evaluate(() => window.open('https://example.com/', '_blank'));
await w.waitForTimeout(800);
ok(app.windows().length === 1, 'a web link opens outside the app, not in a new app window');
await w.evaluate(() => { location.href = 'https://example.com/'; });
await w.waitForTimeout(1500);
ok(w.url().startsWith('app://clipora/'), 'and the window stays on Clipora when a page tries to leave it');
await w.screenshot({ path: path.join(out, 'desktop.png') });

// 5. A second launch with the project file opens it in the window already open, and the second copy closes.
const proj2 = path.join(downloads, 'second.clipora');
fs.copyFileSync(proj, proj2);
const idBefore = await w.evaluate(() => window.__clipora.editor.get().project.id);
await w.evaluate(() => window.__clipora.app.set({ screen: 'projects' }));
const second = spawn(BIN, args([proj2]), { env, stdio: 'ignore' });
const exited = await new Promise((r) => { const t = setTimeout(() => r(false), 30000); second.on('exit', () => { clearTimeout(t); r(true); }); });
ok(exited, 'a second launch hands its file over and closes');
await w.waitForFunction((n) => window.__clipora.app.get().screen === 'editor' && window.__clipora.editor.get().project.clips.length === n, clips, { timeout: 60000 }).catch(() => {});
const got = await w.evaluate(() => ({ s: window.__clipora.app.get().screen, n: window.__clipora.editor.get().project.clips.length, name: window.__clipora.editor.get().project.name, id: window.__clipora.editor.get().project.id }));
ok(got.s === 'editor' && got.n === clips && got.id !== idBefore && app.windows().length === 1, `the open window opens the project (${got.name}, ${got.n} clips)`);
await app.close();

// 6. Started with the project file (as the file manager does), it opens the project.
({ app, w } = await launch([proj]));
await w.waitForFunction((n) => window.__clipora?.app.get().screen === 'editor' && window.__clipora.editor.get().project.clips.length === n, clips, { timeout: 90000 }).catch(() => {});
const got2 = await w.evaluate(() => ({ s: window.__clipora.app.get().screen, n: window.__clipora.editor.get().project.clips.length, name: window.__clipora.editor.get().project.name }));
ok(got2.s === 'editor' && got2.n === clips && got2.name.startsWith(name.slice(0, 8)), `started with the .clipora file, it opens the project (${got2.name}, ${got2.n} clips)`);

// 7. No connection: it still opens and edits.
await w.context().setOffline(true).catch(() => {});
const offlineOk = await w.evaluate(() => fetch('https://huggingface.co/', { mode: 'no-cors' }).then(() => false, () => true));
await w.reload();
await w.waitForFunction(() => !!window.__clipora?.app.get().screen, null, { timeout: 60000 }).catch(() => {});
const screen = await w.evaluate(() => window.__clipora?.app.get().screen);
ok(offlineOk && !!screen && (await w.locator('[data-testid="offline-pill"]').count()) === 1, `with no connection it opens again (${screen}) and shows Offline`);
await w.context().setOffline(false).catch(() => {});

// 8. A real AI model downloads into the app (MODEL=1): 3D zoom's depth model, from Hugging Face.
if (process.env.MODEL === '1') {
  await w.waitForSelector('text=Create a new video', { timeout: 30000 }).catch(() => {});
  if ((await w.evaluate(() => window.__clipora.app.get().screen)) !== 'editor') { await w.locator('.ratio-pick').first().click(); }
  const person = fs.readFileSync(path.join(here, 'fixtures/person.png'));
  await w.click('.asset-tab:has-text("Media")').catch(() => {});
  const [fc] = await Promise.all([w.waitForEvent('filechooser'), w.click('.import-box .btn.primary')]);
  await fc.setFiles({ name: 'person.png', mimeType: 'image/png', buffer: person });
  await w.waitForFunction(() => window.__clipora.editor.get().project.media?.length || document.querySelector('button[aria-label="Add person to the timeline"]'), null, { timeout: 30000 });
  await w.locator('button[aria-label="Add person to the timeline"]').evaluate((b) => b.click());
  await w.waitForFunction(() => window.__clipora.editor.get().project.clips.some((c) => c.kind === 'image'), null, { timeout: 30000 });
  const mid = await w.evaluate(() => window.__clipora.editor.get().project.clips.find((c) => c.kind === 'image').mediaId);
  const m0 = Date.now();
  const r = await w.evaluate((id) => window.__clipora.zoom3d.ensure(id).catch((e) => String(e)), mid);
  ok(!!r && r.w > 100, `the real depth model downloads and runs in the app (${JSON.stringify(r)}, ${((Date.now() - m0) / 1000).toFixed(1)} s)`);
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await app.close();
fs.rmSync(profile, { recursive: true, force: true });
