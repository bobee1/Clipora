// Step 48 check: proxy media. The player bar's Proxy menu switches proxies on: each heavy video (over 1280 x 720)
// gets a 960 x 540 copy, made in the background with progress and kept in the browser; the preview plays from it,
// export still reads the full file, the copy survives a reload, and switching off goes back to the full file and
// offers Delete proxies.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const seek = async (t) => {
  await page.evaluate((t) => window.__clipora.seek(t), t);
  await wait(250);
  await page.waitForFunction(() => !window.__clipora.player.pending, null, { timeout: 5000 }).catch(() => {});
  await wait(200);
};
const importFile = async (name, mimeType, buffer) => {
  await page.click('.asset-tab:has-text("Media")').catch(() => {});
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
  await fc.setFiles({ name, mimeType, buffer });
  const add = page.locator(`button[aria-label="Add ${name.replace(/\.[^.]+$/, '')} to the timeline"]`);
  await add.waitFor({ state: 'attached', timeout: 30000 });
  await idle();
  await wait(500);
  return add;
};
const newProject = async (first) => {
  if (!first) {
    await page.click('button[aria-label="Back to projects"]');
    await page.waitForSelector('.ratio-pick', { timeout: 20000 });
  }
  await page.locator('.ratio-pick').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor' && window.__clipora.editor.get().project.clips.length === 0, null, { timeout: 20000 });
  await wait(400);
};
const exportVideo = async (res) => {
  await page.click('button:has-text("Export")');
  await page.click(`.modal .seg button:has-text("${res}")`);
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 400000 });
  const b64 = await page.evaluate(async () => {
    const v = document.querySelector('.modal video');
    const buf = new Uint8Array(await (await fetch(v.src)).arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  });
  await page.click('.modal button[aria-label="Close"]');
  return Buffer.from(b64, 'base64');
};
const report = () => page.evaluate(() => window.__clipora.proxyReport());
const state = () => page.evaluate(() => { const s = window.__clipora.proxies.get(); return { on: s.on, making: s.making, progress: s.progress }; });
const openMenu = async () => {
  if (await page.locator('[data-testid=proxy-menu]').count() === 0) await page.click('button[aria-label="Proxy media"]');
  await page.waitForSelector('[data-testid=proxy-menu]');
};
const status = () => page.locator('[data-testid=proxy-status]').textContent();
const info = (id) => page.evaluate((id) => window.__clipora.player.videoInfo(id), id);
/** Stripe contrast: mean of |a - b| between neighbouring 2-pixel bands in a strip of the full-size still at time t. */
const stillContrast = async (t) => {
  const pts = Array.from({ length: 200 }, (_, i) => [(800 + i) / 1919, 900 / 1079]);
  const d = await page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 1920, 1080), [t, pts]);
  let sum = 0; for (let x = 0; x < 198; x += 2) sum += Math.abs(d[x][0] - d[x + 2][0]);
  return sum / 99;
};
/** The same contrast in a frame of a video drawn at 1920 x 1080. */
const videoContrast = (url, t) => page.evaluate(async ([url, t]) => {
  const v = document.createElement('video'); v.muted = true; v.src = url;
  await new Promise((r) => v.addEventListener('loadeddata', r, { once: true }));
  await new Promise((r) => { v.addEventListener('seeked', r, { once: true }); v.currentTime = t; });
  const cv = new OffscreenCanvas(1920, 1080); const g = cv.getContext('2d'); g.drawImage(v, 0, 0, 1920, 1080);
  const d = g.getImageData(800, 900, 200, 1).data;
  let sum = 0; for (let x = 0; x < 198; x += 2) sum += Math.abs(d[x * 4] - d[(x + 2) * 4]);
  return sum / 99;
}, [url, t]);

