// Step 31 check: LUTs. Import a .cube file, pick it, set its intensity, and use it on clips and layers.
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
await chooser.setFiles({ name: 'luts.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
const addBtn = page.locator('button[aria-label="Add luts to the timeline"]');
await addBtn.waitFor({ state: 'attached', timeout: 20000 });
const tb = await page.locator(`[data-clip="${text.id}"]`).boundingBox();
const sb = await page.locator('.tl-scroll').boundingBox();
const px = (tb.width / text.duration);
await addBtn.locator('..').dragTo(page.locator('.tl-scroll'), { targetPosition: { x: tb.x - sb.x + (T - text.start) * px + 2, y: tb.y - sb.y + tb.height / 2 } });
await page.waitForTimeout(400);
p = await P();
const img = p.clips.find(c => c.kind === 'image');
ok(!!img && img.trackId !== mainId, 'the test picture sits on an overlay track');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), img.id);
const TT = img.start + 0.5;
await seek(TT);
const base = await sample();
ok(Math.abs(base.g128[0] - 128) < 3 && Math.abs(base.g64[0] - 64) < 3, `the preview shows the greys (${fmt(base.g64)} ${fmt(base.g128)} ${fmt(base.g192)})`);


// .cube files written here: a warm look, a negative, a big 65-step table, a 1D table and a broken one.
const cube = (size, fn, title = '') => {
  const l = [title ? `TITLE "${title}"` : '', '# test table', `LUT_3D_SIZE ${size}`];
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) l.push(fn(r / (size - 1), g / (size - 1), b / (size - 1)).map(v => v.toFixed(5)).join(' '));
  return l.filter(Boolean).join('\n') + '\n';
};
const warmFn = (r, g, b) => [Math.min(1, r * 1.25), g, b * 0.6];
const files = {
  warm: cube(9, warmFn, 'Warm test'),
  neg: cube(5, (r, g, b) => [1 - r, 1 - g, 1 - b]),
  big: cube(65, warmFn),
  oneD: 'LUT_1D_SIZE 4\n0 0 0\n0.3 0.3 0.3\n0.6 0.6 0.6\n1 1 1\n',
  broken: 'LUT_3D_SIZE 2\n0 0 0\n1 1 1\n',
};
const importCube = async (name, text) => {
  const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid="lut-section"] button:has-text("Import LUT")')]);
  await ch.setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
  await page.waitForTimeout(500);
};

await page.click('.insp-tab:has-text("Adjust")');
await page.waitForTimeout(200);
const sec = page.locator('[data-testid="lut-section"]');
ok(await sec.count() === 1, 'the Adjust tab has a LUT section');
const heads = await sec.evaluate((el) => [...el.parentElement.querySelectorAll(':scope > .grade-section > h4')].map((h) => h.textContent));
ok(heads.indexOf('LUT') === heads.indexOf('Colour wheels') + 1, `it comes right after Colour wheels (${heads.join(', ')})`);
ok(await page.locator('select[aria-label="LUT"]').inputValue() === '' && await page.locator('input[aria-label="LUT intensity"]').count() === 0, 'it starts on None, with no intensity slider');
await sec.scrollIntoViewIfNeeded();

// Files that aren't 3D LUTs say why and change nothing.
await importCube('flat.cube', files.oneD);
ok(await page.locator('.toast:has-text("1D LUT")').count() >= 1 && !(await P()).luts, 'a 1D table is turned away with the reason');
await importCube('broken.cube', files.broken);
ok(await page.locator('.toast:has-text("8 colour lines")').count() >= 1 && !(await P()).luts, 'a table with missing lines is turned away with the reason');
await importCube('photo.png', files.warm);
ok(await page.locator('.toast:has-text("Pick a .cube")').count() >= 1 && !(await P()).luts, 'a file that is not .cube is turned away');

// The warm look.
await importCube('Warm Sunset.cube', files.warm);
p = await P();
let a = await clip(img.id);
ok(p.luts?.length === 1 && p.luts[0].name === 'Warm Sunset' && p.luts[0].size === 9, `the table is stored in the project under the file's name (${p.luts?.map(l => l.name + ' ' + l.size)})`);
ok(a.lut?.id === p.luts[0].id && a.lut.intensity === 1, 'and goes on the clip at full strength');
ok(await page.locator('.toast:has-text("Warm Sunset is on the clip")').count() >= 1, 'a note says it is on');
ok(await page.locator('select[aria-label="LUT"] option:checked').textContent() === 'Warm Sunset', 'the picker shows it');
await seek(TT);
let now = await sample();
const expG = (v) => [Math.min(255, v * 1.25), v, v * 0.6];
ok(diff(now.g128, expG(128)) < 6 && diff(now.g192, expG(192)) < 6, `greys turn warm as the table says (${fmt(now.g128)} want ${fmt(expG(128))}; ${fmt(now.g192)})`);
ok(now.blue[2] < base.blue[2] * 0.7 && now.red[0] >= base.red[0], `blue drops and red holds (${fmt(now.blue)}, ${fmt(now.red)})`);
await page.screenshot({ path: out + 'lut1-warm.png' });

