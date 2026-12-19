// Step 73 check: upscale. A small picture (160 x 90) with a grey step and a faintly noisy band is drawn full frame,
// many times its size. With Sharp upscale on, the step is clearly steeper than the usual stretch in the export and in
// the preview, without a brighter or darker rim beside it, and the faint noise isn't pushed up. A picture shown at its
// own size is left exactly as it is; zooming it in makes the switch count. The panel says how much larger the clip is
// shown, sharpness changes the result, and undo and a reload keep it right.
import { createRequire } from 'module';
import fs from 'fs';
import zlib from 'zlib';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });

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
// Top half: 64 on the left, 192 on the right. Bottom half: 128 with faint noise of up to 3 either way.
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const small = png(160, 90, (x, y) => {
  if (y < 45) { const v = x < 80 ? 64 : 192; return [v, v, v]; }
  const v = 128 + Math.round((rnd() - 0.5) * 6); return [v, v, v];
});
const big = png(1280, 720, (x, y) => { const v = (x >> 3) % 2 ? 200 : 40; return [v, v, v]; });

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
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const U = page.locator('[data-testid=upscale]');
const sw = U.locator('button[role=switch][aria-label="Sharp upscale"]');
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
const W = 1280, H = 720, T = 1;
// A row of export pixels, one per pixel, across the step at a quarter of the height.
const ROW = Array.from({ length: 96 }, (_, i) => [(W / 2 - 48 + i) / (W - 1), 0.25]);
const NOISE = Array.from({ length: 200 }, (_, i) => [0.1 + (i % 20) * 0.04, 0.6 + Math.floor(i / 20) * 0.03]);
const row = async (pts = ROW) => (await page.evaluate(([t, pts, w, h]) => window.__clipora.stillPixels(t, pts, w, h), [T, pts, W, H])).map((p) => p[0]);
const width = (r) => r.filter((v) => v > 64 + 0.1 * 128 && v < 64 + 0.9 * 128).length;
const sd = (a) => { const m = a.reduce((s, v) => s + v, 0) / a.length; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); };
const setNum = async (label, v) => {
  const box = U.locator(`input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await wait(200);
};

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await (await importFile('small.png', 'image/png', small)).evaluate((b) => b.click());
await wait(500);
const pic = (await P()).clips.find((c) => c.kind === 'image');
const pr = await P();
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'video' }), pic.id);
await U.waitFor({ timeout: 10000 });
ok((await sw.getAttribute('aria-checked')) === 'false', 'the Picture tab has an Upscale section, off');
const k = Math.min(pr.width / 160, pr.height / 90);
const hint = await U.locator('[data-testid=upscale-size]').innerText();
ok(hint.includes('160 × 90') && hint.includes(`${Math.round(160 * k)} × ${Math.round(90 * k)}`) && hint.includes(`${k.toFixed(1)} times`), `it says how much larger the picture is shown (${hint})`);

// 1. Off: the usual soft stretch.
const soft = await row();
const softNoise = sd((await row(NOISE)));
ok(width(soft) >= 5, `without upscale the 8x step is soft (${width(soft)} pixels wide)`);

// 2. On.
await sw.click();
await wait(300);
let c = await clip(pic.id);
ok(c.upscale?.sharpness === 0.5 && (await sw.getAttribute('aria-checked')) === 'true', 'the switch turns it on at 50% sharpness');
const sharp = await row();
ok(width(sharp) <= width(soft) * 0.6, `the step is much steeper (${width(sharp)} pixels wide, was ${width(soft)})`);
ok(Math.min(...sharp) >= 64 - 3 && Math.max(...sharp) <= 192 + 3, `with no dark or bright rim beside it (${Math.min(...sharp)} to ${Math.max(...sharp)})`);
const far = await row([[0.1, 0.25], [0.9, 0.25]]);
ok(Math.abs(far[0] - 64) <= 2 && Math.abs(far[1] - 192) <= 2, 'flat parts keep their values');
const sharpNoise = sd(await row(NOISE));
ok(sharpNoise <= softNoise * 1.6 + 0.3, `faint noise isn't pushed up (spread ${sharpNoise.toFixed(2)}, was ${softNoise.toFixed(2)})`);
await page.evaluate(() => window.__clipora.seek(1));
await wait(400);
await page.screenshot({ path: out + 'up1-on.png', clip: await page.locator('.player-frame').boundingBox() });

// 3. Sharpness.
await setNum('Sharpness', 0);
const gentle = width(await row());
await setNum('Sharpness', 100);
const hard = width(await row());
c = await clip(pic.id);
ok(c.upscale.sharpness === 1 && hard <= gentle && gentle < width(soft), `more sharpness, a steeper step (${gentle} at 0%, ${hard} at 100%)`);
await undo();
ok((await clip(pic.id)).upscale.sharpness === 0, 'undo takes back one change');
await setNum('Sharpness', 50);

// 4. The preview shows it.
const previewWidth = async () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const g = cv.getContext('2d');
  const y = Math.round(cv.height * 0.25);
  const x0 = Math.round(cv.width / 2 - 40);
  const d = g.getImageData(x0, y, 80, 1).data;
  let n = 0;
  for (let i = 0; i < 80; i++) { const v = d[i * 4]; if (v > 64 + 0.1 * 128 && v < 64 + 0.9 * 128) n++; }
  return { n, w: cv.width };
});
await page.evaluate(() => window.__clipora.seek(1.2));
await wait(500);
const prevOn = await previewWidth();
await sw.click();
await page.evaluate(() => window.__clipora.seek(1));
await wait(500);
const prevOff = await previewWidth();
ok(prevOn.n < prevOff.n, `the preview is sharper too (${prevOn.n} pixels wide against ${prevOff.n}, on a ${prevOn.w} px preview)`);
await undo();
ok(!!(await clip(pic.id)).upscale, 'undo turns it back on');

