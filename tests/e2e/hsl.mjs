// Step 29 check: HSL, hue / saturation / lightness for eight colour bands, on clips and adjustment layers.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error' || /falls back/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(350); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await page.waitForTimeout(250); };
const redo = async () => { await blur(); await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(250); };
const deselect = () => page.evaluate(() => window.__clipora.editor.set({ selection: [], transitionSel: null }));
const setNum = async (label, v) => {
  const box = page.locator(`.insp-body input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await page.waitForTimeout(200);
};
const rgbAt = (fx, fy, size = 0.04) => page.evaluate(({ fx, fy, size }) => {
  const cv = document.querySelector('.player-frame canvas');
  const s = Math.max(2, Math.floor(cv.height * size));
  const d = cv.getContext('2d').getImageData(Math.floor(cv.width * fx - s / 2), Math.floor(cv.height * fy - s / 2), s, s).data;
  const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; }
  return o.map(v => v / (d.length / 4));
}, { fx, fy, size });
const hsl = ([r, g, b]) => {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (d < 1e-6) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [((h * 60) % 360 + 360) % 360, s, l];
};
const chroma = (c) => Math.max(...c) - Math.min(...c);
const diff = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
const fmt = (c) => c.map(v => v.toFixed(0)).join(',');
const hueGap = (a, b) => { const d = ((a - b) % 360 + 540) % 360 - 180; return d; };

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const mainId = p.tracks.find(t => t.kind === 'main').id;
const [c1] = p.clips.filter(c => c.trackId === mainId).sort((a, b) => a.start - b.start);
const text = p.clips.find(c => c.kind === 'text');

// A picture of colour stripes: red, orange, yellow, green, cyan, blue, magenta and a grey.
const STRIPES = [['red', 'rgb(210,40,40)'], ['orange', 'rgb(230,130,40)'], ['yellow', 'rgb(220,200,50)'], ['green', 'rgb(50,180,70)'], ['cyan', 'rgb(50,180,200)'], ['blue', 'rgb(40,70,210)'], ['magenta', 'rgb(200,50,170)'], ['grey', 'rgb(128,128,128)']];
const png = await page.evaluate((STRIPES) => {
  const W = 640, H = 360;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  STRIPES.forEach(([, col], i) => { g.fillStyle = col; g.fillRect(i * W / STRIPES.length, 0, W / STRIPES.length + 1, H); });
  return c.toDataURL('image/png');
}, STRIPES);
const at = (name) => [(STRIPES.findIndex(s => s[0] === name) + 0.5) / STRIPES.length, 0.5];
const sample = async () => { const o = {}; for (const [k] of STRIPES) o[k] = await rgbAt(...at(k)); return o; };

const T = 1.5;
await page.click('.asset-tab:has-text("Media")').catch(() => {});
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await chooser.setFiles({ name: 'stripes.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
const addBtn = page.locator('button[aria-label="Add stripes to the timeline"]');
await addBtn.waitFor({ state: 'attached', timeout: 20000 });
const tb = await page.locator(`[data-clip="${text.id}"]`).boundingBox();
const sb = await page.locator('.tl-scroll').boundingBox();
const px = (tb.width / text.duration);
await addBtn.locator('..').dragTo(page.locator('.tl-scroll'), { targetPosition: { x: tb.x - sb.x + (T - text.start) * px + 2, y: tb.y - sb.y + tb.height / 2 } });
await page.waitForTimeout(400);
p = await P();
const img = p.clips.find(c => c.kind === 'image');
ok(!!img && img.trackId !== mainId, 'the stripes picture sits on an overlay track');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), img.id);
await seek(img.start + 0.5);
const base = await sample();
ok(chroma(base.green) > 100 && chroma(base.grey) < 6, `the preview shows the stripes (green ${fmt(base.green)}, grey ${fmt(base.grey)})`);

// The section
await page.click('.insp-tab:has-text("Adjust")');
await page.waitForTimeout(200);
ok(await page.locator('[data-testid="hsl-section"]').count() === 1, 'the Adjust tab has an HSL section');
ok(await page.locator('.hsl-dot').count() === 8, 'it offers eight colours');
ok(await page.locator('.hsl-dot[aria-checked="true"]').getAttribute('title') === 'Red', 'red is picked to start with');
const order = await page.locator('[data-testid="hsl-section"]').evaluate((el) => {
  const heads = [...el.parentElement.querySelectorAll(':scope > .grade-section > h4')].map((h) => h.textContent);
  return heads;
});
ok(order.indexOf('HSL') === order.indexOf('Color') + 1, `it sits right after the Color sliders (${order.join(', ')})`);

// Green saturation down: the green stripe goes grey, the others stay.
await page.click('.hsl-dot[title="Green"]');
ok(await page.locator('.hsl-dot[title="Green"]').getAttribute('aria-checked') === 'true' && await page.locator('.hsl-name').textContent() === 'Green', 'clicking a colour picks it');
await setNum('Green saturation', -100);
let a = await clip(img.id);
ok(a.hsl?.green?.s === -1 && Object.keys(a.hsl).length === 1, 'Green saturation is stored on the clip and nothing else');
await seek(img.start + 0.5);
let now = await sample();
ok(chroma(now.green) < 10, `the green stripe loses its colour (${fmt(now.green)} from ${fmt(base.green)})`);
ok(Math.abs(hsl(now.green)[2] - hsl(base.green)[2]) < 0.04, `and keeps its lightness (${hsl(now.green)[2].toFixed(2)} vs ${hsl(base.green)[2].toFixed(2)})`);
ok(diff(now.red, base.red) < 5 && diff(now.blue, base.blue) < 5 && diff(now.magenta, base.magenta) < 5 && diff(now.grey, base.grey) < 4, `red, blue, magenta and grey stay as they were (${fmt(now.red)}, ${fmt(now.blue)}, ${fmt(now.grey)})`);
ok(diff(now.yellow, base.yellow) < 12, `yellow, two bands away, barely moves (${fmt(now.yellow)} vs ${fmt(base.yellow)})`);
ok(await page.locator('.hsl-dot.edited').count() === 1 && await page.locator('.hsl-dot[aria-label="Green, changed"]').count() === 1, 'the green dot is marked as changed');
await page.screenshot({ path: out + 'hsl1-green.png' });

// Blue hue: turns towards purple by up to 40 degrees.
await page.click('.hsl-dot[title="Blue"]');
await setNum('Blue hue', 100);
await seek(img.start + 0.5);
now = await sample();
const turn = hueGap(hsl(now.blue)[0], hsl(base.blue)[0]);
ok(turn > 28 && turn < 46, `Blue hue +100 turns the blue stripe about 40° (${turn.toFixed(1)}°)`);
await setNum('Blue hue', -50);
await seek(img.start + 0.5);
now = await sample();
const back = hueGap(hsl(now.blue)[0], hsl(base.blue)[0]);
ok(back < -12 && back > -26, `-50 turns it the other way, half as far (${back.toFixed(1)}°)`);
ok(diff(now.red, base.red) < 5, 'red still stays as it was');

// Red lightness and saturation.
await page.click('.hsl-dot[title="Red"]');
await setNum('Red lightness', 100);
await seek(img.start + 0.5);
now = await sample();
ok(hsl(now.red)[2] > hsl(base.red)[2] + 0.12, `Red lightness +100 brightens the red stripe (${hsl(now.red)[2].toFixed(2)} vs ${hsl(base.red)[2].toFixed(2)})`);
ok(Math.abs(hueGap(hsl(now.red)[0], hsl(base.red)[0])) < 6, 'without changing its hue');
await setNum('Red lightness', -100);
await seek(img.start + 0.5);
now = await sample();
ok(hsl(now.red)[2] < hsl(base.red)[2] - 0.12, `-100 darkens it (${hsl(now.red)[2].toFixed(2)})`);
await setNum('Red lightness', 0);
await setNum('Red saturation', 100);
await seek(img.start + 0.5);
now = await sample();
ok(hsl(now.red)[1] > hsl(base.red)[1] + 0.05, `Red saturation +100 makes red richer (${hsl(now.red)[1].toFixed(2)} vs ${hsl(base.red)[1].toFixed(2)})`);
await setNum('Red saturation', 0);
a = await clip(img.id);
ok(!a.hsl.red && a.hsl.green && a.hsl.blue, 'a colour set back to 0 everywhere is dropped from the clip');

// Arrow keys move between colours.
await page.focus('.hsl-dot[title="Red"]');
await page.keyboard.press('ArrowRight');
ok(await page.locator('.hsl-dot[aria-checked="true"]').getAttribute('title') === 'Orange' && await page.evaluate(() => document.activeElement?.title) === 'Orange', 'the arrow keys move between colours');
await page.keyboard.press('ArrowLeft');
await page.keyboard.press('ArrowLeft');
ok(await page.locator('.hsl-dot[aria-checked="true"]').getAttribute('title') === 'Magenta', 'and wrap round from red to magenta');
const ph = await page.evaluate(() => window.__clipora.getPlayhead());
ok(Math.abs(ph - (img.start + 0.5)) < 1e-6, 'without moving the playhead');

// Reset one colour, undo, redo, reset all.
await page.click('.hsl-dot[title="Green"]');
await page.click('.insp-body button:has-text("Reset green")');
a = await clip(img.id);
ok(!a.hsl.green && a.hsl.blue, 'Reset green clears only green');
await seek(img.start + 0.5);
now = await sample();
ok(diff(now.green, base.green) < 5, `and the green stripe is back (${fmt(now.green)})`);
await undo();
ok((await clip(img.id)).hsl?.green?.s === -1, 'undo brings it back');
await redo();
ok(!(await clip(img.id)).hsl?.green, 'redo clears it again');
await undo();
await page.click('.insp-body button:has-text("Reset all colours")');
ok(!(await clip(img.id)).hsl, 'Reset all colours clears every colour');
ok(await page.locator('.insp-body button:has-text("Reset all colours")').isDisabled(), 'and then has nothing left to reset');
await undo();
ok(Object.keys((await clip(img.id)).hsl ?? {}).length === 2, 'one undo brings them all back');

// The Adjust Reset button clears HSL too, and Apply to all copies it.
const ex = await page.locator('.insp-body button:has-text("Reset")').filter({ hasText: /^Reset$/ });
ok(!(await ex.isDisabled()), 'the Adjust Reset button counts HSL as a change');
await ex.click();
ok(!(await clip(img.id)).hsl, 'and clears it');
await undo();
await page.click('.insp-body .tr-actions button:has-text("Apply to all")');
p = await P();
const graded = p.clips.filter(c => c.kind === 'video' || c.kind === 'image');
ok(graded.every(c => c.hsl?.green?.s === -1 && c.hsl?.blue?.h === -0.5), `Apply to all copies HSL to every video and photo (${graded.length})`);
await undo();
ok(!(await clip(c1.id)).hsl, 'one undo takes the copies back');

// Split keeps HSL on both halves.
await seek(img.start + 1);
await blur();
await page.keyboard.press('Control+b');
await page.waitForTimeout(300);
p = await P();
const halves = p.clips.filter(c => c.kind === 'image');
ok(halves.length === 2 && halves.every(c => c.hsl?.green?.s === -1), 'splitting keeps HSL on both pieces');
await undo();

// An adjustment layer with HSL changes the picture under it.
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), img.id);
await page.click('.insp-body button:has-text("Reset all colours")');
await deselect();
await seek(img.start + 0.5);
await page.click('.asset-tab:has-text("Adjust")');
await page.click('button:has-text("Add adjustment layer")');
await page.waitForTimeout(300);
p = await P();
const layer = p.clips.find(c => c.kind === 'adjust');
ok(!!layer && await page.locator('[data-testid="hsl-section"]').count() === 1, 'an adjustment layer has the HSL section too');
await page.click('.hsl-dot[title="Red"]');
await setNum('Red saturation', -100);
await seek(img.start + 0.5);
now = await sample();
ok(chroma(now.red) < 12 && diff(now.green, base.green) < 6, `the layer takes the colour out of red below it only (${fmt(now.red)}; green ${fmt(now.green)})`);
await page.screenshot({ path: out + 'hsl2-layer.png' });

// A filter layer has no HSL.
await deselect();
await page.click('.asset-tab:has-text("Filters")');
await page.click('.look-tile[data-look="noir"]');
await page.waitForTimeout(300);
p = await P();
const fl = p.clips.find(c => c.kind === 'filter');
if (fl) {
  await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), fl.id);
  await page.waitForTimeout(200);
  ok(await page.locator('[data-testid="hsl-section"]').count() === 0, 'a filter layer shows no HSL section');
}

ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
