// Step 9 check: chroma key.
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
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(350); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const setNum = async (label, v) => {
  const box = page.locator(`.insp-body input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await page.waitForTimeout(150);
};
/** Mean colour of a small square of the preview, its centre given as shares of the frame. */
const rgbAt = (fx, fy, size = 0.03) => page.evaluate(({ fx, fy, size }) => {
  const cv = document.querySelector('.player-frame canvas');
  const s = Math.max(2, Math.floor(cv.height * size));
  const d = cv.getContext('2d').getImageData(Math.floor(cv.width * fx - s / 2), Math.floor(cv.height * fy - s / 2), s, s).data;
  const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; }
  return o.map(v => v / (d.length / 4));
}, { fx, fy, size });
const green = (c) => c[1] - Math.max(c[0], c[2]);
const diff = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const fmt = (c) => c.map(v => v.toFixed(0)).join(',');

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const mainId = p.tracks.find(t => t.kind === 'main').id;
const [c1] = p.clips.filter(c => c.trackId === mainId).sort((a, b) => a.start - b.start);
const text = p.clips.find(c => c.kind === 'text');

// a green-screen picture, drawn here
const png = await page.evaluate(() => {
  const W = 640, H = 360;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgb(0,190,70)'); gr.addColorStop(1, 'rgb(0,140,52)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(0,0,0,0.55)'; g.beginPath(); g.ellipse(0.75 * W, 0.82 * H, 0.12 * W, 0.08 * H, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#d9342b'; g.beginPath(); g.arc(0.5 * W, 0.45 * H, 0.18 * H, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#e0b89a'; g.fillRect(0.08 * W, 0.35 * H, 0.14 * W, 0.3 * H);
  g.fillStyle = '#ffffff'; g.fillRect(0.75 * W, 0.12 * H, 0.15 * W, 0.16 * H);
  g.fillStyle = '#808080'; g.fillRect(0.75 * W, 0.38 * H, 0.15 * W, 0.12 * H);
  g.fillStyle = 'rgb(200,225,200)'; g.fillRect(0.3 * W, 0.75 * H, 0.12 * W, 0.17 * H);
  return c.toDataURL('image/png');
});
const T = 1.5;
await seek(T + 0.5);
const pts = { green: [0.1, 0.12], green2: [0.5, 0.9], shadow: [0.75, 0.82], red: [0.5, 0.45], skin: [0.15, 0.5], white: [0.825, 0.2], grey: [0.825, 0.44], pale: [0.36, 0.835] };
const under = {};
for (const [k, [x, y]] of Object.entries(pts)) under[k] = await rgbAt(x, y);

await page.click('.asset-tab:has-text("Media")').catch(() => {});
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await chooser.setFiles({ name: 'greenscreen.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
const addBtn = page.locator('button[aria-label="Add greenscreen to the timeline"]');
await addBtn.waitFor({ state: 'attached', timeout: 20000 });
// drag it onto the overlay row, where the title sits, a little after the title starts
const tb = await page.locator(`[data-clip="${text.id}"]`).boundingBox();
const sb = await page.locator('.tl-scroll').boundingBox();
const px = (tb.width / text.duration);
await addBtn.locator('..').dragTo(page.locator('.tl-scroll'), { targetPosition: { x: tb.x - sb.x + (T - text.start) * px + 2, y: tb.y - sb.y + tb.height / 2 } });
await page.waitForTimeout(400);
p = await P();
const img = p.clips.find(c => c.kind === 'image');
ok(img && img.trackId !== mainId && Math.abs(img.start - T) < 0.15, 'the green-screen picture sits on an overlay track over the video');
await seek(T + 0.5);
const before = {};
for (const [k, [x, y]] of Object.entries(pts)) before[k] = await rgbAt(x, y);
ok(green(before.green) > 80 && green(before.red) < 0, `before keying the preview shows the green screen (${fmt(before.green)})`);

await page.click('.insp-tab:has-text("Cutout")');
ok(await page.locator('.insp-body button[aria-label="Chroma key"]').count() === 1, 'photo clips have a Cutout tab with a Chroma key switch');
await page.click('.insp-body button[aria-label="Chroma key"]');
let a = await clip(img.id);
ok(a.chroma && a.chroma.intensity === 0.3 && await page.locator('[data-testid="key-picker"]').count() === 1, 'turning it on starts the colour picker on the preview');
const frame = await page.locator('.player-frame canvas').boundingBox();
await page.mouse.move(frame.x + frame.width * 0.12, frame.y + frame.height * 0.14);
await page.waitForTimeout(150);
ok(await page.locator('.cv-loupe').count() === 1, 'a loupe follows the pointer while picking');
await page.screenshot({ path: out + 'k0-picking.png' });
await page.mouse.click(frame.x + frame.width * pts.green[0], frame.y + frame.height * pts.green[1]);
await page.waitForTimeout(300);
a = await clip(img.id);
const kc = a.chroma.color;
const kr = parseInt(kc.slice(1, 3), 16), kg = parseInt(kc.slice(3, 5), 16), kb = parseInt(kc.slice(5, 7), 16);
ok(kg > 150 && kr < 30 && kb < 100 && await page.locator('[data-testid="key-picker"]').count() === 0, `clicking takes the picture's own colour there (${kc}) and ends picking`);

await seek(T + 0.5);
const after = {};
for (const [k, [x, y]] of Object.entries(pts)) after[k] = await rgbAt(x, y);
await page.screenshot({ path: out + 'k1-keyed.png' });
ok(diff(after.green, under.green) < 14 && diff(after.green2, under.green2) < 14, `the green screen is gone and the video shows through (${fmt(after.green)} vs ${fmt(under.green)}; ${fmt(after.green2)} vs ${fmt(under.green2)})`);
ok(diff(after.shadow, under.shadow) < 14, `a darker, shaded patch of green goes too (${fmt(after.shadow)} vs ${fmt(under.shadow)})`);
ok(diff(after.red, before.red) < 10 && diff(after.skin, before.skin) < 10, `the subject and skin tones stay (${fmt(after.red)}, ${fmt(after.skin)})`);
ok(diff(after.white, before.white) < 10 && diff(after.grey, before.grey) < 10, `white and grey stay (${fmt(after.white)}, ${fmt(after.grey)})`);
ok(diff(after.pale, before.pale) < 40 && green(after.pale) < green(before.pale) - 4, `spill removal takes the green tint off a pale greenish patch (${green(before.pale).toFixed(0)} → ${green(after.pale).toFixed(0)})`);

// sliders
await setNum('Spill removal', 0);
await seek(T + 0.5);
const pale0 = await rgbAt(...pts.pale);
await setNum('Spill removal', 100);
await seek(T + 0.5);
const pale1 = await rgbAt(...pts.pale);
ok(green(pale1) < green(pale0) - 10 && green(pale1) < 8, `Spill removal runs from keeping the tint to none (${green(pale0).toFixed(0)} → ${green(pale1).toFixed(0)})`);
await setNum('Shadow', 100);
await seek(T + 0.5);
const sh = await rgbAt(...pts.shadow);
await page.screenshot({ path: out + 'k1b-shadow.png', clip: await page.locator('.player-frame').boundingBox() });
ok(luma(sh) < luma(under.shadow) - 15 && diff(await rgbAt(...pts.green), under.green) < 14, `Shadow keeps the shade that fell on the screen (${luma(sh).toFixed(0)} vs ${luma(under.shadow).toFixed(0)}), not the lit screen`);
await setNum('Shadow', 0);
await setNum('Intensity', 0);
await seek(T + 0.5);
ok(green(await rgbAt(...pts.green)) > 80, 'Intensity at 0 takes nothing out');
await setNum('Intensity', 100);
await seek(T + 0.5);
ok(diff(await rgbAt(...pts.red), before.red) < 10, 'full intensity still keeps the red subject');
await setNum('Intensity', 30);
// edge feather: the edge of the red circle grows softer
const edge = () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const y = Math.floor(cv.height * 0.45);
  const x0 = Math.floor(cv.width * 0.5 + cv.height * 0.18 - 14), n = 28;
  const d = cv.getContext('2d').getImageData(x0, y, n, 1).data;
  let best = 0; for (let i = 4; i < d.length; i += 4) best = Math.max(best, Math.abs(d[i] - d[i - 4]));
  return best;
});
await setNum('Edge feather', 0);
await seek(T + 0.5);
const e0 = await edge();
await setNum('Edge feather', 100);
await seek(T + 0.5);
const e1 = await edge();
ok(e1 < e0 * 0.7, `Edge feather softens the cut edge (largest red step ${e1} vs ${e0})`);
await page.screenshot({ path: out + 'k2-feather.png', clip: await page.locator('.player-frame').boundingBox() });
await setNum('Edge feather', 15);

