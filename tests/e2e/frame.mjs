// Step 14 check: crop, rotate, mirror and flip, and canvas backgrounds.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
const doExport = process.env.SKIP_EXPORT !== '1';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms = 200) => page.waitForTimeout(ms);
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(400); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(); };
const rgbAt = (fx, fy, size = 0.02) => page.evaluate(({ fx, fy, size }) => {
  const cv = document.querySelector('.player-frame canvas');
  const s = Math.max(2, Math.floor(cv.height * size));
  const d = cv.getContext('2d').getImageData(Math.floor(cv.width * fx - s / 2), Math.floor(cv.height * fy - s / 2), s, s).data;
  const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; }
  return o.map(v => v / (d.length / 4));
}, { fx, fy, size });
const dist = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0);
const fmt = (c) => c.map(v => v.toFixed(0)).join(',');
const XS = [0.2, 0.32, 0.45, 0.55, 0.68, 0.8];
const YS = [0.2, 0.53, 0.8];
const grid = async () => { const o = {}; for (const x of XS) for (const y of YS) o[x + ',' + y] = await rgbAt(x, y); return o; };

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
let p = await P();
const mainId = p.tracks.find(t => t.kind === 'main').id;
const [ocean, sunset] = p.clips.filter(c => c.trackId === mainId).sort((a, b) => a.start - b.start);

for (const label of ['Crop', 'Mirror', 'Rotate 90°']) ok(await page.locator(`.tl-toolbar button[aria-label="${label}"]`).count() === 1, `the toolbar has ${label}`);

// Hide the title so only the clip's picture is measured.
const text = p.clips.find(c => c.kind === 'text');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), text.id);
await blur(); await page.keyboard.press('Delete'); await wait();
await seek(1.2);
const pre = await grid();

// ---- mirror and flip ----
await page.click(`[data-clip="${ocean.id}"]`, { position: { x: 30, y: 40 } });
await wait();
ok(await page.locator('.insp-body h4:has-text("Crop and turn")').count() === 1, 'a video clip has a Crop and turn section');
await page.click('.insp-body .frame-tool[aria-label="Mirror"]');
await seek(1.2);
let post = await grid();
let worst = 0;
for (const x of XS) for (const y of YS) worst = Math.max(worst, dist(post[x + ',' + y], pre[(+(1 - x).toFixed(2)) + ',' + y] ?? post[x + ',' + y]));
ok((await clip(ocean.id)).flipH === true && await page.locator('.insp-body .frame-tool[aria-label="Mirror"][aria-pressed="true"]').count() === 1, 'Mirror turns on for the clip');
ok(worst < 30 && dist(post['0.68,0.53'], pre['0.32,0.53']) < 30 && dist(post['0.32,0.53'], pre['0.32,0.53']) > 100, `the preview shows the picture mirrored: the sun moved across (worst ${worst.toFixed(0)})`);
await page.click('.tl-toolbar button[aria-label="Mirror"]');
ok(!(await clip(ocean.id)).flipH, 'the toolbar Mirror button turns it back off');
await page.click('.insp-body .frame-tool[aria-label="Flip upside down"]');
await seek(1.2);
post = await grid();
const sunUp = await rgbAt(0.32, 0.47);
ok((await clip(ocean.id)).flipV === true && dist(sunUp, pre['0.32,0.53']) < 40 && dist(post['0.45,0.8'], pre['0.45,0.2']) < 30 && dist(post['0.45,0.2'], pre['0.45,0.8']) < 30, `Flip turns the picture upside down (${dist(post['0.45,0.8'], pre['0.45,0.2']).toFixed(0)})`);
await undo(); await undo(); await undo();
ok(!(await clip(ocean.id)).flipV && !(await clip(ocean.id)).flipH, 'undo takes mirror and flip back off');

// ---- rotate ----
await page.click('.tl-toolbar button[aria-label="Rotate 90°"]');
await wait();
ok((await clip(ocean.id)).transform.rotation.value === 90, 'Rotate turns the selected clip a quarter turn');
await seek(1.2);
await page.screenshot({ path: out + 'f0-rotated.png' });
for (let i = 0; i < 3; i++) await page.click('.insp-body .frame-tool[aria-label="Rotate 90°"]');
ok((await clip(ocean.id)).transform.rotation.value === 0, 'four quarter turns come back to 0°');
await undo(); await undo(); await undo(); await undo();
ok((await clip(ocean.id)).transform.rotation.value === 0, 'undo steps back through the turns');

