// Step 5 check: transitions between clips.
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
page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ed = () => page.evaluate(() => { const s = window.__clipora.editor.get(); return { selection: s.selection, transitionSel: s.transitionSel, playing: s.playing, assetTab: s.assetTab }; });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(250); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const setNum = async (label, v) => {
  const box = page.locator(`input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await page.waitForTimeout(120);
};
const stopPlay = () => page.evaluate(() => { const a = window.__clipora; if (a.editor.get().playing) document.querySelector('button[aria-label="Pause"]')?.click(); });
/** Share of near-black pixels in the preview. */
const darkShare = () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] < 14 && d[i + 1] < 14 && d[i + 2] < 14) n++;
  return n / (d.length / 4);
});

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const mainId = p.tracks.find(t => t.kind === 'main').id;
const mains = p.clips.filter(c => c.trackId === mainId).sort((a, b) => a.start - b.start);
const cuts = [];
for (let i = 0; i + 1 < mains.length; i++) if (Math.abs(mains[i + 1].start - (mains[i].start + mains[i].duration)) < 1e-3) cuts.push({ a: mains[i], b: mains[i + 1], t: mains[i].start + mains[i].duration });
const zoom = await page.evaluate(() => window.__clipora.editor.get().zoom);
ok(cuts.length >= 1, `the sample has cuts on the main track (${cuts.length})`);
ok(await page.locator('.cut-mark').count() === cuts.length, 'each cut has a button on the timeline');
const first = cuts[0];

// panel
await page.click('.asset-tab:has-text("Transitions")');
const tiles = await page.locator('.tr-tile').count();
ok(tiles >= 21, `the Transitions panel shows the library (${tiles} tiles)`);
const painted = await page.evaluate(() => [...document.querySelectorAll('.tr-tile canvas')].every((cv) => {
  const d = cv.getContext('2d').getImageData(cv.width / 2 - 2, cv.height / 2 - 2, 4, 4).data;
  return d[3] > 0;
}));
ok(painted, 'every tile shows a still of its transition');
const before = await page.evaluate(() => document.querySelector('.tr-tile[data-transition="wipe-left"] canvas').toDataURL());
await page.hover('.tr-tile[data-transition="wipe-left"]');
await page.waitForTimeout(500);
const during = await page.evaluate(() => document.querySelector('.tr-tile[data-transition="wipe-left"] canvas').toDataURL());
ok(before !== during, 'hovering a tile plays it');
await page.mouse.move(5, 5);

// select a cut
await page.click(`.cut-mark[data-cut="${first.a.id}"]`);
let s = await ed();
ok(s.transitionSel === first.a.id && s.selection.length === 0, 'clicking a cut selects it');
ok(await page.locator('.insp-tab:has-text("Transition")').count() === 1 && await page.locator('.tr-section h4:has-text("No transition")').count() === 1, 'the inspector shows the empty cut');

// apply (playback is noted the moment it starts: headless Chromium can stall the short preview soon after)
await page.evaluate(() => {
  window.__sawPlay = false;
  const ed = window.__clipora.editor;
  const off = ed.subscribe(() => { if (ed.get().playing) { window.__sawPlay = true; off(); } });
});
await page.click('.tr-tile[data-transition="mix"]');
await page.waitForTimeout(150);
let a = await clip(first.a.id);
ok(a.transition?.id === 'mix' && a.transition.duration === 0.5, 'picking Mix puts a half-second transition on the cut');
ok(await page.evaluate(() => window.__sawPlay), 'picking a transition plays it');
ok(await page.locator('.tr-section h4:has-text("Mix")').count() === 1 && await page.locator('.tr-tile.on[data-transition="mix"]').count() === 1, 'the inspector and the panel show the choice');
let span = await page.locator('.tr-span').first().boundingBox();
ok(span && Math.abs(span.width - 0.5 * zoom) < 3, 'the timeline shades how long the transition runs');
ok(await page.locator(`.cut-mark.has[data-cut="${first.a.id}"]`).count() === 1, 'the cut button shows it has a transition');
await page.waitForTimeout(1300);
ok(!(await ed()).playing, 'the preview stops after the transition');

// the picture during the transition
await page.click('.tr-tile[data-transition="black"]');
await page.waitForTimeout(100);
await stopPlay();
await setNum('Duration', 1);
a = await clip(first.a.id);
ok(a.transition.id === 'black' && a.transition.duration === 1, 'changing the style keeps the cut and the length can be typed');
await seek(first.t - 0.8);
const darkBefore = await darkShare();
await seek(first.t);
const darkMid = await darkShare();
await page.screenshot({ path: out + 't1-black-mid.png' });
ok(darkMid > 0.6 && darkMid > darkBefore + 0.3, `fade to black is dark at the cut (${darkMid.toFixed(2)} vs ${darkBefore.toFixed(2)} before)`);

await page.click('.tr-tile[data-transition="wipe-right"]');
await page.waitForTimeout(100);
await stopPlay();
await seek(first.t);
await page.screenshot({ path: out + 't2-wipe-mid.png' });
await seek(first.t - 0.6);
await page.screenshot({ path: out + 't3-before.png' });

// the longest it can be
await setNum('Duration', 99);
a = await clip(first.a.id);
const maxD = Math.min(3, first.a.duration, first.b.duration);
ok(Math.abs(a.transition.duration - maxD) < 1e-6, `the length stops at what fits (${a.transition.duration}s)`);
await setNum('Duration', 0.8);

// apply to all
await page.click('.tr-section button:has-text("Apply to all")');
await page.waitForTimeout(150);
p = await P();
const allSet = cuts.every(c => { const x = p.clips.find(y => y.id === c.a.id); return x.transition?.id === 'wipe-right' && x.transition.duration === 0.8; });
ok(allSet, 'Apply to all puts the same transition on every cut');
ok(await page.locator('.tr-span').count() === cuts.length, 'every cut is shaded');

// delete key, undo
await page.click(`.cut-mark[data-cut="${first.a.id}"]`);
await page.keyboard.press('Delete');
await page.waitForTimeout(120);
ok(!(await clip(first.a.id)).transition, 'Delete removes the selected transition');
ok((await ed()).transitionSel === first.a.id, 'the cut stays selected after removing its transition');
await page.keyboard.press('Control+z');
await page.waitForTimeout(120);
ok((await clip(first.a.id)).transition?.id === 'wipe-right', 'undo brings it back');
await page.click('.tr-section button:has-text("Remove")');
await page.waitForTimeout(120);
ok(!(await clip(first.a.id)).transition, 'Remove takes it off');

// drag a tile onto a cut
await page.locator('.tr-tile[data-transition="circle"]').dragTo(page.locator(`.cut-mark[data-cut="${first.a.id}"]`));
await page.waitForTimeout(200);
a = await clip(first.a.id);
ok(a.transition?.id === 'circle', 'dragging a tile onto a cut adds it there');
await stopPlay();

// split keeps the transition on its cut
await page.click(`[data-clip="${first.a.id}"]`, { position: { x: 20, y: 20 } });
s = await ed();
ok(s.transitionSel === null && s.selection[0] === first.a.id, 'clicking a clip leaves the cut');
await seek(first.a.start + first.a.duration / 2);
await page.keyboard.press('Control+b');
await page.waitForTimeout(150);
p = await P();
const right = p.clips.filter(c => c.trackId === mainId).find(c => Math.abs(c.start + c.duration - first.t) < 1e-3);
ok(right && right.id !== first.a.id && right.transition?.id === 'circle' && !(await clip(first.a.id)).transition, 'splitting a clip keeps the transition on the cut after it');
await page.keyboard.press('Control+z');
await page.waitForTimeout(150);

// no cut to use
const allIds = (await P()).clips.filter(c => c.trackId === mainId).map(c => c.id);
await page.evaluate(() => window.__clipora.editor.set({ selection: [], transitionSel: null }));
const noCuts = await page.evaluate((mainId) => {
  const { editor } = window.__clipora;
  const p = structuredClone(editor.get().project);
  const ms = p.clips.filter(c => c.trackId === mainId).sort((a, b) => a.start - b.start);
  p.clips = p.clips.filter(c => c.trackId !== mainId || c.id === ms[0].id);
  return p;
}, mainId);
const saved = await P();
await page.evaluate((p) => window.__clipora.editor.set({ project: p }), noCuts);
await page.click('.tr-tile[data-transition="mix"]');
await page.waitForTimeout(150);
ok(await page.locator('.toast:has-text("two clips")').count() === 1, 'with no cut a note explains what to do');
await page.evaluate((p) => window.__clipora.editor.set({ project: p }), saved);
await page.waitForTimeout(150);

if (doExport) {
  await page.click(`.cut-mark[data-cut="${first.a.id}"]`);
  await page.click('.tr-tile[data-transition="push-left"]');
  await page.click('.tr-section button:has-text("Apply to all")');
  await stopPlay();
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  const t0 = Date.now();
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
  const info = await page.textContent('.modal .muted');
  console.log('export', ((Date.now() - t0) / 1000).toFixed(1), 's:', info);
  const dur = await page.evaluate(async () => { const v = document.querySelector('.modal video'); if (!isFinite(v.duration) || !v.duration) await new Promise(r => v.addEventListener('loadedmetadata', r, { once: true })); return v.duration; });
  const want = await page.evaluate(() => { const p = window.__clipora.editor.get().project; return Math.max(...p.clips.map(c => c.start + c.duration)); });
  ok(Math.abs(dur - want) < 0.3, `the export with transitions keeps the project length (${dur.toFixed(2)}s of ${want.toFixed(2)}s)`);
  await page.click('.modal button[aria-label="Close"]');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
