// Step 114 check: blur the background. What's behind the people is blurred and the people stay sharp, from the
// people matte found on the device; drawn the same way the export draws frames, and found in an exported video.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(fileURLToPath(import.meta.url));
const personPng = fs.readFileSync(path.join(here, 'fixtures', 'person.png'));
const framecode = fs.readFileSync(path.join(here, 'fixtures', 'framecode.mp4'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const C = async (id) => (await P()).clips.find((c) => c.id === id);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const jobDone = () => page.waitForFunction(() => window.__clipora.cutout.get().phase === 'idle', null, { timeout: 240000 });
const select = async (id) => { await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'cutout' }), id); await wait(300); };
const setNum = async (label, v) => {
  const box = page.locator(`.insp-body input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await wait(400);
};
const importFile = async (name, mimeType, buffer) => {
  await page.click('.asset-tab:has-text("Media")').catch(() => {});
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
  await fc.setFiles({ name, mimeType, buffer });
  const add = page.locator(`button[aria-label="Add ${name.replace(/\.[^.]+$/, '')} to the timeline"]`);
  await add.waitFor({ state: 'attached', timeout: 30000 });
  await idle();
  await wait(400);
  return add;
};
// The square photo sits in the middle of the 16:9 frame.
const onPic = ([ix, iy]) => [0.5 + (ix - 0.5) * (9 / 16), iy];
const SPOTS = { face: [0.44, 0.27], flag: [0.06, 0.2], shuttle: [0.8, 0.35] };
const FW = 640, FH = 360;
/** How much fine detail a 16 by 16 patch has: the mean difference between neighbouring pixels. */
const detail = async (t, spot) => {
  const [fx, fy] = Array.isArray(spot) ? spot : onPic(SPOTS[spot]);
  const pts = [];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) pts.push([fx + (x - 8) / (FW - 1), fy + (y - 8) / (FH - 1)]);
  const px = await page.evaluate(([t, pts, w, h]) => window.__clipora.stillPixels(t, pts, w, h), [t, pts, FW, FH]);
  let s = 0, n = 0;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const a = px[y * 16 + x];
    if (x < 15) { const b = px[y * 16 + x + 1]; s += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]); n++; }
    if (y < 15) { const b = px[(y + 1) * 16 + x]; s += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]); n++; }
  }
  return s / n;
};
const f1 = (v) => v.toFixed(1);

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await (await importFile('person.png', 'image/png', personPng)).evaluate((b) => b.click());
await wait(600);
const photo = (await P()).clips.find((c) => c.kind === 'image');
const T = photo.start + 1;
await select(photo.id);
const sec = page.locator('[data-testid="blur-background"]');
ok((await sec.count()) === 1 && /Blur the background/.test(await sec.textContent()), 'the Cutout tab has Blur the background');
ok((await page.inputValue('.insp-body input[aria-label="Background blur value"]')) === '0', 'its blur starts at 0');
const plain = { face: await detail(T, 'face'), flag: await detail(T, 'flag'), shuttle: await detail(T, 'shuttle') };

const t0 = Date.now();
await setNum('Background blur', 60);
await page.waitForFunction(() => window.__clipora.cutout.get().phase === 'working', null, { timeout: 15000 }).catch(() => {});
const label = await page.locator('[data-testid="cutout-progress"]').textContent().catch(() => '');
await jobDone();
ok((await C(photo.id)).backgroundBlur === 60 && !(await C(photo.id)).cutout, 'the blur is kept with the clip, and the background stays');
ok(/Finding the people/.test(label) || Date.now() - t0 < 3000, `it finds the people by itself (${(label || 'done at once').trim()}, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
await wait(300);
const b60 = { face: await detail(T, 'face'), flag: await detail(T, 'flag'), shuttle: await detail(T, 'shuttle') };
ok(b60.flag < plain.flag * 0.5 && b60.shuttle < plain.shuttle * 0.6, `the flag and the shuttle behind her lose their detail (flag ${f1(plain.flag)} to ${f1(b60.flag)}, shuttle ${f1(plain.shuttle)} to ${f1(b60.shuttle)})`);
ok(b60.face > plain.face * 0.85, `her face stays sharp (${f1(plain.face)} to ${f1(b60.face)})`);
await page.evaluate((t) => window.__clipora.seek(t), T);
await wait(500);
await page.screenshot({ path: out + 'bb1-blur60.png', clip: await page.locator('.player-frame').boundingBox() });

await setNum('Background blur', 15);
const b15 = await detail(T, 'flag');
ok(b15 < plain.flag && b15 > b60.flag, `less blur keeps more of the background (flag ${f1(b15)} at 15, ${f1(b60.flag)} at 60)`);
await setNum('Background blur', 100);
const b100 = await detail(T, 'flag');
ok(b100 <= b60.flag + 0.5, `more blur softens it further (flag ${f1(b100)} at 100)`);
ok((await page.locator('[data-testid="cutout-progress"]').count()) === 0, 'changing the amount uses the people already found');

// ---- with Remove background on, there's nothing to blur ----
await page.click('.insp-body button[aria-label="Remove background"]');
await jobDone();
await wait(300);
ok(/nothing to blur/.test(await sec.textContent()) && (await page.locator('.insp-body input[aria-label="Background blur value"]').count()) === 0, 'with Remove background on, the tab says there is nothing to blur');
await page.click('.insp-body button[aria-label="Remove background"]');
await wait(400);
ok((await C(photo.id)).backgroundBlur === 100 && (await detail(T, 'flag')) <= b60.flag + 0.5, 'turning it off brings the blur back');

// ---- undo and off ----
await setNum('Background blur', 0);
ok(!(await C(photo.id)).backgroundBlur && Math.abs((await detail(T, 'flag')) - plain.flag) < 0.5, 'at 0 the blur is off and the photo is as it was');
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.press('Control+z');
await wait(400);
ok((await C(photo.id)).backgroundBlur === 100, 'undo brings it back');
await setNum('Background blur', 80);

// ---- the export matches ----
const GRID = [];
for (let gy = 0; gy < 18; gy++) for (let gx = 0; gx < 32; gx++) GRID.push([(gx * 5 + 2.5) / 160, (gy * 5 + 2.5) / 90]);
await page.evaluate(() => document.activeElement?.blur());
await page.click('button:has-text("Export")');
await page.waitForSelector('.modal .export-grid');
await page.waitForFunction(() => document.querySelectorAll('.modal .seg[aria-label="Codec"] button').length === 4, null, { timeout: 15000 });
await wait(1500);
await page.click('.modal .seg[aria-label="Codec"] button:text-is("H.264")');
await page.click('.modal .seg[aria-label="Resolution"] button:text-is("480p")');
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.export-files li', { timeout: 400000 });
await wait(500);
const back = await page.evaluate(async (t) => {
  const v = document.querySelector('.modal video.export-preview, .modal video');
  const b = await (await fetch(v.src)).blob();
  return window.__clipora.debug.readMedia(b, t);
}, T).catch((e) => ({ error: String(e) }));
await page.click('.modal button[aria-label="Close"]');
const shown = await page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 160, 90), [T, GRID]);
const md = (a, b) => a.reduce((s, p, i) => s + Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]) + Math.abs(p[2] - b[i][2]), 0) / (a.length * 3);
await setNum('Background blur', 0);
const flat = await page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 160, 90), [T, GRID]);
ok(!back.error && back.grid && md(back.grid, shown) < md(back.grid, flat), `the exported frame is the blurred one (${back.error ?? f1(md(back.grid, shown)) + ' off the preview, ' + f1(md(back.grid, flat)) + ' off the sharp photo'})`);
await setNum('Background blur', 80);