// ---- crop window ----
await page.click('.insp-body .frame-tool[aria-label="Crop"]');
await page.waitForSelector('[data-testid="crop-box"]', { timeout: 8000 });
ok(await page.locator('[role="dialog"][aria-labelledby="crop-title"]').count() === 1, 'Crop opens the crop window with the frame');
const canvasDrawn = await page.evaluate(() => { const c = document.querySelector('.crop-canvas'); const d = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data; return c.width > 200 && d[0] + d[1] + d[2] > 30; });
ok(canvasDrawn, 'the window shows the clip\'s picture');
await page.screenshot({ path: out + 'f1-crop-window.png' });
await page.click('.crop-ratios button:has-text("9:16")');
await wait();
let bb = await page.locator('[data-testid="crop-box"]').boundingBox();
const cb = await page.locator('.crop-canvas').boundingBox();
ok(Math.abs(bb.width / bb.height - 9 / 16) < 0.02 && Math.abs(bb.height - cb.height) < 2 && Math.abs(bb.x + bb.width / 2 - (cb.x + cb.width / 2)) < 2, `9:16 makes a centred tall box (${(bb.width / bb.height).toFixed(3)})`);
const sz = (await page.textContent('.crop-size')).match(/(\d+) × (\d+)/);
ok(sz && Math.abs(+sz[1] / +sz[2] - 9 / 16) < 0.01 && +sz[2] >= 700, 'the window shows the kept size in pixels: ' + sz?.[0]);
// Corner drag keeps the 9:16 shape.
const se = await page.locator('.crop-handle.se').boundingBox();
await page.mouse.move(se.x + se.width / 2, se.y + se.height / 2);
await page.mouse.down();
for (let i = 1; i <= 6; i++) await page.mouse.move(se.x + se.width / 2 - 8 * i, se.y + se.height / 2 - 20 * i);
await page.mouse.up();
bb = await page.locator('[data-testid="crop-box"]').boundingBox();
ok(Math.abs(bb.width / bb.height - 9 / 16) < 0.03 && bb.height < cb.height - 40, `dragging a corner shrinks the box and keeps its shape (${(bb.width / bb.height).toFixed(3)})`);
await page.click('.crop-modal button:has-text("Reset")');
await page.click('.crop-ratios button:has-text("9:16")');
await page.click('.crop-modal button:has-text("Apply")');
await wait();
let cr = (await clip(ocean.id)).crop;
ok(cr && cr.ratio === '9:16' && Math.abs(cr.w - (9 / 16) * (1080 / 1920)) < 0.01 && Math.abs(cr.h - 1) < 0.01 && Math.abs(cr.x + cr.w / 2 - 0.5) < 0.01, `Apply saves the crop on the clip (${cr && cr.w.toFixed(3)} × ${cr && cr.h.toFixed(3)})`);
ok(await page.locator('.crop-modal').count() === 0, 'the window closes');
ok(await page.locator('.insp-body .frame-tool.on[aria-label="Crop"]').count() === 1 && await page.locator('.insp-body .kf-hint:has-text("9:16")').count() === 1, 'the Basic tab shows the clip is cropped');

// Give this clip its own background to see the crop on the canvas.
await page.click('.insp-body .bg-editor .seg button:has-text("Color")');
await page.click('.insp-body .bg-editor button[aria-label="Background colour #ff5c7a"]');
await wait();
ok((await clip(ocean.id)).background?.kind === 'color' && (await clip(ocean.id)).background.color === '#ff5c7a' && (await P()).background.kind === 'blur', 'the clip gets its own colour background; the project keeps blur');
await seek(1.2);
const side = await rgbAt(0.1, 0.5);
const inside = await rgbAt(0.55, 0.53);
ok(dist(side, [255, 92, 122]) < 20, `the canvas beside the cropped clip shows its colour (${fmt(side)})`);
ok(dist(inside, pre['0.45,0.53']) < 200 && dist(await rgbAt(0.45, 0.53), pre['0.45,0.53']) < 30, `the kept middle of the picture is unchanged on the canvas (${dist(await rgbAt(0.45, 0.53), pre['0.45,0.53']).toFixed(0)})`);
await page.screenshot({ path: out + 'f2-cropped.png' });
await seek(sunset.start + 1);
const sunBg = await rgbAt(0.5, 0.5);
ok(dist(sunBg, [255, 92, 122]) > 60, 'the next clip keeps the project background');

