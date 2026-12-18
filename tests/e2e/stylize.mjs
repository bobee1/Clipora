// Step 72 check: stylize. A picture with a colour ramp and shapes is drawn in each of the eight styles, and each one
// changes it the way the style means: pencil turns it grey, neon leaves it mostly black, pop art uses a few bright
// inks, cartoon and comic flatten the ramp into fewer colours. Strength 0 leaves the picture as it was, Remove and undo
// work, the preview shows the style, Copy and Paste attributes carry it to another clip, and it stays after a reload.
import { createRequire } from 'module';
import fs from 'fs';
import zlib from 'zlib';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });

// 640 x 360: a hue ramp left to right, darker towards the bottom, a black disc and a white bar.
function png(w, h, fn) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(fn(x, y), y * (w * 3 + 1) + 1 + x * 3);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const hue = (h) => [0, 2 / 3, 1 / 3].map((o) => Math.round(255 * (0.5 + 0.5 * Math.cos(2 * Math.PI * (h + o)))));
const scene = png(640, 360, (x, y) => {
  if ((x - 200) ** 2 + (y - 180) ** 2 < 70 ** 2) return [10, 10, 10];
  if (x > 400 && x < 560 && y > 120 && y < 170) return [250, 250, 250];
  const k = 1 - 0.55 * (y / 360);
  return hue(x / 640).map((v) => Math.round(v * k));
});

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(300); };
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const PTS = [];
for (let j = 0; j < 9; j++) for (let i = 0; i < 16; i++) PTS.push([(i + 0.5) / 16, (j + 0.5) / 9]);
const pixels = (t) => page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 640, 360), [t, PTS]);
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const S = page.locator('[data-testid=stylize]');
const setNum = async (label, v) => {
  const box = S.locator(`input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await wait(200);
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
// Measures of a set of pixels.
const diff = (a, b) => a.reduce((s, p, i) => s + (Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]) + Math.abs(p[2] - b[i][2])) / 3, 0) / a.length;
const spread = (p) => Math.max(...p) - Math.min(...p);
const luma = (p) => 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2];
const colours = (px, q = 24) => new Set(px.map((p) => p.map((v) => Math.round(v / q)).join(','))).size;
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await (await importFile('scene.png', 'image/png', scene)).evaluate((b) => b.click());
await wait(500);
const pic = (await P()).clips.find((c) => c.kind === 'image');
ok(!!pic, 'a test picture fills the frame');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'video' }), pic.id);
await S.waitFor({ timeout: 10000 });
ok((await S.locator('button[aria-pressed=true]').innerText()).trim() === 'None', 'the Picture tab has a Style section, set to None');
ok((await S.locator('[data-style]').count()) === 8, 'it offers eight styles');
const T = 1;
const plain = await pixels(T);
const plainColours = colours(plain);
ok(plainColours > 40, `the plain picture has many colours (${plainColours})`);

// 1. Every style changes the picture in its own way.
const results = {};
for (const id of ['cartoon', 'comic', 'oil', 'watercolour', 'pencil', 'colour-pencil', 'pop', 'neon']) {
  await S.locator(`[data-style="${id}"]`).click();
  await wait(250);
  const c = await clip(pic.id);
  const px = await pixels(T);
  results[id] = px;
  const d = diff(px, plain);
  ok(c.stylize?.id === id && (await S.locator(`[data-style="${id}"]`).getAttribute('aria-pressed')) === 'true', `${id}: picked and shown as picked`);
  ok(d > 8, `${id}: the picture changes (average difference ${d.toFixed(1)})`);
}
ok(mean(results.pencil.map(spread)) < 12, `pencil is grey (average channel spread ${mean(results.pencil.map(spread)).toFixed(1)})`);
ok(mean(results['colour-pencil'].map(spread)) > mean(results.pencil.map(spread)) + 10, 'colour pencil keeps some colour');
ok(median(results.neon.map(luma)) < 50, `neon is mostly dark (median brightness ${median(results.neon.map(luma)).toFixed(0)})`);
// The outlines are thin, so look along a line through the black disc's edge.
await S.locator('[data-style="neon"]').click();
await wait(250);
const across = await page.evaluate((t) => window.__clipora.stillPixels(t, Array.from({ length: 120 }, (_, i) => [(100 + i * 1.5) / 639, 180 / 359]), 640, 360), T);
ok(Math.max(...across.map(luma)) > 100, `with bright outlines at the edges (${Math.round(Math.max(...across.map(luma)))})`);
ok(colours(results.pop, 40) <= 8, `pop art uses a few inks (${colours(results.pop, 40)})`);
ok(colours(results.cartoon) < plainColours * 0.8, `cartoon flattens the ramp (${colours(results.cartoon)} colours vs ${plainColours})`);
ok(colours(results.comic) < plainColours * 0.8, `comic flattens it too (${colours(results.comic)})`);
ok(mean(results.watercolour.map(luma)) > mean(plain.map(luma)) + 5, 'watercolour is paler');
const disc = PTS.findIndex(([u, v]) => Math.abs(u * 640 - 200) < 30 && Math.abs(v * 360 - 180) < 30);
ok(results.oil[disc].every((v) => v < 60), 'oil paint keeps the black disc black');
await page.evaluate(() => window.__clipora.seek(1));
await wait(400);
await page.screenshot({ path: out + 'sy1-neon.png', clip: await page.locator('.player-frame').boundingBox() });

// 2. The preview shows it.
await S.locator('[data-style="pencil"]').click();
await wait(500);
const prev = await page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const g = cv.getContext('2d');
  const out = [];
  for (let i = 1; i < 8; i++) out.push(Array.from(g.getImageData(Math.round((i / 8) * (cv.width - 1)), Math.round(0.3 * (cv.height - 1)), 1, 1).data.slice(0, 3)));
  return out;
});
ok(mean(prev.map(spread)) < 14, `the preview shows the pencil drawing (spread ${mean(prev.map(spread)).toFixed(1)})`);
await page.screenshot({ path: out + 'sy2-pencil.png', clip: await page.locator('.player-frame').boundingBox() });

// 3. Strength and detail.
await setNum('Strength', 0);
let c = await clip(pic.id);
let px = await pixels(T);
ok(c.stylize.strength === 0 && diff(px, plain) < 2, `strength 0 leaves the picture as it was (difference ${diff(px, plain).toFixed(2)})`);
await setNum('Strength', 50);
px = await pixels(T);
const half = diff(px, plain), full = diff(results.pencil, plain);
ok(half > full * 0.3 && half < full * 0.7, `half strength is half way (${half.toFixed(1)} of ${full.toFixed(1)})`);
await setNum('Strength', 100);
await S.locator('[data-style="cartoon"]').click();
await wait(200);
await setNum('Detail', 0);
const low = colours(await pixels(T));
await setNum('Detail', 100);
const high = colours(await pixels(T));
c = await clip(pic.id);
ok(c.stylize.id === 'cartoon' && c.stylize.detail === 1 && c.stylize.strength === 1, 'changing the style keeps strength and detail');
ok(high > low, `more detail keeps more colours (${low} to ${high})`);
await undo();
ok((await clip(pic.id)).stylize.detail === 0, 'undo takes back one change');

// 4. Remove and undo.
await S.locator('button:has-text("Remove")').click();
await wait(200);
ok(!(await clip(pic.id)).stylize, 'Remove takes the style off');
ok(diff(await pixels(T), plain) < 2, 'and the picture is as it was');
await undo();
ok((await clip(pic.id)).stylize?.id === 'cartoon', 'undo brings it back');
await S.locator('[data-style="neon"]').click();
await wait(200);

// 5. Copy attributes to a second clip.
await (await importFile('scene2.png', 'image/png', scene)).evaluate((b) => b.click());
await wait(500);
const second = (await P()).clips.filter((x) => x.kind === 'image').find((x) => x.id !== pic.id);
ok(!!second && !second.stylize, 'a second clip has no style');
await page.click(`[data-clip="${pic.id}"]`, { button: 'right', position: { x: 30, y: 18 } });
await page.locator('.clip-menu button[data-item="copy-attrs"], .clip-menu button:has-text("Copy attributes")').first().click();
await wait(200);
await page.click(`[data-clip="${second.id}"]`, { button: 'right', position: { x: 30, y: 18 } });
await page.locator('.clip-menu button:has-text("Paste attributes")').first().click();
await wait(200);
const dlg = page.locator('.modal.paste-attrs');
const labels = await dlg.locator('input[type=checkbox]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
ok(labels.some((l) => /style/.test(l)), `Paste attributes names the style (${labels.join(', ')})`);
await dlg.locator('button:has-text("Paste")').click();
await wait(300);
const s2 = (await clip(second.id)).stylize;
ok(s2?.id === 'neon' && s2.strength === 1, 'the second clip gets the neon style');

// 6. A reload keeps it.
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await wait(1200);
const after = (await P()).clips.filter((x) => x.kind === 'image');
ok(after.length === 2 && after.every((x) => x.stylize?.id === 'neon'), 'both styles are kept after a reload');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
