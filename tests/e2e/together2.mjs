// Step 116 check: the features of steps 112 to 115 used together, as someone would. On one photo: background blur,
// the Figure body look and a glitch with a zoom on the beat; over it, words that bounce and change colour on the
// beat. Exported, saved as a project file and opened in a fresh browser exactly as it was, with no finding again.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(fileURLToPath(import.meta.url));
const PHOTO = path.join(here, 'fixtures', 'person.png');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errs = [];
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
async function fresh() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
  return { ctx, page };
}
const P = (page) => page.evaluate(() => window.__clipora.editor.get().project);
const idle = (page) => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const jobsIdle = (page) => page.waitForFunction(() => window.__clipora.cutout.get().phase === 'idle' && window.__clipora.faces.get().phase === 'idle', null, { timeout: 240000 });
const wait = (page, ms) => page.waitForTimeout(ms);
const setNum = async (page, label, v) => {
  const box = page.locator(`.insp-body input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await wait(page, 400);
};
const slide = async (page, label, v) => {
  await page.locator(`input[aria-label="${label}"]`).evaluate((el, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, v);
  await wait(page, 250);
};
const TIMES = [0.3, 1.02, 1.45, 2.2];
const PTS = [];
for (let y = 0; y < 9; y++) for (let x = 0; x < 16; x++) PTS.push([(x + 0.5) / 16, (y + 0.5) / 9]);
const stills = async (page) => { const r = []; for (const t of TIMES) r.push(await page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 320, 180), [t, PTS])); return r; };
const md = (a, b) => a.reduce((s, p, i) => s + Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]) + Math.abs(p[2] - b[i][2]), 0) / (a.length * 3);
const big = (a, b) => Math.max(...a.flat(2).map((v, i) => Math.abs(v - b.flat(2)[i])));

// ---------- make it ----------
const A = await fresh();
let page = A.page;
await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(page, 500);
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles(PHOTO);
const add = page.locator('button[aria-label="Add person to the timeline"]');
await add.waitFor({ state: 'attached', timeout: 30000 });
await idle(page);
await add.evaluate((b) => b.click());
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 1, null, { timeout: 10000 });
await page.evaluate(() => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  p.clips[0].start = 0; p.clips[0].duration = 5;
  e.set({ project: p, selection: [p.clips[0].id], inspectorTab: 'cutout' });
});
await wait(page, 400);
const id = (await P(page)).clips[0].id;
const plain = await stills(page);

// Background blur, then the Figure look, each finding what it needs on the device.
await setNum(page, 'Background blur', 60);
await jobsIdle(page);
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'retouch' }), id);
await wait(page, 300);
await page.click('.retouch-looks[aria-label="Retouch looks"] button:has-text("Figure")');
await wait(page, 500);
await jobsIdle(page);
// A zoom and a glitch on the beat.
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'anim' }), id);
await page.waitForSelector('[data-testid="beat-hits"]');
await slide(page, 'Beat glitch', 100);
await page.click('[data-testid="beat-hits-apply"]');
await wait(page, 300);
// Words over it that bounce and change colour.
await page.evaluate(() => window.__clipora.seek(0));
await page.click('.asset-tab:has-text("Text")');
await page.click('.asset-content .btn.primary:has-text("Add text")');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 2, null, { timeout: 10000 });
const tid = await page.evaluate(() => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  const t = p.clips.find((c) => c.kind === 'text');
  t.start = 0; t.duration = 5;
  t.text = { ...t.text, content: 'ON THE BEAT', size: 110, color: '#ffffff' };
  e.set({ project: p, selection: [t.id], inspectorTab: 'anim' });
  return t.id;
});
await page.waitForSelector('[data-testid="beat-hits"]');
await slide(page, 'Beat bounce', 80);
await page.click('[aria-label="Colour on each beat"] button[data-colors="warm"]');
await page.click('[data-testid="beat-hits-apply"]');
await wait(page, 400);
let p = await P(page);
let c = p.clips.find((x) => x.id === id), t = p.clips.find((x) => x.id === tid);
ok(c.backgroundBlur === 60 && c.retouch?.waist === 40 && c.beatHits?.glitch === 100 && c.beatHits.zoom === 60, 'one photo carries a background blur, the Figure look and a glitch with a zoom on the beat');
ok(t.beatHits?.bounce === 80 && t.beatHits.colors?.length === 4 && t.beatHits.hits.length === 9, 'and the words over it bounce and change colour on the same 9 beats');
const body = await page.evaluate((m) => window.__clipora.bodyPoints(m), c.mediaId);
ok(!!body && body.shoulderLeft[2] > 0.5, 'her body was found for the Figure look');
const before = await stills(page);
ok(md(before[2], plain[2]) > 3, `between beats the picture shows the blur, the body look and the words (${md(before[2], plain[2]).toFixed(1)} from the plain photo)`);
ok(md(before[1], before[2]) > 3, `on the beat it zooms, glitches and the words change (${md(before[1], before[2]).toFixed(1)} apart)`);

// ---------- export ----------
await page.evaluate(() => document.activeElement?.blur());
await page.click('button:has-text("Export")');
await page.waitForSelector('.modal .export-grid');
await page.waitForFunction(() => document.querySelectorAll('.modal .seg[aria-label="Codec"] button').length === 4, null, { timeout: 15000 });
await wait(page, 1500);
await page.click('.modal .seg[aria-label="Codec"] button:text-is("H.264")');
await page.click('.modal .seg[aria-label="Resolution"] button:text-is("480p")');
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.export-files li', { timeout: 400000 });
await wait(page, 500);
const back = await page.evaluate(async () => {
  const v = document.querySelector('.modal video.export-preview, .modal video');
  const b = await (await fetch(v.src)).blob();
  const r = window.__clipora.debug.readMedia;
  return { hit: await r(b, 1.02), calm: await r(b, 1.45) };
}).catch((e) => ({ error: String(e) }));
ok(!back.error && back.hit.frames === 150, `the export holds all 150 frames (${back.hit?.frames ?? back.error})`);
if (!back.error) {
  const gd = md(back.hit.grid, back.calm.grid);
  ok(gd > 3, `its frame on the beat differs from the one between beats, as in the preview (${gd.toFixed(1)} apart)`);
}
await page.click('.modal button[aria-label="Close"]');

// ---------- save, open in a fresh browser ----------
await wait(page, 1500);
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button[aria-label="Save project file"]')]);
const file = out + 'together2.clipora';
await dl.saveAs(file);
ok(fs.statSync(file).size > 100000, `the project file is saved (${(fs.statSync(file).size / 1e6).toFixed(1)} MB)`);
await A.ctx.close();

const B = await fresh();
page = B.page;
await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 20000 });
const [fc2] = await Promise.all([page.waitForEvent('filechooser'), page.click('.side-card:has-text("Open a project file")')]);
await fc2.setFiles(file);
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 60000 });
await idle(page);
await wait(page, 2500);
p = await P(page);
c = p.clips.find((x) => x.kind === 'image');
t = p.clips.find((x) => x.kind === 'text');
ok(c?.backgroundBlur === 60 && c.retouch?.waist === 40 && c.beatHits?.glitch === 100 && t?.beatHits?.colors?.length === 4, 'it opens with the blur, the body look, the glitch and the words on the beat');
const found = await page.evaluate((m) => window.__clipora.bodyPoints(m), c.mediaId);
ok(!!found && Math.abs(found.shoulderLeft[0] - body.shoulderLeft[0]) < 1e-4, 'the body found before comes with the file');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'retouch' }), c.id);
await wait(page, 1200);
const busy = await page.evaluate(() => window.__clipora.faces.get().phase !== 'idle' || window.__clipora.cutout.get().phase !== 'idle');
ok(!busy, 'so nothing is looked for again');
const after = await stills(page);
ok(big(after, before) <= 3, `every sampled frame looks the same (largest difference ${big(after, before)})`);

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