// 5. A picture at its own size is left exactly as it is; zoomed in, it counts.
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  p.width = 1280; p.height = 720;
  p.clips = p.clips.filter((x) => x.id !== id);
  e.set({ project: p, selection: [] });
}, pic.id);
await (await importFile('big.png', 'image/png', big)).evaluate((b) => b.click());
await wait(500);
const bigClip = (await P()).clips.find((x) => x.kind === 'image');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'video' }), bigClip.id);
await U.waitFor({ timeout: 10000 });
ok(/its own size or smaller/.test(await U.locator('[data-testid=upscale-size]').innerText()), 'a full-size picture is said to be at its own size');
const STRIPES = Array.from({ length: 64 }, (_, i) => [(600 + i) / 1279, 0.5]);
const plain = await row(STRIPES);
await sw.click();
await wait(300);
const same = await row(STRIPES);
ok(same.every((v, i) => Math.abs(v - plain[i]) <= 1), 'and upscale leaves it exactly as it was');
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  p.clips.find((x) => x.id === id).transform.scale.value = 2;
  e.set({ project: p });
}, bigClip.id);
await wait(300);
ok(/2\.0 times/.test(await U.locator('[data-testid=upscale-size]').innerText()), 'zoomed in to 200%, it is shown 2 times its size');
const zOn = await row(STRIPES);
await sw.click();
await wait(300);
const zOff = await row(STRIPES);
const between = (r) => r.filter((v) => v > 40 + 0.15 * 160 && v < 200 - 0.15 * 160).length;
ok(between(zOn) < between(zOff), `then upscale makes the stripes crisper (${between(zOn)} in-between pixels against ${between(zOff)})`);
await sw.click();
await wait(200);

// 6. A reload keeps it.
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await wait(1200);
const kept = (await P()).clips.find((x) => x.kind === 'image');
ok(kept?.upscale?.sharpness === 0.5, 'upscale is kept after a reload');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
