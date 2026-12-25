// Step 122 check: working offline. After the first visit Clipora opens, edits, saves and exports with no connection;
// a tool whose files aren't on the device says so; Save AI tools keeps the AI engines so the face finder works
// offline; Remove takes them off again; inside another page no service worker is started.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(fileURLToPath(import.meta.url));
const VIDEO = path.join(here, 'fixtures', 'framecode.mp4');
const SPEECH = path.join(here, 'fixtures', 'captions', 'speech.wav');
const personPng = fs.readFileSync(path.join(here, 'fixtures', 'person.png'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errs = [];
let expectNet = false;
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR/.test(m.text()) && !(expectNet && /fetch|network|Failed|load|import/i.test(m.text())) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const toast = () => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
const counts = () => page.evaluate(async () => (await window.__clipora.offlineRefresh()) ?? window.__clipora.offline().counts);
const importFile = async (file, name, tab = 'Media') => {
  await page.click(`.asset-tab:has-text("${tab}")`).catch(() => {});
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
  await fc.setFiles(file);
  const add = page.locator(`button[aria-label="Add ${name} to the timeline"], button[aria-label="Add ${name}"]`).first();
  await add.waitFor({ state: 'attached', timeout: 30000 });
  await idle();
  await page.hover(`.media-card:has-text("${name}")`).catch(() => {});
  await add.click();
};
const newProject = async () => {
  await page.waitForSelector('.ratio-pick', { timeout: 30000 });
  await page.locator('.ratio-pick').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 30000 });
  await wait(500);
};
const openSettings = async () => {
  await page.evaluate(() => document.activeElement?.blur());
  await page.click('button[aria-label="Settings"]');
  await page.waitForSelector('[data-testid="offline-section"]');
};
const closeSettings = async () => {
  await page.click('.settings-dialog .modal-actions .btn.primary');
  await wait(200);
};
const goHome = async () => {
  await page.click('button[aria-label="Back to projects"]');
  await page.waitForSelector('.ratio-pick', { timeout: 20000 });
};
const centre = () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(Math.floor(cv.width / 2) - 20, Math.floor(cv.height / 2) - 20, 40, 40).data;
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
  return s / (d.length / 4) / 3;
});

// ---------- first visit, online ----------
await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 30000 });
await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 60000 }).catch(() => {});
ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'the first visit starts Clipora\'s service worker, which looks after the page');
let c = await counts();
ok(c && c.appTotal > 20 && c.appHave === c.appTotal, `every app file is kept on the device (${c?.appHave} of ${c?.appTotal})`);
ok(c && c.toolsTotal > 20 && c.toolsHave === 0 && !c.toolsSaved, `the AI tools' engines are not downloaded until needed (${c?.toolsHave} of ${c?.toolsTotal}, ${(c?.toolsBytes / 1048576).toFixed(0)} MB)`);
ok((await page.locator('[data-testid="offline-pill"]').count()) === 0, 'online, no Offline mark shows');
await newProject();
await openSettings();
ok((await page.textContent('[data-testid="offline-connection"]')) === 'Online' && (await page.textContent('[data-testid="offline-ready"]')) === 'Ready', 'Settings says Online and Open without internet: Ready');
ok((await page.textContent('[data-testid="offline-tools"]')) === 'Not saved yet' && /Save AI tools/.test(await page.textContent('[data-testid="offline-save"]')), 'AI tools offline: Not saved yet, with Save AI tools');
await page.locator('[data-testid="offline-section"]').screenshot({ path: out + 'offline-settings.png' });
await closeSettings();

