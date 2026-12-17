// Step 49 check: preview guides and Save frame. The player bar's Guides menu draws a thirds or centre grid and the
// covered parts of a social app's screen (TikTok, Instagram Reels, YouTube Shorts) or broadcast action and title safe
// frames over the preview, only in the preview; the choice is kept after a reload. Save frame saves the frame at the
// playhead as a full-size PNG.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const seek = async (t) => {
  await page.evaluate((t) => window.__clipora.seek(t), t);
  await wait(300);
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
const near = (a, b, tol = 1.5) => Math.abs(a - b) <= tol;
const openMenu = async () => {
  if (await page.locator('[data-testid=guides-menu]').count() === 0) await page.click('button[aria-label="Guides"]');
  await page.waitForSelector('[data-testid=guides-menu]');
};
const frameBox = () => page.locator('.player-frame').boundingBox();
/** Boxes of elements as shares of the preview frame. */
const shares = (sel) => page.evaluate((sel) => {
  const f = document.querySelector('.player-frame').getBoundingClientRect();
  return [...document.querySelectorAll(sel)].map((el) => {
    const r = el.getBoundingClientRect();
    return { x: (r.left - f.left) / f.width, y: (r.top - f.top) / f.height, w: r.width / f.width, h: r.height / f.height, text: el.textContent };
  });
}, sel);
const pick = (group, label) => page.click(`[data-testid=guides-menu] [role=radiogroup][aria-label="${group}"] [role=radio]:has-text("${label}")`);

// ---- a 9:16 project with a four-colour photo ----
await page.goto(URL);
await page.locator('.ratio-pick').nth(1).click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
ok((await P()).ratio === '9:16', 'a 9:16 project');
ok(await page.locator('button[aria-label="Save frame"]').isDisabled(), 'Save frame waits for something on the timeline');
const photo = await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
  const g = c.getContext('2d');
  [['#e63946', 0, 0], ['#2a9d8f', 540, 0], ['#457b9d', 0, 960], ['#ffbe0b', 540, 960]].forEach(([col, x, y]) => { g.fillStyle = col; g.fillRect(x, y, 540, 960); });
  return c.toDataURL('image/png');
});
await (await importFile('quads.png', 'image/png', Buffer.from(photo.split(',')[1], 'base64'))).evaluate((b) => b.click());
await wait(600);
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await seek(1);
ok(await page.locator('[data-testid=guides]').count() === 0, 'no guides at first');
const pts = [[0.5, 0.03], [0.93, 0.5], [0.5, 0.92], [0.25, 0.25], [0.75, 0.75]];
const plain = await page.evaluate((pts) => window.__clipora.stillPixels(1, pts, 540, 960), pts);

// ---- grid ----
await openMenu();
ok((await page.locator('[data-testid=guides-menu] [aria-label="Grid"] [aria-checked=true]').textContent()) === 'Off', 'the grid starts off');
ok((await page.locator('[data-testid=guides-menu] [aria-label="Safe zone"] [aria-checked=true]').textContent()) === 'None', 'and so does the safe zone');
await pick('Grid', 'Thirds');
let v = await shares('.pv-line.v');
let h = await shares('.pv-line.h');
ok(v.length === 2 && h.length === 2 && near(v[0].x * 3, 1, 0.02) && near(v[1].x * 1.5, 1, 0.02) && near(h[0].y * 3, 1, 0.02), 'Thirds draws lines a third of the way in');
ok(await page.locator('button[aria-label="Guides"].on').count() === 1, 'the Guides button shows they are on');
await pick('Grid', 'Centre');
v = await shares('.pv-line.v');
ok(v.length === 1 && near(v[0].x, 0.5, 0.01) && (await shares('.pv-line.h')).length === 1, 'Centre draws a cross through the middle');
await pick('Grid', 'Both');
ok((await shares('.pv-line')).length === 6, 'Both draws thirds and the centre');

