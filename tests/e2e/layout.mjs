// Step 17 check: split screen layouts, picture in picture spots and shapes, and borders.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
const doExport = process.env.SKIP_EXPORT !== '1';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms = 200) => page.waitForTimeout(ms);
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(400); };
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(); };
const select = (ids) => page.evaluate((ids) => window.__clipora.editor.set({ selection: ids }), ids);
const rgbAt = (fx, fy, size = 0.02) => page.evaluate(({ fx, fy, size }) => {
  const cv = document.querySelector('.player-frame canvas');
  const s = Math.max(2, Math.floor(cv.height * size));
  const d = cv.getContext('2d').getImageData(Math.floor(cv.width * fx - s / 2), Math.floor(cv.height * fy - s / 2), s, s).data;
  const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; }
  return o.map((v) => v / (d.length / 4));
}, { fx, fy, size });
const fmt = (c) => c.map((v) => v.toFixed(0)).join(',');
// Which sample clip a colour comes from: green forest, blue ocean, red-purple sunset; black for the background.
const kind = ([r, g, b]) => (r + g + b < 45 ? 'black' : g > r + 10 && g > b + 5 ? 'forest' : b > r + 30 && b >= g ? 'ocean' : r > g + 10 ? 'sunset' : 'other');
const at = async (fx, fy, size) => kind(await rgbAt(fx, fy, size));
const setNum = async (label, v) => {
  const inp = page.locator(`.layout-panel input[aria-label="${label} value"]`);
  await inp.fill(String(v));
  await inp.press('Enter');
  await wait(300);
};

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
let p = await P();
const mainId = p.tracks.find((t) => t.kind === 'main').id;
const [ocean] = p.clips.filter((c) => c.trackId === mainId).sort((a, b) => a.start - b.start);
// Take the title away and use a black canvas so pictures and gaps can be told apart.
const text = p.clips.find((c) => c.kind === 'text');
await select([text.id]);
await blur(); await page.keyboard.press('Delete'); await wait();
await page.evaluate(() => {
  const s = window.__clipora.editor.get();
  window.__clipora.editor.set({ project: { ...s.project, background: { kind: 'color', color: '#000000', blur: 0 } } });
});
await select([]);
await seek(1.2);

// ---- the panel ----
const tab = page.locator('.asset-tab:has-text("Layout")');
ok(await tab.count() === 1, 'the left panel has a Layout tab');
const panelBox = await page.locator('.asset-tabs').boundingBox();
const first = await page.locator('.asset-tab').first().boundingBox();
const last = await page.locator('.asset-tab').last().boundingBox();
ok(first.x >= panelBox.x - 1 && last.x + last.width <= panelBox.x + panelBox.width + 1, 'all nine panel tabs fit without scrolling');
await tab.click();
await wait();
ok(await page.locator('.layout-tile').count() === 12, 'there are 12 split screen layouts');
ok(/Uses the 1 clip at the playhead/.test(await page.textContent('[data-testid="layout-hint"]')), 'the hint counts the one clip at the playhead');
ok(await at(0.5, 0.85) === 'ocean', 'before: the preview shows the ocean clip');
await page.screenshot({ path: out + 'l0-panel.png' });

// ---- picture in picture ----
const pipBtns = page.locator('.pip-media-btn');
ok(await pipBtns.count() === 3, 'with nothing selected, the three pictures can be added as picture in picture');
await page.click('.pip-media-btn[aria-label="Add Sunset sample as picture in picture"]');
await wait(400);
p = await P();
const sunset = p.clips.find((c) => c.name === 'Sunset sample' && c.trackId !== mainId);
ok(!!sunset && p.tracks.find((t) => t.id === sunset.trackId).kind === 'overlay' && Math.abs(sunset.start - 1.2) < 0.05, 'it lands on an overlay track at the playhead');
ok(sunset.pip?.spot === 'tr' && (await page.evaluate(() => window.__clipora.editor.get().selection)).includes(sunset.id), 'it starts top right and is selected');
await seek(1.2);
ok(await at(0.79, 0.36) === 'sunset' && await at(0.2, 0.85) === 'ocean', `the preview shows it top right over the main clip (${fmt(await rgbAt(0.79, 0.36))})`);
await page.click('.pip-spot[aria-label="Place bottom left"]');
await seek(1.2);
let c = await clip(sunset.id);
ok(c.pip.spot === 'bl' && c.transform.x.value < 0 && c.transform.y.value > 0, 'Place bottom left moves it');
ok(await at(0.21, 0.9) === 'sunset' && await at(0.79, 0.36) === 'ocean', 'the preview shows it bottom left');
const scaleM = c.transform.scale.value;
await page.click('.layout-panel .seg[aria-label="Size"] button:has-text("Small")');
c = await clip(sunset.id);
ok(c.pip.size === 's' && Math.abs(c.transform.scale.value / scaleM - 0.28 / 0.38) < 0.01 && c.pip.spot === 'bl', 'Small shrinks it and keeps the spot');
await page.click('.layout-panel .seg[aria-label="Shape"] button:has-text("Circle")');
await seek(1.2);
c = await clip(sunset.id);
ok(c.mask?.shape === 'circle' && c.crop?.ratio === '1:1', 'Circle crops it square and adds a circle mask');
// Small circle, bottom left: 537.6 px across, centre at (312, 768) on the 1920 x 1080 canvas.
const cx = 312 / 1920, cy = 768 / 1080;
ok(await at(cx, cy + 0.15) === 'sunset' && await at(cx - 0.12, cy - 0.21, 0.01) === 'ocean', 'the preview shows a round picture: inside is the clip, the corner shows what is under it');
await page.screenshot({ path: out + 'l1-pip-circle.png' });

