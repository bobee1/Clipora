// Step 30 check: colour curves (luminance, red, green, blue) in the Adjust tab.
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
const rgbAt = (fx, fy, size = 0.03) => page.evaluate(({ fx, fy, size }) => {
  const cv = document.querySelector('.player-frame canvas');
  const s = Math.max(2, Math.floor(cv.height * size));
  const d = cv.getContext('2d').getImageData(Math.floor(cv.width * fx - s / 2), Math.floor(cv.height * fy - s / 2), s, s).data;
  const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; }
  return o.map(v => v / (d.length / 4));
}, { fx, fy, size });
const fmt = (c) => c.map(v => v.toFixed(0)).join(',');
const diff = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const mainId = p.tracks.find(t => t.kind === 'main').id;
const [c1] = p.clips.filter(c => c.trackId === mainId).sort((a, b) => a.start - b.start);
const text = p.clips.find(c => c.kind === 'text');

// Top half: flat greys at 64, 128 and 192. Bottom half: red, green, blue patches.
const png = await page.evaluate(() => {
  const W = 640, H = 360;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  [64, 128, 192].forEach((v, i) => { g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(i * W / 3, 0, W / 3 + 1, H / 2); });
  ['rgb(210,40,40)', 'rgb(50,180,70)', 'rgb(40,70,210)'].forEach((col, i) => { g.fillStyle = col; g.fillRect(i * W / 3, H / 2, W / 3 + 1, H / 2); });
  return c.toDataURL('image/png');
});
const spots = { g64: [1 / 6, 0.25], g128: [0.5, 0.25], g192: [5 / 6, 0.25], red: [1 / 6, 0.75], green: [0.5, 0.75], blue: [5 / 6, 0.75] };
const sample = async () => { const o = {}; for (const [k, [x, y]] of Object.entries(spots)) o[k] = await rgbAt(x, y); return o; };

const T = 1.5;
await page.click('.asset-tab:has-text("Media")').catch(() => {});
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await chooser.setFiles({ name: 'tones.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
const addBtn = page.locator('button[aria-label="Add tones to the timeline"]');
await addBtn.waitFor({ state: 'attached', timeout: 20000 });
const tb = await page.locator(`[data-clip="${text.id}"]`).boundingBox();
const sb = await page.locator('.tl-scroll').boundingBox();
const px = (tb.width / text.duration);
await addBtn.locator('..').dragTo(page.locator('.tl-scroll'), { targetPosition: { x: tb.x - sb.x + (T - text.start) * px + 2, y: tb.y - sb.y + tb.height / 2 } });
await page.waitForTimeout(400);
p = await P();
const img = p.clips.find(c => c.kind === 'image');
ok(!!img && img.trackId !== mainId, 'the tones picture sits on an overlay track');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), img.id);
const TT = img.start + 0.5;
await seek(TT);
const base = await sample();
ok(Math.abs(base.g128[0] - 128) < 3 && Math.abs(base.g64[0] - 64) < 3, `the preview shows the greys (${fmt(base.g64)} ${fmt(base.g128)} ${fmt(base.g192)})`);

await page.click('.insp-tab:has-text("Adjust")');
await page.waitForTimeout(200);
const sec = page.locator('[data-testid="curves-section"]');
ok(await sec.count() === 1, 'the Adjust tab has a Curves section');
const heads = await sec.evaluate((el) => [...el.parentElement.querySelectorAll(':scope > .grade-section > h4')].map((h) => h.textContent));
ok(heads.indexOf('Curves') === heads.indexOf('HSL') + 1, `it comes right after HSL (${heads.join(', ')})`);
ok(await page.locator('.curve-chan').count() === 4 && await page.locator('.curve-chan[aria-checked="true"]').getAttribute('title') === 'Luminance', 'four curves, starting on Luminance');
ok(await page.locator('.tone-point').count() === 2, 'the line starts with its two end points');