// Intensity.
const slider = page.locator('input[aria-label="LUT intensity value"]');
ok(await slider.inputValue() === '100', 'the intensity box shows 100');
await slider.fill('50');
await slider.press('Enter');
await page.waitForTimeout(200);
a = await clip(img.id);
ok(Math.abs(a.lut.intensity - 0.5) < 1e-6, 'typing 50 sets half strength');
await seek(TT);
now = await sample();
const half = expG(128).map((v) => (v + 128) / 2);
ok(diff(now.g128, half) < 6, `half strength sits halfway (${fmt(now.g128)} want ${fmt(half)})`);
await undo();
ok((await clip(img.id)).lut.intensity === 1, 'one undo puts it back to full');
await redo();

// A second LUT, and picking between them.
await importCube('negative.cube', files.neg);
p = await P();
a = await clip(img.id);
ok(p.luts.length === 2 && a.lut.id === p.luts[1].id, 'a second import adds a second table and puts it on');
ok(a.lut.intensity === 1, 'a new table starts at full strength');
await seek(TT);
now = await sample();
ok(diff(now.g64, [191, 191, 191]) < 6 && diff(now.red, base.red.map(v => 255 - v)) < 8, `the negative flips the colours (${fmt(now.g64)}, ${fmt(now.red)})`);
await page.selectOption('select[aria-label="LUT"]', { label: 'Warm Sunset' });
await page.waitForTimeout(200);
ok((await clip(img.id)).lut.id === p.luts[0].id, 'picking Warm Sunset in the list swaps it back');
await seek(TT);
now = await sample();
ok(diff(now.g128, expG(128)) < 6, `and the picture is warm again (${fmt(now.g128)})`);
await importCube('Warm copy.cube', files.warm);
ok((await P()).luts.length === 2, 'importing the same table again reuses the stored one');

// A big table is stored smaller and still looks the same.
await importCube('big.cube', files.big);
p = await P();
const big = p.luts.find((l) => l.name === 'big');
ok(big?.size === 33, `a 65-step table is kept at 33 steps (${big?.size})`);
await seek(TT);
now = await sample();
ok(diff(now.g128, expG(128)) < 6, `and gives the same warm look (${fmt(now.g128)})`);
await page.selectOption('select[aria-label="LUT"]', { label: 'Warm Sunset' });

// Order: the LUT comes after the Adjust sliders and before curves.
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  pr.clips.find((c) => c.id === id).adjust = { exposure: { value: 1 } };
  e.set({ project: pr });
}, img.id);
await seek(TT);
const dark = await sample();
ok(dark.g128[2] < dark.g128[1] * 0.72, `the LUT tints what Adjust made brighter, so it comes after it (${fmt(dark.g128)})`);
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  delete pr.clips.find((c) => c.id === id).adjust;
  e.set({ project: pr });
}, img.id);

// Reset, Remove, Apply to all, split.
await page.locator('.insp-body button').filter({ hasText: /^Reset$/ }).click();
ok(!(await clip(img.id)).lut, 'the Adjust Reset button takes the LUT off');
await undo();
ok((await clip(img.id)).lut, 'undo puts it back');
await page.click('[data-testid="lut-section"] button:has-text("Remove")');
a = await clip(img.id);
ok(!a.lut && (await P()).luts.length === 3, 'Remove takes it off the clip and keeps it in the project');
ok(await page.locator('input[aria-label="LUT intensity"]').count() === 0, 'and the intensity slider goes away');
await undo();
await page.click('.insp-body .tr-actions button:has-text("Apply to all")');
p = await P();
ok(p.clips.filter(c => c.kind === 'video' || c.kind === 'image').every(c => c.lut?.id === p.luts[0].id), 'Apply to all copies the LUT to every clip');
await undo();
await seek(img.start + 1);
await blur();
await page.keyboard.press('Control+b');
await page.waitForTimeout(300);
p = await P();
ok(p.clips.filter(c => c.kind === 'image').length === 2 && p.clips.filter(c => c.kind === 'image').every(c => c.lut), 'splitting keeps the LUT on both pieces');
await undo();

// Kept after a reload.
const pid = (await P()).id;
await page.waitForTimeout(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
p = await P();
ok(p.luts?.length === 3 && (await clip(img.id))?.lut?.id === p.luts[0].id, 'the tables and the clip\'s LUT are kept after a reload');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), img.id);
await seek(TT);
now = await sample();
ok(diff(now.g128, expG(128)) < 6, `and the warm look still shows (${fmt(now.g128)})`);

// An adjustment layer takes a LUT over everything below it.
await page.click('.insp-tab:has-text("Adjust")');
await page.click('[data-testid="lut-section"] button:has-text("Remove")');
await deselect();
await seek(TT);
await page.click('.asset-tab:has-text("Adjust")');
await page.click('button:has-text("Add adjustment layer")');
await page.waitForTimeout(300);
ok(await page.locator('[data-testid="lut-section"]').count() === 1, 'an adjustment layer has a LUT section too');
await page.selectOption('select[aria-label="LUT"]', { label: 'negative' });
await page.waitForTimeout(200);
await seek(TT);
now = await sample();
ok(diff(now.g192, [63, 63, 63]) < 8, `the layer's negative flips everything below (${fmt(now.g192)})`);

// Deleting a table takes it off every clip.
const layer = (await P()).clips.find((c) => c.kind === 'adjust');
await page.click('[data-testid="lut-section"] button:has-text("Delete from project")');
p = await P();
ok(p.luts.length === 2 && !p.clips.find((c) => c.id === layer.id).lut, 'Delete from project removes the table and takes it off the layer');
ok(await page.locator('.toast:has-text("off 1 clip")').count() >= 1, 'a note says how many clips lost it');
await undo();
ok((await P()).luts.length === 3, 'one undo brings it back');

ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
