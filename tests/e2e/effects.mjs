// Step 7 check: video effects on their own track, plus filter and adjustment layers.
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
page.on('console', m => { if (m.type() === 'error' || /unavailable|falls back/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ed = () => page.evaluate(() => { const s = window.__clipora.editor.get(); return { selection: s.selection, inspectorTab: s.inspectorTab }; });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(350); };
const deselect = () => page.evaluate(() => window.__clipora.editor.set({ selection: [], transitionSel: null }));
const setNum = async (label, v) => {
  const box = page.locator(`.insp-body input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await page.waitForTimeout(150);
};
/** Mean colourfulness and brightness of a region of a canvas. */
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
const tilePixels = (id) => page.evaluate((id) => {
  const cv = document.querySelector(`[data-effect="${id}"] canvas`);
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let s = 0; for (let i = 0; i < d.length; i += 97) s = (s * 31 + d[i]) % 1000003;
  let lu = 0; for (let i = 0; i < d.length; i += 4) lu += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  return { hash: s, luma: lu / (d.length / 4) };
}, id);
const layers = async (kind) => (await P()).clips.filter(c => c.kind === kind);

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const mainId = p.tracks.find(t => t.kind === 'main').id;
const [c1] = p.clips.filter(c => c.trackId === mainId).sort((a, b) => a.start - b.start);

// ---------- panel ----------
await page.click('.asset-tab:has-text("Effects")');
ok(await page.locator('.asset-content .soon, .asset-content:has-text("arrives in feature step")').count() === 0, 'the Effects panel is open for use');
const n = await page.locator('[data-effect]').count();
ok(n === 31, `the Effects panel lists the library (${n} effects)`);
await page.click('.chip:has-text("Split")');
ok(await page.locator('[data-effect]').count() === 3, 'the Split group narrows the list');
await page.click('.chip:has-text("All")');
await page.waitForTimeout(300);
const inv = await tilePixels('invert'), blur = await tilePixels('blur');
ok(Math.abs(inv.luma - blur.luma) > 25, `tiles show each effect on a sample photo (invert ${inv.luma.toFixed(0)}, blur ${blur.luma.toFixed(0)})`);
const g0 = await tilePixels('glitch');
await page.hover('[data-effect="glitch"]');
await page.waitForTimeout(700);
const g1 = await tilePixels('glitch');
ok(g0.hash !== g1.hash, 'hovering a tile plays the effect');
await page.mouse.move(5, 5);

// ---------- add at the playhead ----------
await deselect();
await seek(c1.start + 1);
const plain = await preview();
await page.click('[data-effect="invert"]');
await page.waitForTimeout(400);
p = await P();
let fx = p.clips.filter(c => c.kind === 'effect');
const fxTrack = fx[0] && p.tracks.find(t => t.id === fx[0].trackId);
ok(fx.length === 1 && fxTrack?.kind === 'effect', 'clicking an effect adds an effect clip on its own effect track');
ok(fx[0] && Math.abs(fx[0].start - (c1.start + 1)) < 0.05 && Math.abs(fx[0].duration - 3) < 1e-6 && fx[0].name === 'Invert', 'it starts at the playhead, lasts 3 seconds and is named after the effect');
ok(p.tracks.indexOf(fxTrack) < p.tracks.findIndex(t => t.kind === 'main'), 'the effect track sits above the main track');
let s = await ed();
ok(s.selection[0] === fx[0]?.id && await page.locator('.insp-tab.on:has-text("Effect")').count() === 1, 'the new effect is selected with its Effect tab open');
ok(await page.locator('.tl-head:has-text("Effect 1")').count() === 1, 'the track head reads Effect 1');
ok(await page.locator(`[data-clip="${fx[0].id}"].clip.effect`).count() === 1, 'the effect shows as its own clip on the timeline');
await seek(c1.start + 1.2);
const plain2 = await page.evaluate(() => 0);
void plain2;
const at60 = await preview();
const expect60 = plain.luma * 0.4 + (255 - plain.luma) * 0.6;
ok(Math.abs(at60.luma - expect60) < 25, `the preview is inverted at 60% strength (${at60.luma.toFixed(0)}, expected about ${expect60.toFixed(0)})`);
await setNum('Strength', 100);
ok((await layers('effect'))[0].effect.intensity === 1, 'Strength can be typed');
await seek(c1.start + 1.2);
const at100 = await preview();
ok(Math.abs(at100.luma - (255 - plain.luma)) < 30, `at full strength the picture is fully inverted (${at100.luma.toFixed(0)} vs ${(255 - plain.luma).toFixed(0)})`);
ok(await page.locator('.insp-body input[aria-label="Speed"]').count() === 0, 'an effect that holds still has no Speed slider');

// the frame outside the effect clip is untouched
await seek(c1.start + 0.3);
const before = await preview();
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
ok(Math.abs(before.luma - plain.luma) < 30, 'before the effect clip starts the picture is untouched');

// hiding the effect track turns it off
await seek(c1.start + 1.2);
await page.click('.tl-head:has-text("Effect 1") button[aria-label="Hide Effect 1"]');
await seek(c1.start + 1.2);
const hidden = await preview();
ok(Math.abs(hidden.luma - plain.luma) < 30, 'hiding the effect track turns the effect off');
await page.click('.tl-head:has-text("Effect 1") button[aria-label="Show Effect 1"]');

// change the effect
await page.click(`[data-clip="${fx[0].id}"]`, { position: { x: 20, y: 10 } });
await page.selectOption('.insp-body select[aria-label="Effect"]', 'glitch');
await page.waitForTimeout(200);
fx = await layers('effect');
ok(fx[0].effect.id === 'glitch' && fx[0].name === 'Glitch' && fx[0].effect.intensity === 1, 'the effect can be swapped, keeping its strength and taking the new name');
ok(await page.locator('.insp-body input[aria-label="Speed"]').count() === 1, 'a moving effect has a Speed slider');
await page.click('[data-effect="pixelate"]');
await page.waitForTimeout(200);
fx = await layers('effect');
ok(fx.length === 1 && fx[0].effect.id === 'pixelate', 'with an effect selected, clicking a tile swaps it instead of adding another');
await seek(c1.start + 1.5);
await page.waitForTimeout(200);
await page.screenshot({ path: out + 'e1-pixelate.png' });

// the effect clip is not picked on the canvas
const frame = await page.locator('.player-frame').boundingBox();
await page.mouse.click(frame.x + frame.width * 0.3, frame.y + frame.height * 0.7);
await page.waitForTimeout(200);
s = await ed();
ok(!s.selection.includes(fx[0].id), 'clicking the preview never picks the effect clip');

// drag onto the timeline
const before2 = (await layers('effect')).length;
const sc = await page.locator('.tl-scroll').boundingBox();
await page.locator('[data-effect="shake"]').dragTo(page.locator('.tl-scroll'), { targetPosition: { x: sc.width * 0.7, y: 40 } });
await page.waitForTimeout(300);
fx = await layers('effect');
ok(fx.length === before2 + 1 && fx.some(c => c.effect.id === 'shake'), 'dragging an effect onto the timeline adds it there');
const shake = fx.find(c => c.effect.id === 'shake');
// undo
await page.keyboard.press('Control+z');
await page.waitForTimeout(200);
ok(!(await layers('effect')).some(c => c.id === shake.id), 'undo takes the dragged effect back off');

// ---------- filter layer ----------
await deselect();
await seek(c1.start + 1);
await page.click('.asset-tab:has-text("Filters")');
await page.click('.look-tile[data-look="mono"]');
await page.waitForTimeout(300);
let fl = await layers('filter');
p = await P();
ok(fl.length === 1 && p.tracks.find(t => t.id === fl[0].trackId)?.kind === 'effect', 'with nothing selected, a filter goes on the timeline as a filter layer');
ok(!p.clips.some(c => c.kind !== 'filter' && c.filter?.id === 'mono'), 'no clip gets the filter itself');
ok(await page.locator('.insp-tab.on:has-text("Filter")').count() === 1 && await page.locator('.grade-name:has-text("Mono")').count() === 1, 'the layer is selected with its filter shown');
ok(await page.locator('.insp-body .field:has-text("Exposure")').count() === 0, 'a filter layer shows no Adjust sliders');
// the effect at c1.start+1..+4 is pixelate; check colour with the effect hidden
await page.click('.tl-head:has-text("Effect 1") button[aria-label="Hide Effect 1"]').catch(() => {});
await setNum('Intensity', 100);
await seek(c1.start + 1.5);
const mono = await preview();
ok(mono.chroma < 8, `the filter layer greys everything below it (colourfulness ${mono.chroma.toFixed(1)})`);
await page.click('.look-tile[data-look="vivid"]');
await page.waitForTimeout(200);
fl = await layers('filter');
ok(fl.length === 1 && fl[0].filter.id === 'vivid', 'with the layer selected, another filter changes it');
await page.click('.insp-body button:has-text("Delete layer")');
await page.waitForTimeout(200);
ok((await layers('filter')).length === 0, 'Delete layer removes it');
// drop a filter onto empty timeline
await page.locator('.look-tile[data-look="noir"]').dragTo(page.locator('.tl-scroll'), { targetPosition: { x: sc.width * 0.5, y: 40 } });
await page.waitForTimeout(300);
fl = await layers('filter');
ok(fl.length === 1 && fl[0].filter.id === 'noir', 'dropping a filter on empty timeline adds a filter layer');
await page.keyboard.press('Control+z');
await page.waitForTimeout(200);

// ---------- adjustment layer ----------
await deselect();
await page.click('.asset-tab:has-text("Adjust")');
await page.click('button:has-text("Add adjustment layer")');
await page.waitForTimeout(300);
let al = await layers('adjust');
ok(al.length === 1, 'Add adjustment layer puts one on the timeline');
ok(await page.locator('.insp-tab.on:has-text("Adjust")').count() === 1 && await page.locator('.insp-body h4:has-text("Filter")').count() === 0, 'its inspector shows the sliders without a filter section');
await seek(c1.start + 1.5);
const flat = await preview();
await setNum('Exposure', 70);
await seek(c1.start + 1.5);
const lit = await preview();
ok(lit.luma > flat.luma + 20, `the adjustment layer brightens everything below it (${lit.luma.toFixed(0)} vs ${flat.luma.toFixed(0)})`);
await deselect();
await page.click('.look-tile[data-look="quick-Warm"]');
await page.waitForTimeout(300);
al = await layers('adjust');
ok(al.length === 2 && al.some(c => Math.abs(c.adjust?.temperature?.value - 0.35) < 1e-6), 'a quick setting with nothing selected adds a layer with those values');
await page.screenshot({ path: out + 'e2-layers.png' });

// ---------- export ----------
if (doExport) {
  // Keep just a full-strength invert from 0.5 s to 3.5 s.
  await page.evaluate(() => {
    const ed = window.__clipora.editor;
    const ids = ed.get().project.clips.filter(c => ['effect', 'filter', 'adjust'].includes(c.kind)).map(c => c.id);
    ed.set({ selection: ids });
  });
  await page.keyboard.press('Delete');
  await page.evaluate((t) => window.__clipora.seek(t), 0.5);
  await deselect();
  await page.click('.asset-tab:has-text("Effects")');
  await page.click('[data-effect="invert"]');
  await page.waitForTimeout(200);
  await setNum('Strength', 100);
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  const t0 = Date.now();
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
  console.log('export', ((Date.now() - t0) / 1000).toFixed(1), 's:', await page.textContent('.modal .muted'));
  const frameLuma = (t) => page.evaluate(async (t) => {
    const v = document.querySelector('.modal video');
    if (!v.videoWidth) await new Promise(r => v.addEventListener('loadeddata', r, { once: true }));
    v.currentTime = t;
    await new Promise(r => v.addEventListener('seeked', r, { once: true }));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d'); g.drawImage(v, 0, 0);
    if (t > 1) window.__exportFrame = c.toDataURL('image/png');
    const d = g.getImageData(c.width * 0.25, c.height * 0.45, c.width * 0.5, c.height * 0.4).data;
    let lu = 0; for (let i = 0; i < d.length; i += 4) lu += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    return lu / (d.length / 4);
  }, t);
  const pre = await frameLuma(0.2);
  const inside = await frameLuma(1.5);
  const png = await page.evaluate(() => window.__exportFrame);
  fs.writeFileSync(out + 'e3-export-frame.png', Buffer.from(png.split(',')[1], 'base64'));
  await page.click('.modal button[aria-label="Close"]');
  await deselect();
  await seek(1.5);
  const live = await preview();
  ok(Math.abs(inside - live.luma) < 30 && Math.abs(inside - pre) > 30, `the export carries the effect (inside ${inside.toFixed(0)}, before ${pre.toFixed(0)}, preview ${live.luma.toFixed(0)})`);
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