// Free crop: drag an edge, then move the box.
await seek(1.2);
await page.click(`[data-clip="${ocean.id}"]`, { position: { x: 30, y: 40 } });
await page.click('.tl-toolbar button[aria-label="Crop"]');
await page.waitForSelector('[data-testid="crop-box"]');
await page.click('.crop-ratios button:has-text("Free")');
await page.click('.crop-modal button:has-text("Reset")');
await wait();
bb = await page.locator('[data-testid="crop-box"]').boundingBox();
ok(Math.abs(bb.width - cb.width) < 2 && Math.abs(bb.height - cb.height) < 2, 'Reset shows the whole picture again');
const e = await page.locator('.crop-handle.e').boundingBox();
await page.mouse.move(e.x + e.width / 2, e.y + e.height / 2);
await page.mouse.down();
for (let i = 1; i <= 5; i++) await page.mouse.move(e.x + e.width / 2 - (cb.width * 0.5 * i) / 5, e.y + e.height / 2 + 40);
await page.mouse.up();
const n = await page.locator('.crop-handle.n').boundingBox();
await page.mouse.move(n.x + n.width / 2, n.y + n.height / 2);
await page.mouse.down();
for (let i = 1; i <= 5; i++) await page.mouse.move(n.x + n.width / 2, n.y + n.height / 2 + (cb.height * 0.25 * i) / 5);
await page.mouse.up();
bb = await page.locator('[data-testid="crop-box"]').boundingBox();
ok(Math.abs(bb.width - cb.width * 0.5) < 4 && Math.abs(bb.height - cb.height * 0.75) < 4, `a free crop follows the edges (${(bb.width / cb.width).toFixed(2)} × ${(bb.height / cb.height).toFixed(2)})`);
await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
await page.mouse.down();
for (let i = 1; i <= 5; i++) await page.mouse.move(bb.x + bb.width / 2 + cb.width * 0.7 * i / 5, bb.y + bb.height / 2 - 200 * i / 5);
await page.mouse.up();
let bb2 = await page.locator('[data-testid="crop-box"]').boundingBox();
ok(Math.abs(bb2.x + bb2.width - (cb.x + cb.width)) < 2 && Math.abs(bb2.y - cb.y) < 2 && Math.abs(bb2.width - bb.width) < 2, 'dragging the box moves it and stops at the edges');
await page.focus('[data-testid="crop-box"]');
await page.keyboard.press('ArrowLeft');
bb = await page.locator('[data-testid="crop-box"]').boundingBox();
ok(Math.abs(bb2.x - bb.x - cb.width * 0.01) < 1.5, 'the arrow keys nudge the box');
await page.keyboard.press('Escape');
await wait();
cr = (await clip(ocean.id)).crop;
ok(await page.locator('.crop-modal').count() === 0 && cr.ratio === '9:16', 'Escape closes the window and keeps the old crop');
await page.click('.insp-body button.reset:has-text("Remove crop")');
await wait();
ok(!(await clip(ocean.id)).crop, 'Remove crop takes it off');
await undo();
ok((await clip(ocean.id)).crop?.ratio === '9:16', 'undo puts the crop back');
// Mirroring a cropped clip mirrors only the kept part.
await page.click('.insp-body .frame-tool[aria-label="Mirror"]');
await seek(1.2);
const mm = await rgbAt(0.45, 0.53);
ok(dist(mm, pre['0.55,0.53']) < 30, `mirror works on the cropped clip (${dist(mm, pre['0.55,0.53']).toFixed(0)})`);