// ---- a heavy video: 1920 x 1080, coloured bands that slide, fine stripes along the bottom ----
await page.goto(URL);
await newProject(true);
const scene = await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 1920; c.height = 1080;
  const g = c.getContext('2d');
  const cols = ['#e63946', '#f4a261', '#2a9d8f', '#457b9d', '#8338ec', '#ffbe0b'];
  cols.forEach((col, i) => { g.fillStyle = col; g.fillRect(i * 320, 0, 320, 840); });
  g.fillStyle = '#000'; g.fillRect(0, 840, 1920, 240);
  g.fillStyle = '#fff'; for (let x = 0; x < 1920; x += 4) g.fillRect(x, 860, 2, 220);
  return c.toDataURL('image/png');
});
await (await importFile('bands.png', 'image/png', Buffer.from(scene.split(',')[1], 'base64'))).evaluate((b) => b.click());
await wait(500);
await page.evaluate(() => {
  const ed = window.__clipora.editor;
  const p = structuredClone(ed.get().project);
  const c = p.clips[0];
  c.duration = 3;
  ed.set({ project: p, selection: [] });
});
const movie = await exportVideo('1080p');
// (Firefox's encoder makes this still picture smaller than Chromium's does)
ok(movie.length > 8000, `a 1080p test video was made (${(movie.length / 1024).toFixed(0)} KB)`);

await newProject(false);
await (await importFile('heavy.mp4', 'video/mp4', movie)).evaluate((b) => b.click());
await wait(800);
let p = await P();
const vid = p.clips.find((c) => c.kind === 'video');
ok(!!vid, 'the heavy video is on the timeline');

// ---- off by default ----
await openMenu();
let s = await state();
ok(!s.on && (await page.locator('[data-testid=proxy-menu] [role=switch]').getAttribute('aria-checked')) === 'false', 'proxies start off');
ok((await status()) === '1 heavy clip, no proxies yet.', `the menu counts the heavy clip (${await status()})`);
ok(await page.locator('[data-testid=proxy-badge]').count() === 0, 'no proxy badge while off');
await seek(1);
let vi = await info(vid.id);
ok(vi && vi.w === 1920 && vi.h === 1080, `the preview plays the full file (${vi?.w} x ${vi?.h})`);
ok((await page.evaluate(() => window.__clipora.proxies.get().making)) === null, 'nothing is made while off');