// typed colour, then Reset
await page.fill('.insp-body input[aria-label="Key colour"]', '#0000FF');
await page.press('.insp-body input[aria-label="Key colour"]', 'Enter');
await page.waitForTimeout(200);
ok((await clip(img.id)).chroma.color === '#0000ff', 'the colour can be typed as hex');
await seek(T + 0.5);
ok(green(await rgbAt(...pts.green)) > 80, 'keying blue leaves the green screen in place');
await page.keyboard.press('Control+z');
await page.waitForTimeout(200);
ok((await clip(img.id)).chroma.color === kc, 'undo brings the picked colour back');

// the dropper again, and Esc
await page.click('.insp-body button[aria-label="Pick the colour from the preview"]');
ok(await page.locator('[data-testid="key-picker"]').count() === 1, 'the dropper button starts picking again');
await page.keyboard.press('Escape');
await page.waitForTimeout(150);
ok(await page.locator('[data-testid="key-picker"]').count() === 0 && (await clip(img.id)).chroma.color === kc, 'Esc stops picking without a change');

// split keeps the key, the switch turns it off
await seek(T + 1);
await page.keyboard.press('Control+b');
await page.waitForTimeout(200);
p = await P();
ok(p.clips.filter(c => c.mediaId === img.mediaId).every(c => c.chroma?.color === kc) && p.clips.filter(c => c.mediaId === img.mediaId).length === 2, 'splitting keeps the key on both halves');
await page.keyboard.press('Control+z');
await page.waitForTimeout(150);
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'cutout' }), img.id);
await page.waitForTimeout(150);
await page.click('.insp-body button[aria-label="Chroma key"]');
await seek(T + 0.5);
ok(!(await clip(img.id)).chroma && green(await rgbAt(...pts.green)) > 80, 'the switch turns the key off');
await page.keyboard.press('Control+z');
await page.waitForTimeout(150);
ok((await clip(img.id)).chroma?.color === kc, 'undo turns it back on');