// ---------- offline ----------
await ctx.setOffline(true);
await wait(500);
ok((await page.locator('[data-testid="offline-pill"]').count()) === 1, 'when the connection goes, an Offline mark shows at the top');
await page.reload();
await page.waitForSelector('.ratio-pick', { timeout: 30000 }).catch(() => {});
ok((await page.locator('.ratio-pick').count()) > 0, 'with no connection, reloading still opens Clipora');
ok((await page.locator('.home [data-testid="offline-pill"]').count()) === 1, 'and the projects screen shows the Offline mark');
await newProject();
ok((await page.locator('.topbar [data-testid="offline-pill"]').count()) === 1, 'a new project opens in the editor, offline');
await importFile(VIDEO, 'framecode');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 1, null, { timeout: 15000 }).catch(() => {});
const vid = (await P()).clips[0];
ok(vid?.kind === 'video', 'a video is imported and put on the timeline offline');
await page.evaluate(() => window.__clipora.seek(1.2));
await page.waitForFunction(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv?.getContext('2d')?.getImageData(Math.floor(cv.width / 2) - 20, Math.floor(cv.height / 2) - 20, 40, 40).data;
  if (!d) return false;
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
  return s / (d.length / 4) / 3 > 10;
}, null, { timeout: 15000 }).catch(() => {});
const lum = await centre();
ok(lum > 10, `the preview shows its picture (brightness ${lum.toFixed(0)})`);
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  pr.clips.find((x) => x.id === id).duration = 2;
  e.set({ project: pr });
}, vid.id);
await page.evaluate(() => document.activeElement?.blur());
await page.click('.topbar button:has-text("Export")');
await page.waitForSelector('.modal .export-grid');
await page.waitForFunction(() => document.querySelectorAll('.modal .seg[aria-label="Codec"] button').length === 4, null, { timeout: 15000 }).catch(() => {});
await wait(1000);
await page.click('.modal .seg[aria-label="Codec"] button:text-is("H.264")').catch(() => {});
await page.click('.modal .seg[aria-label="Resolution"] button:text-is("480p")').catch(() => {});
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.export-files li', { timeout: 300000 }).catch(() => {});
const back = await page.evaluate(async () => {
  const v = document.querySelector('.modal video');
  const b = await (await fetch(v.src)).blob();
  return { size: b.size, frames: (await window.__clipora.debug.readMedia(b, 1)).frames };
}).catch((e) => ({ error: String(e) }));
ok(!back.error && back.size > 10000 && back.frames >= 55, `an MP4 is exported offline (${back.error ?? `${back.size} bytes, ${back.frames} frames`})`);
await page.click('.modal button[aria-label="Close"]').catch(() => {});
await wait(300);

// A tool whose files aren't on the device says so.
expectNet = true;
await importFile(SPEECH, 'speech', 'Audio');
await wait(500);
await page.click('.asset-tab:has-text("Text")');
await page.click('nav[aria-label="Text sections"] button:has-text("Captions")');
await page.waitForSelector('.captions-asset');
await page.click('.captions-asset button:has-text("Generate captions")');
await page.waitForFunction(() => window.__clipora.captions.get().phase === 'idle', null, { timeout: 120000 }).catch(() => {});
await wait(300);
const note = await toast();
ok(/You're offline, and this tool's files aren't on this device yet/.test(note), `Generate captions says its files aren't on the device yet (${note.slice(0, 120)})`);
expectNet = false;
await openSettings();
ok((await page.textContent('[data-testid="offline-connection"]')) === 'Offline' && (await page.locator('[data-testid="offline-save"]').isDisabled()), 'Settings says Offline, and Save AI tools waits for a connection');
await closeSettings();

// The project is kept, and opens again offline.
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 30000 }).catch(() => {});
ok((await page.locator('.project-card').count()) >= 1, 'after another offline reload the project is listed');
await page.locator('.project-card').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 30000 }).catch(() => {});
await wait(800);
ok((await P()).id === pid && (await P()).clips.length === 2, 'and opens with its video and sound');
await goHome();

// The legal pages open offline too (the live host sends "terms.html" on to "terms", which a kept copy must not repeat).
await page.goto(URL + 'legal/terms.html').catch(() => {});
ok((await page.locator('h1').textContent({ timeout: 10000 }).catch(() => '')) === 'Terms of use', 'the terms page opens offline');
await page.goto(URL).catch(() => {});
await page.waitForSelector('.ratio-pick', { timeout: 30000 });


// ---------- online again: save the AI tools ----------
await ctx.setOffline(false);
await page.waitForFunction(() => !document.querySelector('[data-testid="offline-pill"]'), null, { timeout: 9000 }).catch(() => {});
ok((await page.locator('[data-testid="offline-pill"]').count()) === 0, `back online, the Offline mark goes (onLine ${await page.evaluate(() => navigator.onLine)})`);
await newProject();
await openSettings();
const t0 = Date.now();
await page.click('[data-testid="offline-save"]');
await page.waitForFunction(() => /Saving: \d+%/.test(document.querySelector('[data-testid="offline-tools"]')?.textContent ?? ''), null, { timeout: 20000 }).catch(() => {});
const midway = await page.textContent('[data-testid="offline-tools"]');
await page.waitForSelector('[data-testid="offline-forget"]', { timeout: 300000 }).catch(() => {});
ok(/Saving: \d+%/.test(midway) || (await page.locator('[data-testid="offline-forget"]').count()) === 1, `Save AI tools shows how far it has got (${midway})`);
ok((await page.textContent('[data-testid="offline-tools"]')) === 'Saved on this device' && (await page.locator('[data-testid="offline-forget"]').count()) === 1, `then says Saved on this device, with Remove (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
c = await counts();
ok(c.toolsHave === c.toolsTotal && c.toolsSaved, `every AI tool file is kept (${c.toolsHave} of ${c.toolsTotal})`);
await closeSettings();

// ---------- offline: the face finder works ----------
await ctx.setOffline(true);
await wait(300);
await page.reload();
await newProject();
await page.click('.asset-tab:has-text("Media")').catch(() => {});
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles({ name: 'person.png', mimeType: 'image/png', buffer: personPng });
const addPic = page.locator('button[aria-label="Add person to the timeline"]');
await addPic.waitFor({ state: 'attached', timeout: 30000 });
await idle();
await addPic.evaluate((b) => b.click());
await wait(700);
const photo = (await P()).clips.find((x) => x.kind === 'image');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'retouch' }), photo.id);
await wait(300);
const box = page.locator('.insp-body input[aria-label="Bigger eyes value"]');
await box.click();
await box.fill('60');
await box.press('Enter');
await page.waitForFunction(() => window.__clipora.faces.get().phase === 'idle', null, { timeout: 240000 }).catch(() => {});
await wait(800);
const st = await page.evaluate((m) => window.__clipora.faceStats(m), photo.mediaId);
ok(st.frames === 1 && st.withFaces === 1, `offline, Bigger eyes finds her face with the saved face finder (${JSON.stringify(st)})`);
await goHome();