// Click on the graph to add a point, as a drag that lifts the middle.
await sec.scrollIntoViewIfNeeded();
const graph = page.locator('[data-testid="tone-graph"]');
const box = async () => graph.boundingBox();
const toPx = (b, x, y) => [b.x + ((8 + x * 224) / 240) * b.width, b.y + ((240 - 8 - y * 224) / 240) * b.height];
let b = await box();
let [mx, my] = toPx(b, 0.5, 0.5);
await page.mouse.move(mx, my);
await page.mouse.down();
let [tx, ty] = toPx(b, 0.5, 0.75);
await page.mouse.move(tx, ty, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(250);
let a = await clip(img.id);
const pt = a.curves?.master?.[1];
ok(a.curves?.master?.length === 3 && Math.abs(pt[0] - 0.5) < 0.02 && Math.abs(pt[1] - 0.75) < 0.02, `pressing on the graph adds a point and dragging lifts it (${JSON.stringify(pt)})`);
await seek(TT);
let now = await sample();
ok(now.g128[0] > 175 && now.g128[0] < 205 && Math.abs(now.g128[0] - now.g128[2]) < 3, `mid grey brightens to about three quarters (${fmt(now.g128)})`);
ok(now.g64[0] > base.g64[0] + 20 && now.g192[0] >= base.g192[0], `darker and lighter greys follow the curve (${fmt(now.g64)}, ${fmt(now.g192)})`);
ok(now.red[0] > base.red[0] && now.red[1] > base.red[1], `colours brighten too (${fmt(now.red)})`);
ok(await page.locator('.curve-chan[aria-label="Luminance, changed"]').count() === 1, 'the Luminance chip is marked as changed');
await page.screenshot({ path: out + 'tc1-lift.png' });

// Drag the point down.
b = await box();
[mx, my] = toPx(b, 0.5, 0.75);
[tx, ty] = toPx(b, 0.5, 0.25);
await page.mouse.move(mx, my);
await page.mouse.down();
await page.mouse.move(tx, ty, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(250);
a = await clip(img.id);
ok(a.curves.master.length === 3 && Math.abs(a.curves.master[1][1] - 0.25) < 0.02, 'dragging a point moves it');
await seek(TT);
now = await sample();
ok(now.g128[0] < 80, `mid grey darkens (${fmt(now.g128)})`);
await undo();
ok(Math.abs((await clip(img.id)).curves.master[1][1] - 0.75) < 0.02, 'one undo puts the point back where it was');
await redo();

// Keys and number fields.
await page.focus('.tone-point[data-point="1"]');
const before = (await clip(img.id)).curves.master[1];
await page.keyboard.press('ArrowUp');
await page.waitForTimeout(150);
a = await clip(img.id);
ok(Math.abs(a.curves.master[1][1] - (before[1] + 0.01)) < 0.002, 'the up arrow nudges the focused point');
ok(Math.abs(await page.evaluate(() => window.__clipora.getPlayhead()) - TT) < 1e-6, 'without moving the playhead');
ok(await page.locator('input[aria-label="Point output"]').inputValue() === String(Math.round(a.curves.master[1][1] * 255)), 'the Output box shows the focused point');
const outBox = page.locator('input[aria-label="Point output"]');
await outBox.fill('200');
await outBox.press('Enter');
await page.waitForTimeout(200);
a = await clip(img.id);
ok(Math.abs(a.curves.master[1][1] - 200 / 255) < 0.002, 'typing 200 in Output sets the point');
const inBox = page.locator('input[aria-label="Point input"]');
await inBox.fill('100');
await inBox.press('Enter');
await page.waitForTimeout(200);
a = await clip(img.id);
ok(Math.abs(a.curves.master[1][0] - 100 / 255) < 0.002, 'typing 100 in Input moves it along');
await page.focus('.tone-point[data-point="1"]');
await page.keyboard.press('Delete');
await page.waitForTimeout(200);
a = await clip(img.id);
ok(!a.curves, 'Delete takes the point away, and a straight line leaves nothing stored');
await seek(TT);
now = await sample();
ok(diff(now.g128, base.g128) < 3, `the picture is back as it was (${fmt(now.g128)})`);

// Double-click removes a point.
b = await box();
[mx, my] = toPx(b, 0.3, 0.5);
await page.mouse.click(mx, my);
await page.waitForTimeout(200);
ok((await clip(img.id)).curves?.master?.length === 3, 'a click off the line adds a point where it lands');
await page.dblclick('.tone-point[data-point="1"]');
await page.waitForTimeout(200);
ok(!(await clip(img.id)).curves, 'double-clicking a point removes it');

// Shapes, and the red channel.
await page.click('.tone-shape[title="More contrast"]');
await seek(TT);
now = await sample();
ok(now.g64[0] < base.g64[0] - 8 && now.g192[0] > base.g192[0] + 8 && Math.abs(now.g128[0] - base.g128[0]) < 6, `More contrast darkens the darks and lifts the lights (${fmt(now.g64)}, ${fmt(now.g128)}, ${fmt(now.g192)})`);
await page.click('.curve-chan[title="Red"]');
ok(await page.locator('.tone-line').evaluate((el) => getComputedStyle(el).stroke) !== '', 'the Red curve is drawn in its own colour');
await page.click('.tone-shape[title="Negative"]');
a = await clip(img.id);
ok(a.curves.red && a.curves.master && !a.curves.green, 'a shape goes on the chosen curve only');
await seek(TT);
now = await sample();
const m = (v) => Math.round(v);
ok(now.red[0] < 70 && Math.abs(now.red[1] - base.red[1]) < 20, `the Red negative flips only red (red patch ${fmt(now.red)} from ${fmt(base.red)})`);
ok(now.blue[0] > 170, `so the blue patch gains red (${fmt(now.blue)})`);
await page.screenshot({ path: out + 'tc2-red.png' });

// Resets.
await page.click('[data-testid="curves-section"] button:has-text("Reset red")');
a = await clip(img.id);
ok(!a.curves.red && a.curves.master, 'Reset red clears only the red curve');
await undo();
await page.click('.insp-body button:has-text("Reset all curves")');
ok(!(await clip(img.id)).curves, 'Reset all curves clears them all');
await undo();
ok(Object.keys((await clip(img.id)).curves ?? {}).length === 2, 'one undo brings them back');
const plainReset = page.locator('.insp-body button').filter({ hasText: /^Reset$/ });
await plainReset.click();
ok(!(await clip(img.id)).curves, 'the Adjust Reset button clears curves too');
await undo();
await page.click('.insp-body .tr-actions button:has-text("Apply to all")');
p = await P();
ok(p.clips.filter(c => c.kind === 'video' || c.kind === 'image').every(c => c.curves?.red), 'Apply to all copies the curves');
await undo();

// Split keeps curves; an adjustment layer takes them.
await seek(img.start + 1);
await blur();
await page.keyboard.press('Control+b');
await page.waitForTimeout(300);
p = await P();
ok(p.clips.filter(c => c.kind === 'image').every(c => c.curves?.red), 'splitting keeps the curves on both pieces');
await undo();
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), img.id);
await page.click('.insp-body button:has-text("Reset all curves")');
await deselect();
await seek(TT);
await page.click('.asset-tab:has-text("Adjust")');
await page.click('button:has-text("Add adjustment layer")');
await page.waitForTimeout(300);
ok(await page.locator('[data-testid="curves-section"]').count() === 1, 'an adjustment layer has Curves too');
await page.click('.curve-chan[title="Blue"]');
await page.click('.tone-shape[title="Darken"]');
await seek(TT);
now = await sample();
ok(now.g128[2] < base.g128[2] - 15 && Math.abs(now.g128[0] - base.g128[0]) < 4, `the layer's blue curve darkens blue in everything below (${fmt(now.g128)})`);

ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