// ---- backgrounds ----
await page.click('.insp-body .bg-editor .seg button:has-text("Style")');
await wait();
ok(await page.locator('.insp-body .bg-tile canvas').count() >= 18, 'the Style list shows the drawn backgrounds');
await page.click('.insp-body .bg-editor button[aria-label="Background style Dots"]');
await wait();
ok((await clip(ocean.id)).background?.kind === 'pattern' && (await clip(ocean.id)).background.pattern === 'dots', 'a style can be picked for the clip');
await seek(1.2);
const dotsBg = await rgbAt(0.1, 0.5, 0.08);
ok(dotsBg[0] > 220 && dotsBg[1] > 180, `the canvas shows the style (${fmt(dotsBg)})`);
await page.screenshot({ path: out + 'f3-style.png' });
await page.click('.insp-body .bg-editor button:has-text("Apply to all")');
await wait();
p = await P();
ok(p.background.kind === 'pattern' && p.background.pattern === 'dots' && p.clips.every(c => !c.background), 'Apply to all makes it the project background');
await page.click(`[data-clip="${sunset.id}"]`, { position: { x: 30, y: 40 } });
await page.click('.tl-toolbar button[aria-label="Crop"]');
await page.waitForSelector('[data-testid="crop-box"]');
await page.click('.crop-ratios button:has-text("1:1")');
await page.click('.crop-modal button:has-text("Apply")');
await seek(sunset.start + 1);
const sunSide = await rgbAt(0.12, 0.5, 0.08);
ok(dist(sunSide, dotsBg) < 40, `another cropped clip shows the same style (${fmt(sunSide)})`);

// Image background: upload a picture from the Background section.
const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#22cc55'; g.fillRect(0, 0, 64, 64); return c.toDataURL('image/png').split(',')[1]; });
await page.click('.insp-body .bg-editor .seg button:has-text("Image")');
await page.setInputFiles('.insp-body .bg-editor input[type="file"]', { name: 'green.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
await page.waitForFunction((id) => window.__clipora.editor.get().project.clips.find(c => c.id === id)?.background?.mediaId, sunset.id, { timeout: 15000 });
await wait(300);
const bgMedia = (await clip(sunset.id)).background.mediaId;
ok(await page.locator('.insp-body .bg-tile[aria-pressed="true"]').count() === 1, 'an uploaded picture becomes the clip\'s background');
await seek(sunset.start + 1);
const green = await rgbAt(0.12, 0.5);
ok(dist(green, [34, 204, 85]) < 30, `the canvas shows the picture (${fmt(green)})`);
// Project panel shares the editor.
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await wait();
ok(await page.locator('.insp-body .bg-editor .seg button[aria-checked="true"]:has-text("Style")').count() === 1, 'the Project tab shows the project background');
await page.click('.insp-body .bg-editor .seg button:has-text("Color")');
await page.click('.insp-body .bg-editor button[aria-label="Background colour #5ab0ff"]');
await seek(1.2);
ok(dist(await rgbAt(0.1, 0.5), [90, 176, 255]) < 20, 'the project background colour shows beside the first clip');
await seek(sunset.start + 1);
ok(dist(await rgbAt(0.12, 0.5), [34, 204, 85]) < 30, 'the clip with its own picture keeps it');

if (doExport) {
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  const e0 = Date.now();
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
  console.log('export', ((Date.now() - e0) / 1000).toFixed(1), 's:', await page.textContent('.modal .muted'));
  const frameAt = (t, pts) => page.evaluate(async ({ t, pts }) => {
    const v = document.querySelector('.modal video');
    if (!v.videoWidth) await new Promise(r => v.addEventListener('loadeddata', r, { once: true }));
    v.currentTime = t;
    await new Promise(r => v.addEventListener('seeked', r, { once: true }));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d'); g.drawImage(v, 0, 0);
    window.__exportFrame = c.toDataURL('image/png');
    return pts.map(([fx, fy]) => { const s = 10; const d = g.getImageData(c.width * fx - s / 2, c.height * fy - s / 2, s, s).data; const a = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { a[0] += d[i]; a[1] += d[i + 1]; a[2] += d[i + 2]; } return a.map(x => x / (d.length / 4)); });
  }, { t, pts });
  const [a1] = await frameAt(1.2, [[0.1, 0.5]]);
  const [a2] = await frameAt(sunset.start + 1, [[0.12, 0.5]]);
  fs.writeFileSync(out + 'f4-export-frame.png', Buffer.from((await page.evaluate(() => window.__exportFrame)).split(',')[1], 'base64'));
  ok(dist(a1, [90, 176, 255]) < 40 && dist(a2, [34, 204, 85]) < 40, `the export has the crop and both backgrounds (${fmt(a1)} / ${fmt(a2)})`);
  await page.click('.modal button[aria-label="Close"]');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