// ---------- online: remove them ----------
await ctx.setOffline(false);
await wait(300);
await page.goto(URL + 'legal/terms.html');
await page.locator('nav').getByRole('link', { name: 'Privacy' }).click();
await page.waitForLoadState();
ok((await page.locator('h1').textContent({ timeout: 10000 }).catch(() => '')) === 'Privacy', 'online, the legal pages link on to each other with the service worker in place');
await page.goto(URL);
await newProject();
await openSettings();
await page.click('[data-testid="offline-forget"]');
await page.waitForSelector('[data-testid="offline-save"]', { timeout: 30000 }).catch(() => {});
c = await counts();
ok(c.toolsHave === 0 && !c.toolsSaved && c.appHave === c.appTotal, `Remove takes the AI tools' files off and keeps the app (${c.toolsHave} tool files, ${c.appHave} of ${c.appTotal} app files)`);
ok((await page.textContent('[data-testid="offline-tools"]')) === 'Not saved yet', 'and Settings says Not saved yet again');
await closeSettings();
ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));

// ---------- inside another page (as on the private preview page) ----------
const ctx2 = await browser.newContext({ viewport: { width: 1200, height: 800 } });
const p2 = await ctx2.newPage();
await p2.goto(URL + 'legal/terms.html');
await p2.evaluate((u) => { const f = document.createElement('iframe'); f.src = u; f.style.cssText = 'width:1100px;height:700px'; document.body.prepend(f); }, URL + '?framed');
await wait(6000);
const fr = p2.frames().find((f) => f.url().includes('?framed'));
const inFrame = fr ? await fr.evaluate(async () => ({ app: !!window.__clipora, sw: !!(await navigator.serviceWorker?.getRegistration?.()), supported: window.__clipora?.offline().supported })).catch((e) => ({ error: String(e) })) : { error: 'no frame' };
ok(inFrame.app && !inFrame.sw && inFrame.supported === false && ctx2.serviceWorkers().length === 0, `inside another page Clipora runs without a service worker (${JSON.stringify(inFrame)})`);
await ctx2.close();
await browser.close();