// ---- border ----
ok(/selected clip/.test(await page.textContent('.layout-panel')), 'the border section works on the selected clip');
await setNum('Border width', 30);
c = await clip(sunset.id);
ok(c.border?.width === 30 && c.border.color === '#ffffff', 'Border width adds a white border');
await seek(1.2);
const ring = await rgbAt((312 - 268.8 - 15) / 1920, cy, 0.006);
ok(ring.every((v) => v > 200), `the border follows the circle in the preview (${fmt(ring)})`);
await page.click('.border-swatch[aria-label="Border color #ff4f73"]');
await seek(1.2);
const ringRed = await rgbAt((312 - 268.8 - 15) / 1920, cy, 0.006);
ok((await clip(sunset.id)).border.color === '#ff4f73' && ringRed[0] > 200 && ringRed[1] < 120, `a colour swatch recolours it (${fmt(ringRed)})`);
await page.click('.layout-panel button:has-text("Remove border")');
ok(!(await clip(sunset.id)).border, 'Remove border takes it off');
await page.click('.layout-panel .seg[aria-label="Shape"] button:has-text("Rectangle")');
c = await clip(sunset.id);
ok(!c.mask && !c.crop && c.pip.shape === 'rect', 'Rectangle takes the circle crop and mask back off');

// A second picture in picture, then all three into a split screen.
await select([]);
await wait();
await page.click('.pip-media-btn[aria-label="Add Forest sample as picture in picture"]');
await wait(400);
p = await P();
const forest = p.clips.find((x) => x.name === 'Forest sample' && x.trackId !== mainId);
ok(!!forest && forest.trackId !== sunset.trackId && forest.pip?.shape === 'rect', 'a second picture in picture goes on its own track');
await page.click('.pip-spot[aria-label="Place top right"]');
await select([]);
await seek(1.2);
ok(/Uses the 3 clips at the playhead/.test(await page.textContent('[data-testid="layout-hint"]')), 'the hint now counts three clips at the playhead');

// ---- split screen ----
await page.click('[data-layout="cols3"]');
await seek(1.2);
p = await P();
const group = p.clips.find((x) => x.id === ocean.id).layout?.group;
const cellOf = (id) => p.clips.find((x) => x.id === id).layout?.cell;
ok(!!group && cellOf(ocean.id) === 0 && cellOf(sunset.id) === 1 && cellOf(forest.id) === 2, 'Three columns puts the main clip first, then the overlays upward');
ok(!p.clips.find((x) => x.id === sunset.id).pip && !p.clips.find((x) => x.id === forest.id).pip, 'the picture-in-picture spots give way to the layout');
let cols = [await at(1 / 6, 0.85), await at(0.5, 0.85), await at(5 / 6, 0.85)];
ok(cols.join() === 'ocean,sunset,forest', 'the preview shows three columns: ' + cols.join(', '));
ok(await page.locator('[data-layout="cols3"][aria-pressed="true"]').count() === 1 && /Three columns · 3 clips/.test(await page.textContent('[data-testid="layout-active"]')), 'the panel shows the layout in use');
await page.screenshot({ path: out + 'l2-columns.png' });
const cornerBefore = await at(60 / 1920, 60 / 1080, 0.006);

await setNum('Spacing', 5);
await seek(1.2);
p = await P();
ok(p.clips.filter((x) => x.layout?.group === group).every((x) => Math.abs(x.layout.gap - 0.05) < 1e-6), 'Spacing changes every clip in the layout');
// Gaps of 54 px: at the left edge and between the first two columns.
ok(await at(27 / 1920, 0.5, 0.01) === 'black' && await at(649 / 1920, 0.5, 0.01) === 'black' && await at(1 / 6, 0.85) === 'ocean', 'the preview shows equal gaps with the background through them');
await setNum('Round corners', 40);
await seek(1.2);
p = await P();
ok(p.clips.filter((x) => x.layout?.group === group).every((x) => x.mask?.shape === 'rect' && Math.abs(x.mask.maskRound.value - 0.4) < 1e-6), 'Round corners gives each clip rounded corners');
ok(cornerBefore === 'ocean' && await at(60 / 1920, 60 / 1080, 0.006) === 'black' && await at(1 / 6, 0.5) === 'ocean', 'the preview shows the rounded corner');
await page.screenshot({ path: out + 'l3-gaps-round.png' });