// ---- switch on: the copy is made with progress ----
await page.evaluate(() => {
  window.__proxySeen = [];
  window.__clipora.proxies.subscribe(() => { const s = window.__clipora.proxies.get(); window.__proxySeen.push([s.making, s.progress]); });
});
await page.click('[data-testid=proxy-menu] [role=switch]');
await page.waitForFunction(() => window.__clipora.proxies.get().making !== null, null, { timeout: 10000 });
ok((await state()).on, 'the switch turns proxies on');
await page.waitForFunction(() => window.__clipora.proxies.get().progress > 0.05, null, { timeout: 60000 });
const midStatus = await status();
ok(/^Making a proxy for heavy: \d+%$/.test(midStatus), `the menu shows the copy being made (${midStatus})`);
ok(await page.locator('[data-testid=proxy-menu] [role=progressbar]').count() === 1, 'with a progress bar');
const badgeMid = await page.locator('[data-testid=proxy-badge]').textContent().catch(() => '');
ok(/^Proxy \d+%$/.test(badgeMid), `the media card shows it too (${badgeMid})`);
const t0 = Date.now();
await page.waitForFunction(() => window.__clipora.proxies.get().making === null && window.__clipora.proxyReport().ready === 1, null, { timeout: 300000 });
console.log(`  proxy made in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
const steps = await page.evaluate(() => window.__proxySeen.map((x) => x[1]));
ok(steps.length > 5 && steps.some((v) => v > 0.4 && v < 0.9), 'progress climbs while it works');
ok((await status()) === 'All 1 heavy clip plays from a proxy.', `the menu says it's ready (${await status()})`);
ok((await page.locator('[data-testid=proxy-badge]').textContent()) === 'Proxy', 'the media card says Proxy');
ok(await page.locator('.proxy-dot.ready').count() === 1, 'the Proxy button shows a green dot');
const proxy = await page.evaluate((id) => window.__clipora.mediaProxy(id), vid.mediaId);
ok(proxy && proxy.w === 960 && proxy.h === 540, `the copy is 960 x 540 (${proxy?.w} x ${proxy?.h})`);

// ---- the preview plays from it, and shows the same picture ----
await seek(1.5);
await page.waitForFunction((id) => { const v = window.__clipora.player.videoInfo(id); return v && v.ready && v.w === 960; }, vid.id, { timeout: 10000 }).catch(() => {});
await seek(1.5);
vi = await info(vid.id);
ok(vi && vi.w === 960 && vi.src === proxy.url, `the preview now plays the copy (${vi?.w} x ${vi?.h})`);
const pts = [[0.08, 0.3], [0.25, 0.3], [0.42, 0.3], [0.58, 0.3], [0.75, 0.3], [0.92, 0.3]];
const shown = await page.evaluate((pts) => {
  const c = document.querySelector('canvas[aria-label="Video preview"]');
  const g = document.createElement('canvas'); g.width = c.width; g.height = c.height;
  const x = g.getContext('2d'); x.drawImage(c, 0, 0);
  return pts.map(([u, v]) => Array.from(x.getImageData(Math.round(u * (c.width - 1)), Math.round(v * (c.height - 1)), 1, 1).data.slice(0, 3)));
}, pts);
const full = await page.evaluate((pts) => window.__clipora.stillPixels(1.5, pts, 960, 540), pts);
const worst = Math.max(...shown.map((c, i) => Math.max(...c.map((v, k) => Math.abs(v - full[i][k])))));
ok(worst < 24, `the preview from the copy matches the full picture (worst channel gap ${worst})`);
await page.screenshot({ path: out + 'proxy-on.png' });

// playing runs from the copy too
await page.evaluate(() => window.__clipora.player.play());
await wait(900);
const during = await info(vid.id);
await page.evaluate(() => window.__clipora.player.pause());
ok(during.src === proxy.url, 'playing uses the copy');

// ---- export reads the full file ----
const cFull = await stillContrast(1.5);
const cProxy = await videoContrast(proxy.url, 1.5);
ok(cFull > 60 && cProxy < cFull * 0.6, `export keeps the fine stripes the copy loses (${cFull.toFixed(0)} vs ${cProxy.toFixed(0)})`);

// ---- kept with the browser ----
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await page.evaluate(() => {
  window.__madeAgain = false;
  window.__clipora.proxies.subscribe(() => { if (window.__clipora.proxies.get().making) window.__madeAgain = true; });
});
await page.waitForFunction(() => window.__clipora.proxyReport().ready === 1, null, { timeout: 20000 }).catch(() => {});
await wait(1500);
ok((await state()).on, 'proxies stay on after a reload');
ok((await report()).ready === 1 && !(await page.evaluate(() => window.__madeAgain)), 'the copy is still there and not made again');
await seek(0.5);
await seek(0.5);
vi = await info(vid.id);
ok(vi && vi.w === 960, 'and the preview plays it');

// ---- switch off: back to the full file, Delete proxies ----
await openMenu();
await page.click('[data-testid=proxy-menu] [role=switch]');
await wait(300);
ok(!(await state()).on, 'the switch turns proxies off');
ok((await status()) === '1 of 1 heavy clips have a proxy, not in use.', `the menu says the copy is not in use (${await status()})`);
ok(await page.locator('[data-testid=proxy-badge]').count() === 0, 'the badge goes');
await seek(1);
await page.waitForFunction((id) => { const v = window.__clipora.player.videoInfo(id); return v && v.ready; }, vid.id, { timeout: 10000 }).catch(() => {});
vi = await info(vid.id);
ok(vi && vi.w === 1920, `the preview plays the full file again (${vi?.w})`);
ok(await page.locator('.proxy-menu button:has-text("Delete proxies")').count() === 1, 'Delete proxies is offered');
await page.click('.proxy-menu button:has-text("Delete proxies")');
await wait(600);
ok((await report()).ready === 0 && (await status()) === '1 heavy clip, no proxies yet.', 'Delete proxies takes the copy away');
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await wait(1500);
ok((await report()).ready === 0, 'and it stays deleted after a reload');

// ---- a light video gets none ----
await newProject(false);
await (await importFile('bands.png', 'image/png', Buffer.from(scene.split(',')[1], 'base64'))).evaluate((b) => b.click());
await wait(500);
await page.evaluate(() => {
  const ed = window.__clipora.editor;
  const p = structuredClone(ed.get().project);
  p.clips[0].duration = 1;
  ed.set({ project: p, selection: [] });
});
const small = await exportVideo('720p');
await newProject(false);
await (await importFile('light.mp4', 'video/mp4', small)).evaluate((b) => b.click());
await wait(600);
await page.evaluate(() => window.__clipora.setProxies(true));
await wait(1500);
await openMenu();
ok((await report()).heavy === 0 && (await state()).making === null, 'a 720p video needs no proxy');
ok((await status()) === 'No heavy clips in this project.', 'and the menu says so');
await page.evaluate(() => window.__clipora.setProxies(false));

ok(errs.length === 0, 'no errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