// a video clip: pick a colour off the moving picture, over a black background
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await page.click('.insp-body .seg button:has-text("Color")');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'cutout' }), c1.id);
await page.waitForTimeout(200);
await seek(c1.start + 0.5);
ok(await page.locator('.insp-tab.on:has-text("Cutout")').count() === 1, 'video clips have the Cutout tab too');
await page.click('.insp-body button[aria-label="Chroma key"]');
const vPt = [0.85, 0.55];
const vBefore = await rgbAt(...vPt);
await page.mouse.click(frame.x + frame.width * vPt[0], frame.y + frame.height * vPt[1]);
await page.waitForTimeout(300);
a = await clip(c1.id);
await seek(c1.start + 0.5);
const vAfter = await rgbAt(...vPt);
ok(a.chroma.color !== '#00b140' && luma(vAfter) < luma(vBefore) * 0.3, `on a video the picked colour (${a.chroma.color}) comes out of the picture (${luma(vBefore).toFixed(0)} → ${luma(vAfter).toFixed(0)})`);
await page.keyboard.press('Control+z');
await page.waitForTimeout(150);
ok(!(await clip(c1.id)).chroma?.color || (await clip(c1.id)).chroma.color === '#00b140', 'undo takes the pick back');
await page.keyboard.press('Control+z');
await page.waitForTimeout(150);
ok(!(await clip(c1.id)).chroma, 'and a second undo turns the key off');

if (doExport) {
  await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  const t0 = Date.now();
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
  console.log('export', ((Date.now() - t0) / 1000).toFixed(1), 's:', await page.textContent('.modal .muted'));
  const ex = await page.evaluate(async ({ t, pts }) => {
    const v = document.querySelector('.modal video');
    if (!v.videoWidth) await new Promise(r => v.addEventListener('loadeddata', r, { once: true }));
    v.currentTime = t;
    await new Promise(r => v.addEventListener('seeked', r, { once: true }));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d'); g.drawImage(v, 0, 0);
    window.__exportFrame = c.toDataURL('image/png');
    const at = ([fx, fy]) => { const s = 12; const d = g.getImageData(c.width * fx - s / 2, c.height * fy - s / 2, s, s).data; const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; } return o.map(x => x / (d.length / 4)); };
    return { green: at(pts.green), red: at(pts.red) };
  }, { t: T + 0.5, pts });
  fs.writeFileSync(out + 'k3-export-frame.png', Buffer.from((await page.evaluate(() => window.__exportFrame)).split(',')[1], 'base64'));
  ok(green(ex.green) < 40 && ex.red[0] > 150 && green(ex.red) < 0, `the export carries the key (green ${fmt(ex.green)}, subject ${fmt(ex.red)})`);
  await page.click('.modal button[aria-label="Close"]');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