await page.click('.layout-panel .seg[aria-label="Picture in each space"] button:has-text("Fit")');
await seek(1.2);
p = await P();
ok(p.clips.filter((x) => x.layout?.group === group).every((x) => x.layout.fit === 'fit' && !x.crop), 'Fit shows each whole picture');
ok(await at(1 / 6, 0.12) === 'black' && await at(1 / 6, 0.6) === 'ocean', 'the preview shows the picture letterboxed in its column');
await page.click('.layout-panel .seg[aria-label="Picture in each space"] button:has-text("Fill")');
await seek(1.2);
ok(await at(1 / 6, 0.15) === 'ocean', 'Fill crops it to fill the column again');

await page.click('.layout-panel button:has-text("Swap clips")');
await seek(1.2);
cols = [await at(1 / 6, 0.85), await at(0.5, 0.85), await at(5 / 6, 0.85)];
ok(cols.join() === 'forest,ocean,sunset', 'Swap clips moves each clip one space on: ' + cols.join(', '));
await undo();
await seek(1.2);
cols = [await at(1 / 6, 0.85), await at(0.5, 0.85), await at(5 / 6, 0.85)];
ok(cols.join() === 'ocean,sunset,forest', 'undo puts them back: ' + cols.join(', '));

// Border on the whole layout when nothing is selected.
await select([]);
await wait();
ok(/For every clip in this layout/.test(await page.textContent('.layout-panel')), 'with nothing selected, the border is for the whole layout');
await setNum('Border width', 10);
p = await P();
ok(p.clips.filter((x) => x.layout?.group === group).every((x) => x.border?.width === 10), 'every clip in the layout gets the border');

// A layout with more spaces than clips.
await page.click('[data-layout="grid4"]');
await seek(1.2);
p = await P();
const g4 = p.clips.find((x) => x.id === ocean.id).layout;
ok(g4?.id === 'grid4' && g4.group !== group && p.clips.filter((x) => x.layout?.group === g4.group).length === 3, 'Four squares replaces the old layout with the same three clips');
ok(await page.locator('text=3 of 4 spaces filled').count() === 1, 'a note says one space is empty');
ok(await at(0.25, 0.3) === 'ocean' && await at(0.75, 0.8) === 'black', 'the preview shows three squares and an empty one');

await page.click('.layout-panel button:has-text("Remove layout")');
await seek(1.2);
p = await P();
const o2 = p.clips.find((x) => x.id === ocean.id);
ok(!p.clips.some((x) => x.layout) && o2.transform.scale.value === 1 && o2.transform.x.value === 0 && !o2.crop && !o2.mask, 'Remove layout puts the clips back full frame');
ok(await at(0.5, 0.85) === 'forest', 'the top clip covers the frame again');

// The selected clips only.
await select([sunset.id, ocean.id]);
await wait();
ok(/Uses the 2 clips you selected/.test(await page.textContent('[data-testid="layout-hint"]')), 'with two clips selected, the layout uses those');
await page.click('[data-layout="rows2"]');
p = await P();
ok(p.clips.find((x) => x.id === ocean.id).layout?.cell === 0 && p.clips.find((x) => x.id === sunset.id).layout?.cell === 1 && !p.clips.find((x) => x.id === forest.id).layout, 'Top and bottom uses just the two selected clips');
await select([forest.id]);
await wait();
await page.click('.layout-panel .seg[aria-label="Size"] button:has-text("Small")');
await page.click('.pip-spot[aria-label="Place top left"]');
await select([]);
await seek(1.2);
ok(await at(0.85, 0.4) === 'ocean' && await at(0.85, 0.9) === 'sunset' && await at(0.16, 0.2) === 'forest', 'the preview shows top and bottom with a picture in picture over it');
await page.screenshot({ path: out + 'l4-rows-pip.png' });

if (doExport) {
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
  const px = await page.evaluate(async (pts) => {
    const v = document.querySelector('.modal video');
    if (!v.videoWidth) await new Promise((r) => v.addEventListener('loadeddata', r, { once: true }));
    v.currentTime = 1.2;
    await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
    const cv = document.createElement('canvas'); cv.width = v.videoWidth; cv.height = v.videoHeight;
    const g = cv.getContext('2d'); g.drawImage(v, 0, 0);
    window.__exportFrame = cv.toDataURL('image/png');
    return pts.map(([fx, fy]) => { const s = 10; const d = g.getImageData(cv.width * fx - s / 2, cv.height * fy - s / 2, s, s).data; const a = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { a[0] += d[i]; a[1] += d[i + 1]; a[2] += d[i + 2]; } return a.map((x) => x / (d.length / 4)); });
  }, [[0.85, 0.4], [0.85, 0.9], [0.16, 0.2]]);
  fs.writeFileSync(out + 'l5-export-frame.png', Buffer.from((await page.evaluate(() => window.__exportFrame)).split(',')[1], 'base64'));
  ok(px.map(kind).join() === 'ocean,sunset,forest', 'the export has the layout and the picture in picture: ' + px.map(kind).join(', '));
  await page.click('.modal button[aria-label="Close"]');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
