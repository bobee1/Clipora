// Step 6 check: filters and Adjust.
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
page.on('console', m => { if (m.type() === 'error' || /falls back/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ed = () => page.evaluate(() => { const s = window.__clipora.editor.get(); return { selection: s.selection, inspectorTab: s.inspectorTab }; });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(300); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const setNum = async (label, v) => {
  const box = page.locator(`.insp-body input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await page.waitForTimeout(150);
};
/** Mean colourfulness and brightness of the middle of a canvas. */
const stats = (sel) => page.evaluate((sel) => {
  const cv = document.querySelector(sel);
  const w = Math.floor(cv.width * 0.5), h = Math.floor(cv.height * 0.4);
  const d = cv.getContext('2d').getImageData(Math.floor(cv.width * 0.25), Math.floor(cv.height * 0.45), w, h).data;
  let ch = 0, lu = 0;
  for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2]; ch += Math.max(r, g, b) - Math.min(r, g, b); lu += 0.2126 * r + 0.7152 * g + 0.0722 * b; }
  const n = d.length / 4;
  return { chroma: ch / n, luma: lu / n };
}, sel);
const preview = () => stats('.player-frame canvas');

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const mainId = p.tracks.find(t => t.kind === 'main').id;
const mains = p.clips.filter(c => c.trackId === mainId).sort((a, b) => a.start - b.start);
const [c1, c2] = mains;
const text = p.clips.find(c => c.kind === 'text');

// panel
await page.click('.asset-tab:has-text("Filters")');
const tiles = await page.locator('.look-tile').count();
ok(tiles >= 37, `the Filters panel shows None and the library (${tiles} tiles)`);
await page.click('.chip:has-text("Mono")');
ok(await page.locator('.look-tile').count() === 6, 'the Mono group narrows the list');
const tileChroma = async (id) => page.evaluate((id) => {
  const cv = document.querySelector(`.look-tile[data-look="${id}"] canvas`);
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let ch = 0; for (let i = 0; i < d.length; i += 4) ch += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
  return ch / (d.length / 4);
}, id);
const monoC = await tileChroma('mono'), noneC = await tileChroma('none');
ok(monoC < 3 && noneC > 30, `tiles show each look on a sample photo (mono ${monoC.toFixed(1)}, none ${noneC.toFixed(1)})`);
await page.click('.chip:has-text("All")');

// apply to the selected clip
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), c1.id);
await seek(c1.start + 1);
let plain = await preview();
for (let i = 0; i < 20 && plain.chroma < 5; i++) { await page.waitForTimeout(150); plain = await preview(); }
await page.click('.look-tile[data-look="noir"]');
await page.waitForTimeout(300);
let a = await clip(c1.id);
ok(a.filter?.id === 'noir' && a.filter.intensity.value === 0.8, 'the filter goes on the selected clip at 80%');
let s = await ed();
ok(s.selection[0] === c1.id && await page.locator('.insp-tab.on:has-text("Adjust")').count() === 1, 'that clip is selected with its Adjust tab open');
ok(await page.locator('.grade-name:has-text("Noir")').count() === 1 && await page.locator('.look-tile.on[data-look="noir"]').count() === 1, 'the inspector and the panel show the filter');
await setNum('Intensity', 100);
a = await clip(c1.id);
ok(a.filter.intensity.value === 1, 'intensity can be typed');
await seek(c1.start + 1);
const noir = await preview();
await page.screenshot({ path: out + 'g1-noir.png' });
ok(noir.chroma < plain.chroma * 0.35, `the preview loses its colour under Noir (${noir.chroma.toFixed(1)} vs ${plain.chroma.toFixed(1)})`);
ok(await page.locator(`[data-clip="${c1.id}"] .clip-badge[aria-label="Has a filter"]`).count() === 1, 'the timeline clip shows it has a filter');

// intensity keyframe
await seek(c1.start + 0.5);
await page.click('.insp-body button[aria-label="Add a intensity keyframe here"]');
a = await clip(c1.id);
ok(a.filter.intensity.keys?.length === 1, 'intensity can be keyframed');
await page.keyboard.press('Control+z');
await page.waitForTimeout(100);

// adjust sliders
await setNum('Intensity', 0);
await seek(c1.start + 1);
const base = await preview();
await setNum('Exposure', 60);
a = await clip(c1.id);
ok(Math.abs(a.adjust?.exposure?.value - 0.6) < 1e-6, 'Exposure can be set');
await seek(c1.start + 1);
const bright = await preview();
ok(bright.luma > base.luma + 20, `raising exposure brightens the preview (${bright.luma.toFixed(0)} vs ${base.luma.toFixed(0)})`);
await setNum('Exposure', 0);
await setNum('Saturation', -100);
await seek(c1.start + 1);
const desat = await preview();
ok(desat.chroma < 4, `saturation at -100 gives a grey picture (${desat.chroma.toFixed(1)})`);
await setNum('Saturation', 0);
const redMinusBlue = () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(cv.width / 2, cv.height / 2, 1, 1).data;
  return d[0] - d[2];
});
await seek(c1.start + 1);
const cool = await redMinusBlue();
await setNum('Temperature', 80);
await seek(c1.start + 1);
const warm = await redMinusBlue();
ok(warm > cool + 25, `temperature warms the picture (red minus blue ${cool} to ${warm})`);
ok(await page.locator(`[data-clip="${c1.id}"] .clip-badge[aria-label="Has adjustments"]`).count() === 1, 'the timeline clip shows it is adjusted');
await page.locator('.insp-body button').filter({ hasText: /^Reset$/ }).first().click();
await page.waitForTimeout(100);
ok(!(await clip(c1.id)).adjust, 'Reset clears the sliders');

// quick presets and saved presets
await page.click('.asset-tab:has-text("Adjust")');
ok(await page.locator('.look-tile').count() >= 12, 'the Adjust panel offers quick settings');
await page.click('.look-tile[data-look="quick-Warm"]');
await page.waitForTimeout(150);
ok(Math.abs((await clip(c1.id)).adjust?.temperature?.value - 0.35) < 1e-6, 'a quick setting sets its sliders');
await setNum('Contrast', 20);
await page.click('.insp-body button:has-text("Save as preset")');
await page.waitForTimeout(150);
ok(await page.locator('.look-tile[data-look^="saved-"]').count() === 1, 'Save as preset adds it to My presets');
await page.click(`[data-clip="${c2.id}"]`, { position: { x: 30, y: 20 } });
await page.click('.look-tile[data-look^="saved-"]');
await page.waitForTimeout(150);
const b = await clip(c2.id);
ok(Math.abs(b.adjust?.temperature?.value - 0.35) < 1e-6 && Math.abs(b.adjust?.contrast?.value - 0.2) < 1e-6, 'a saved preset applies to another clip');
await page.hover('.look-tile-wrap:has(.look-tile[data-look^="saved-"])');
await page.click('.look-del');
await page.waitForTimeout(100);
ok(await page.locator('.look-tile[data-look^="saved-"]').count() === 0, 'a saved preset can be deleted');

// drag a filter onto a clip, apply to all, remove
await page.click('.asset-tab:has-text("Filters")');
await page.locator('.look-tile[data-look="vivid"]').dragTo(page.locator(`[data-clip="${c2.id}"]`), { targetPosition: { x: 60, y: 30 } });
await page.waitForTimeout(200);
ok((await clip(c2.id)).filter?.id === 'vivid', 'dragging a filter onto a clip applies it there');
await page.click('.insp-section:has(.grade-name) button:has-text("Apply to all")');
await page.waitForTimeout(150);
p = await P();
const graded = p.clips.filter(c => c.kind === 'video' || c.kind === 'image');
ok(graded.every(c => c.filter?.id === 'vivid'), 'Apply to all puts the filter on every video and photo clip');
ok(!p.clips.find(c => c.id === text.id).filter, 'text clips are left alone');
await page.click('.insp-section:has(.grade-name) button:has-text("Remove")');
await page.waitForTimeout(100);
ok(!(await clip(c2.id)).filter, 'Remove takes the filter off');
await page.keyboard.press('Control+z');
await page.waitForTimeout(100);
ok((await clip(c2.id)).filter?.id === 'vivid', 'undo puts it back');

// text clips have no Adjust tab
await page.click(`[data-clip="${text.id}"]`, { position: { x: 30, y: 15 } });
ok(await page.locator('.insp-tab:has-text("Adjust")').count() === 0, 'text clips have no Adjust tab');

if (doExport) {
  await page.click(`[data-clip="${c1.id}"]`, { position: { x: 30, y: 20 } });
  await page.click('.look-tile[data-look="mono"]');
  await setNum('Intensity', 100);
  await page.locator('.insp-body button').filter({ hasText: /^Reset$/ }).first().click();
  await page.click('.insp-section:not(.grade-section) button:has-text("Apply to all")');
  await page.click('.insp-section:has(.grade-name) button:has-text("Apply to all")');
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  const t0 = Date.now();
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
  console.log('export', ((Date.now() - t0) / 1000).toFixed(1), 's:', await page.textContent('.modal .muted'));
  const ex = await page.evaluate(async () => {
    const v = document.querySelector('.modal video');
    if (!v.videoWidth) await new Promise(r => v.addEventListener('loadeddata', r, { once: true }));
    v.currentTime = 1.5;
    await new Promise(r => v.addEventListener('seeked', r, { once: true }));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d'); g.drawImage(v, 0, 0);
    window.__exportFrame = c.toDataURL('image/png');
    const d = g.getImageData(c.width * 0.6, c.height * 0.5, c.width * 0.3, c.height * 0.3).data;
    let ch = 0; for (let i = 0; i < d.length; i += 4) ch += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
    return ch / (d.length / 4);
  });
  const png = await page.evaluate(() => window.__exportFrame);
  fs.writeFileSync(out + 'g2-export-frame.png', Buffer.from(png.split(',')[1], 'base64'));
  ok(ex < 8, `the export carries the filter (colourfulness ${ex.toFixed(1)})`);
  await page.click('.modal button[aria-label="Close"]');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
