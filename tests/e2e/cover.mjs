// Step 64 check: the cover editor. A frame or a picture, a title in plain letters or word art, shown as the first frame.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(250); };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(500); };
// Every 6th pixel of the preview, as [r, g, b].
const grab = () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const o = [];
  for (let y = 3; y < cv.height - 3; y += 6) for (let x = 3; x < cv.width - 3; x += 6) { const i = (y * cv.width + x) * 4; o.push([d[i], d[i + 1], d[i + 2]]); }
  return o;
});
const meanOf = (px) => px.reduce((s, p) => s + (p[0] + p[1] + p[2]) / 3, 0) / px.length;
const waitAdded = (name, n) => page.waitForFunction(({ name, n }) => window.__clipora.editor.get().project.clips.filter((c) => c.name === name).length >= n, { name, n }, { timeout: 120000 });



const C = async () => (await P()).cover;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const imgMean = () => page.evaluate(async () => {
  const img = document.querySelector('[data-testid=cover-preview]');
  if (!img) return null;
  await img.decode().catch(() => {});
  const c = document.createElement('canvas');
  c.width = 90; c.height = 160;
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0, 90, 160);
  const d = x.getImageData(0, 0, 90, 160).data;
  const m = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) m[k] += d[i + k];
  return m.map((v) => v / (d.length / 4));
});
const previewChange = async (before, what) => {
  for (let i = 0; i < 40; i++) {
    await wait(150);
    const m = await imgMean();
    if (m && (!before || dist(m, before) > 1.5)) return m;
  }
  return await imgMean();
};

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
const btn = page.locator('.tl-cover');
ok((await btn.count()) === 1, 'the main track starts with a Cover button');
await page.waitForFunction(() => getComputedStyle(document.querySelector('.tl-cover')).backgroundImage.startsWith('url'), null, { timeout: 15000 });
ok(true, 'it shows a small picture of the cover');
await btn.click();
const dlg = page.locator('[data-testid=cover-dialog]');
await dlg.waitFor();
await page.waitForSelector('[data-testid=cover-preview]', { timeout: 15000 });
const m0 = await imgMean();
ok(!!m0, 'the cover editor shows the cover large');
ok((await C()) === undefined, 'a new project has no cover set (the first frame)');

// ---------- a frame of the video ----------
await page.evaluate(() => window.__clipora.seek(7));
await dlg.locator('button:has-text("Use playhead")').click();
let c = await C();
ok(Math.abs(c?.t - 7) < 0.05, `Use playhead makes the frame at 7 s the cover (${c?.t})`);
const m1 = await previewChange(m0);
ok(dist(m1, m0) > 3, `the preview changes to that frame (${dist(m1, m0).toFixed(1)} apart)`);
await dlg.locator('input[aria-label="Cover frame value"]').fill('2.5');
await dlg.locator('input[aria-label="Cover frame value"]').press('Enter');
await wait(200);
ok(Math.abs((await C()).t - 2.5) < 0.05, 'the frame can be typed in');
await undo();
ok(Math.abs((await C()).t - 7) < 0.05, 'and undone');

// ---------- a title ----------
const mt0 = await imgMean();
await dlg.locator('input[aria-label="Cover title"]').fill('Summer trip');
await dlg.locator('input[aria-label="Cover title"]').press('Enter');
c = await C();
ok(c?.title?.text === 'Summer trip' && c.title.look === null, 'typing a title puts it on the cover in plain letters');
const mt1 = await previewChange(mt0);
ok(dist(mt1, mt0) > 1.5, `the title shows in the preview (${dist(mt1, mt0).toFixed(1)} apart)`);
const looks = dlg.locator('.cover-looks [data-look]');
ok((await looks.count()) === 13, `plain plus 12 word art styles (${await looks.count()})`);
await dlg.locator('.cover-looks [data-look=gold]').click();
ok((await C()).title.look === 'gold', 'choosing Gold styles the title');
const mt2 = await previewChange(mt1);
ok(dist(mt2, mt1) > 1, 'the preview shows the new style');
await dlg.locator('select[aria-label="Title font"]').selectOption('Bebas Neue');
await dlg.locator('input[aria-label="Size value"]').fill('240');
await dlg.locator('input[aria-label="Size value"]').press('Enter');
await dlg.locator('input[aria-label="Position value"]').fill('80');
await dlg.locator('input[aria-label="Position value"]').press('Enter');
await wait(200);
c = await C();
ok(c.title.font === 'Bebas Neue' && c.title.size === 240 && Math.abs(c.title.y - 0.8) < 0.001, 'font, size and position are kept');
ok((await P()).clips.every((x) => x.kind !== 'text' || x.text.content !== 'Summer trip'), 'the title is part of the cover only, not a clip on the timeline');
await wait(600);
await dlg.locator('.cover-pic').screenshot({ path: out + 'cover-title.png' });
await dlg.screenshot({ path: out + 'cover-dialog.png' });