// ---- kept after a reload, people not looked for again ----
await wait(1500);
await page.reload();
await page.waitForSelector('.ratio-pick, .editor', { timeout: 20000 });
if (await page.locator('.ratio-pick').count()) {
  await page.locator('.projects .project-card').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
}
await wait(2000);
ok((await C(photo.id))?.backgroundBlur === 80, 'the blur is kept after a reload');
await select(photo.id);
await wait(800);
ok((await page.locator('[data-testid="cutout-progress"]').count()) === 0 && (await detail(T, 'flag')) < plain.flag * 0.5, 'and draws at once from the people found before');

// ---- a video ----
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), photo.id);
await page.keyboard.press('Delete');
await wait(300);
await (await importFile('framecode.mp4', 'video/mp4', framecode)).evaluate((b) => b.click());
await wait(600);
const vid = (await P()).clips.find((c) => c.kind === 'video');
await select(vid.id);
const vt = vid.start + 1.5;
// The test video is three flat bars; the edge between the first two is where a blur shows.
const EDGE = [630 / 1920, 0.5];
const vplain = await detail(vt, EDGE);
await setNum('Background blur', 70);
await page.waitForFunction(() => window.__clipora.cutout.get().phase === 'working', null, { timeout: 15000 }).catch(() => {});
const vlabel = await page.locator('[data-testid="cutout-progress"]').textContent().catch(() => '');
await jobDone();
ok(/Finding the people/.test(vlabel), `a video is looked through for people (${vlabel.trim()})`);
const vblur = await detail(vt, EDGE);
ok(vblur < vplain * 0.6, `with no one in it, the whole frame counts as background and is blurred (edge ${f1(vplain)} to ${f1(vblur)})`);

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