// ---- safe zones ----
await pick('Safe zone', 'TikTok');
let cov = await shares('[data-testid=guide-cover]');
ok(cov.length === 3 && cov.map((c) => c.text).join('|') === 'Top tabs|Buttons|Caption and sound', `TikTok shades its covered parts (${cov.map((c) => c.text).join(', ')})`);
const bottom = cov.find((c) => c.text === 'Caption and sound');
ok(near(bottom.y, 0.8, 0.01) && near(bottom.h, 0.2, 0.01) && near(bottom.w, 1, 0.01), 'the caption strip covers the bottom fifth');
const side = cov.find((c) => c.text === 'Buttons');
ok(near(side.x, 0.87, 0.01) && near(side.y, 0.36, 0.01), 'the buttons sit on the right');
const clear = (await shares('[data-testid=guide-clear]'))[0];
ok(clear && near(clear.y, 0.075, 0.01) && near(clear.y + clear.h, 0.8, 0.01) && near(clear.x + clear.w, 0.87, 0.01), 'the clear part is outlined');
ok(await page.locator('[data-testid=guides-note]').count() === 0, 'no shape note on a 9:16 project');
await page.screenshot({ path: out + 'guides-tiktok.png' });
await pick('Safe zone', 'Instagram Reels');
cov = await shares('[data-testid=guide-cover]');
ok(cov.length === 3 && near(cov.find((c) => c.text === 'Caption and account').y, 0.82, 0.01), 'Reels has its own covered parts');
await pick('Safe zone', 'YouTube Shorts');
cov = await shares('[data-testid=guide-cover]');
ok(cov.length === 3 && near(cov.find((c) => c.text === 'Title and channel').y, 0.78, 0.01), 'Shorts too');
await pick('Safe zone', 'Broadcast safe');
const fr = await shares('[data-testid=guide-frame]');
ok(fr.length === 2 && near(fr[0].w, 0.93, 0.01) && near(fr[1].w, 0.9, 0.01) && (await shares('[data-testid=guide-cover]')).length === 0, 'Broadcast safe draws action and title safe frames');
ok((await page.locator('[data-testid=guides-note]').textContent()).includes('16:9'), 'and says it is made for 16:9 video');
await pick('Safe zone', 'TikTok');

// ---- only in the preview ----
const withGuides = await page.evaluate((pts) => window.__clipora.stillPixels(1, pts, 540, 960), pts);
ok(withGuides.every((c, i) => c.every((x, k) => Math.abs(x - plain[i][k]) <= 2)), 'guides are never in an export');
const overlayOnCanvas = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid=guides]')).pointerEvents);
ok(overlayOnCanvas === 'none', 'guides let clicks through to the preview');
await page.mouse.move(5, 5);
await page.keyboard.press('Escape');
await wait(200);
const fb = await frameBox();
await page.mouse.click(fb.x + fb.width * 0.3, fb.y + fb.height * 0.4);
await wait(300);
ok((await page.evaluate(() => window.__clipora.editor.get().selection.length)) === 1, 'clicking the picture under the guides still selects the clip');

// ---- kept for the browser ----
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await idle();
await wait(800);
ok((await shares('.pv-line')).length === 6 && (await shares('[data-testid=guide-cover]')).length === 3, 'the grid and safe zone are still on after a reload');

// ---- save frame ----
await seek(1.2);
const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('button[aria-label="Save frame"]')]);
const name = dl.suggestedFilename();
const pname = (await P()).name;
ok(name === `${pname} 00-01.20.png`, `Save frame names the file after the project and time (${name})`);
const file = out + 'frame.png';
await dl.saveAs(file);
const buf = fs.readFileSync(file);
const pngW = buf.readUInt32BE(16), pngH = buf.readUInt32BE(20);
ok(buf.subarray(1, 4).toString() === 'PNG' && pngW === 1080 && pngH === 1920, `it is a full-size PNG (${pngW} x ${pngH})`);
const px = await page.evaluate(async (b64) => {
  const bmp = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
  const c = new OffscreenCanvas(bmp.width, bmp.height); const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
  return [[270, 480], [810, 480], [270, 1440], [810, 1440], [500, 60]].map(([x, y]) => Array.from(g.getImageData(x, y, 1, 1).data.slice(0, 3)));
}, buf.toString('base64'));
const want = [[230, 57, 70], [42, 157, 143], [69, 123, 157], [255, 190, 11], [230, 57, 70]];
ok(px.every((c, i) => c.every((x, k) => Math.abs(x - want[i][k]) <= 4)), `the saved frame shows the picture without guides (${px.map((c) => c.join(',')).join(' / ')})`);
ok(await page.locator('.toast:has-text("Saved")').count() >= 1, 'a note says it was saved');

// ---- turning them off ----
await openMenu();
await pick('Grid', 'Off');
await pick('Safe zone', 'None');
ok(await page.locator('[data-testid=guides]').count() === 0 && await page.locator('button[aria-label="Guides"].on').count() === 0, 'Off and None take the guides away');

ok(errs.length === 0, 'no errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