// ---------- a picture of the user's ----------
await dlg.locator('[aria-label="Cover from"] button:has-text("Picture")').click();
const png = await page.evaluate(async () => {
  const c = document.createElement('canvas');
  c.width = 640; c.height = 360;
  const x = c.getContext('2d');
  x.fillStyle = '#e0302a'; x.fillRect(0, 0, 640, 360);
  x.fillStyle = '#ffffff'; x.fillRect(250, 110, 140, 140);
  return c.toDataURL('image/png').split(',')[1];
});
const before = await imgMean();
await dlg.locator('[data-testid=cover-file]').setInputFiles({ name: 'Poster.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
await page.waitForFunction(() => !!window.__clipora.editor.get().project.cover?.mediaId, null, { timeout: 20000 });
c = await C();
ok(!!c.mediaId && c.title?.text === 'Summer trip', 'an imported picture becomes the cover and the title stays');
const mp = await previewChange(before);
ok(mp[0] > mp[2] + 60, `the preview shows the red picture filling the frame (${mp.map((v) => v.toFixed(0)).join(', ')})`);
const cm = await page.evaluate(() => window.__clipora.coverMean());
ok(cm[0] > 150 && cm[2] < 140, 'the full-size cover is the picture too');
ok((await dlg.locator('.cover-pictures [data-media]').count()) >= 1, 'the picture is offered among the project\'s pictures');
await dlg.locator('[aria-label="Cover from"] button:has-text("Video frame")').click();
c = await C();
ok(!c.mediaId && Math.abs(c.t - 7) < 0.05, 'going back to a video frame lets the picture go and keeps the frame');

// ---------- first frame of the export ----------
await dlg.locator('[aria-label="Cover from"] button:has-text("Picture")').click();
await dlg.locator('.cover-pictures [data-media]').first().click();
await dlg.locator('label:has-text("first frame") input').check();
ok((await C()).first === true, 'the cover can be shown as the first frame');
const ef = await page.evaluate(() => window.__clipora.exportFirstFrames());
const cov = await page.evaluate(() => window.__clipora.coverMean());
ok(dist(ef.first, cov) < 18, `the exported video opens on the cover (${dist(ef.first, cov).toFixed(1)} from it)`);
ok(dist(ef.second, ef.timeline) < 18 && dist(ef.second, cov) > 40, `and goes straight on with the video (${dist(ef.second, ef.timeline).toFixed(1)} from the timeline)`);
await dlg.locator('label:has-text("first frame") input').uncheck();
const ef2 = await page.evaluate(() => window.__clipora.exportFirstFrames());
ok(dist(ef2.first, ef2.timeline) < 18, 'turned off, the video opens on its own first frame');

// ---------- closing, the export window and the home screen ----------
await page.keyboard.press('Escape');
await wait(300);
ok((await dlg.count()) === 0, 'Escape closes the cover editor');
await page.click('button:has-text("Export")');
await page.waitForSelector('[data-testid="export-cover"]', { timeout: 15000 });
ok(/Your picture/.test(await page.textContent('.export-cover-tag')), 'the export window shows the cover and says it is a picture');
await page.click('.modal button:has-text("Edit cover")');
await dlg.waitFor();
await page.keyboard.press('Escape');
await wait(300);
ok((await dlg.count()) === 0 && (await page.locator('.modal .export-grid').count()) === 1, 'Escape in the cover editor leaves the export window open');
await page.click('.modal button[aria-label="Close"]');
ok(errs.length === 0, `no page errors ${errs.join(' | ')}`);
await browser.close();
