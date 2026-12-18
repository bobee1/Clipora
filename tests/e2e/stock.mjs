// Step 62 check: the Media library of moving backgrounds, overlays and elements made on the device.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(250); };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(500); };
// Every 6th pixel of the preview, as [r, g, b].
const grab = () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const o = [];
  for (let y = 3; y < cv.height - 3; y += 6) for (let x = 3; x < cv.width - 3; x += 6) { const i = (y * cv.width + x) * 4; o.push([d[i], d[i + 1], d[i + 2]]); }
  return o;
});
const meanOf = (px) => px.reduce((s, p) => s + (p[0] + p[1] + p[2]) / 3, 0) / px.length;
const waitAdded = (name, n) => page.waitForFunction(({ name, n }) => window.__clipora.editor.get().project.clips.filter((c) => c.name === name).length >= n, { name, n }, { timeout: 120000 });

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(600);
await page.click('.asset-tab:has-text("Media")');
const navs = await page.$$eval('.asset-nav button', (b) => b.map((x) => x.textContent.trim()));
ok(navs.join('|') === 'Your files|Library|Solid color|Record|Auto edit|Shorts', `the Media panel has a Library section (${navs.join(', ')})`);
await page.click('.asset-nav button:has-text("Library")');
const lib = page.locator('[data-testid=stock-library]');
await lib.waitFor();
const cards = lib.locator('[data-stock]');
ok((await cards.count()) === 16, `16 clips (${await cards.count()})`);
const chips = await lib.locator('.chips .chip').allInnerTexts();
ok(chips.join('|') === 'All|Backgrounds|Overlays|Elements', `kind chips: ${chips.join(', ')}`);
await lib.locator('.chip:has-text("Overlays")').click();
ok((await cards.count()) === 7 && (await lib.locator('.stock-badge').count()) === 7, 'Overlays shows 7, each marked with how it mixes in');
await lib.locator('.chip:has-text("Elements")').click();
ok((await cards.count()) === 1 && (await cards.first().getAttribute('data-stock')) === 'countdown', 'Elements shows the countdown');
await lib.locator('input[aria-label="Search the library"]').fill('retro');
const found = (await cards.evaluateAll((els) => els.map((e) => e.getAttribute('data-stock')))).sort().join(',');
ok(found === 'film-grain,neon-grid,vhs', `searching "retro" finds ${found}`);
await lib.locator('input[aria-label="Search the library"]').fill('zzz');
ok((await cards.count()) === 0 && /Nothing in the library matches/.test(await lib.innerText()), 'a search with no match says so');
await lib.locator('input[aria-label="Search the library"]').fill('');
await lib.locator('.chip:has-text("All")').click();
await wait(300);
await lib.screenshot({ path: out + 'stock-library.png' });

// ---------- every clip draws something, moves, and the looping ones loop ----------
const ids = await cards.evaluateAll((els) => els.map((e) => e.getAttribute('data-stock')));
const defs = await page.evaluate(() => window.__clipora.stockDefs());
const flat = [], still = [], jumps = [], same = [];
for (const id of ids) {
  const f = await page.evaluate((id) => window.__clipora.stockFrame(id, 1.3), id);
  if (f.spread < 4) flat.push(`${id} ${f.spread.toFixed(1)}`);
  const mv = await page.evaluate((id) => window.__clipora.stockDiff(id, 1, 1.4), id);
  if (mv < 0.4) still.push(`${id} ${mv.toFixed(2)}`);
  const d = defs.find((x) => x.id === id);
  if (d.seamless) {
    const end = await page.evaluate(({ id, T }) => window.__clipora.stockDiff(id, 0, T), { id, T: d.duration });
    const mid = await page.evaluate(({ id, T }) => window.__clipora.stockDiff(id, 0, T / 2 + 0.37), { id, T: d.duration });
    if (end > 0.3) jumps.push(`${id} ${end.toFixed(2)}`);
    if (mid < 0.5) same.push(`${id} ${mid.toFixed(2)}`);
  }
}
ok(flat.length === 0, `every clip draws a picture with detail ${flat.join('; ')}`);
ok(still.length === 0, `every clip moves ${still.join('; ')}`);
ok(jumps.length === 0, `the ${defs.filter((d) => d.seamless).length} looping clips end exactly where they begin ${jumps.join('; ')}`);
ok(same.length === 0, `and are not standing still in between ${same.join('; ')}`);
const grain = [await page.evaluate(() => window.__clipora.stockFrame('film-grain', 2)), await page.evaluate(() => window.__clipora.stockFrame('vhs', 2))];
ok(grain.every((g) => g.mean > 95 && g.mean < 140), `Old film and VHS sit around mid grey, so the Overlay mix leaves the picture as it is (${grain.map((g) => g.mean.toFixed(0)).join(', ')})`);
const dark = await Promise.all(['snow', 'rain', 'sparkles'].map((id) => page.evaluate((id) => window.__clipora.stockFrame(id, 2), id)));
ok(dark.every((g) => g.mean < 60), `Snow, Rain and Sparkles are on black, so Screen adds only the light (${dark.map((g) => g.mean.toFixed(0)).join(', ')})`);
const cd = await page.evaluate(() => [window.__clipora.stockDiff('countdown', 0.5, 0.52), window.__clipora.stockDiff('countdown', 0.5, 1.5)]);
ok(cd[1] > cd[0] * 2, `the countdown changes its number each second (${cd.map((x) => x.toFixed(2)).join(' vs ')})`);

// The small preview plays while the pointer is over it.
const pv = lib.locator('[data-stock="starfield"] canvas');
const px = () => pv.evaluate((c) => Array.from(c.getContext('2d').getImageData(0, 0, c.width, c.height).data.filter((_, i) => i % 16 === 0)));
const still0 = await px();
await wait(300);
ok((await px()).every((v, i) => v === still0[i]), 'the preview is still when the pointer is away');
await pv.hover();
await wait(150);
const a1 = await px();
await wait(300);
const a2 = await px();
ok(a1.some((v, i) => v !== a2[i]), 'and plays when the pointer is over it');
await page.mouse.move(5, 5);

// ---------- adding a background ----------
await seek(2);
const mainId = (await P()).tracks.find((t) => t.kind === 'main').id;
const media0 = await page.evaluate(() => window.__clipora.mediaCount());
const t0 = Date.now();
await lib.locator('[data-stock="aurora"] button[aria-label="Add Aurora"]').click();
await page.waitForFunction(() => Object.keys(window.__clipora.stockState().making).length > 0 || window.__clipora.editor.get().project.clips.some((c) => c.name === 'Aurora'), null, { timeout: 10000 });
const sawMaking = await lib.locator('[data-stock="aurora"] .stock-making').isVisible().catch(() => false);
await waitAdded('Aurora', 1);
const makeMs = Date.now() - t0;
let p = await P();
const au = p.clips.find((c) => c.name === 'Aurora');
const auMedia = await page.evaluate((id) => window.__clipora.mediaAsset(id), au.mediaId);
ok(au.kind === 'video' && au.trackId === mainId, 'Add puts a background on the main track as a video clip');
ok(Math.abs(au.duration - 8) < 0.05 && auMedia.stock === 'aurora' && auMedia.derived === true, `it is 8 s long, made from the library (${au.duration.toFixed(2)} s, ${auMedia.width}x${auMedia.height})`);
ok(auMedia.width === 1280 && auMedia.height === 720, 'made at 1280x720');
ok(makeMs < 60000, `made in ${(makeMs / 1000).toFixed(1)} s${sawMaking ? ', with its progress shown on the card' : ''}`);
ok((await page.evaluate(() => window.__clipora.editor.get().selection))[0] === au.id, 'and it is selected');
ok((await page.evaluate(() => window.__clipora.mediaCount())) === media0 + 1, 'one new file is kept for it');
const listed = await page.evaluate(() => [...document.querySelectorAll('.asset-nav button')].map((b) => b.textContent));
void listed;

// What plays is the drawing: the preview at 1.3 s into the clip looks like the clip drawn at 1.3 s.
// A clip made just now can take a moment to open in the preview, so allow it a few seconds to show.
await seek(au.start + 1.3);
let shown = meanOf(await grab());
for (let i = 0; i < 16 && shown < 20; i++) { await wait(500); shown = meanOf(await grab()); }
const drawn = (await page.evaluate(() => window.__clipora.stockFrame('aurora', 1.3))).mean;
ok(Math.abs(shown - drawn) < 12, `the preview shows Aurora (brightness ${shown.toFixed(0)} against ${drawn.toFixed(0)} drawn)`);
await page.locator('.player-frame').screenshot({ path: out + 'stock-aurora.png' });

// ---------- adding an overlay ----------
await seek(1);
await lib.locator('[data-stock="snow"] button[aria-label="Add Snow"]').click();
await waitAdded('Snow', 1);
p = await P();
const sn = p.clips.find((c) => c.name === 'Snow');
const snTrack = p.tracks.find((t) => t.id === sn.trackId);
ok(snTrack.kind === 'overlay', 'Add puts an overlay on a track above the video');
ok(sn.blend === 'screen' && Math.abs(sn.start - 1) < 0.02, `mixed in with Screen, at the playhead (${sn.blend}, ${sn.start.toFixed(2)} s)`);
// With Screen, the video shows through and only gets lighter where the snow is.
await seek(3.2);
const withSnow = await grab();
await page.evaluate((id) => { const e = window.__clipora.editor; window.__keep = e.get().project; const q = structuredClone(window.__keep); q.clips.find((c) => c.id === id).transform.opacity = { value: 0 }; e.set({ project: q }); }, sn.id);
await seek(3.2);
const without = await grab();
await page.evaluate(() => window.__clipora.editor.set({ project: window.__keep }));
let darker = 0, lighter = 0;
for (let i = 0; i < withSnow.length; i++) {
  const a = (withSnow[i][0] + withSnow[i][1] + withSnow[i][2]) / 3, b = (without[i][0] + without[i][1] + without[i][2]) / 3;
  if (a < b - 6) darker++;
  if (a > b + 25) lighter++;
}
ok(darker / withSnow.length < 0.01, `the video still shows through everywhere (${(100 * darker / withSnow.length).toFixed(1)}% of points darker)`);
ok(lighter > 15, `and the flakes light it up (${lighter} points)`);
await page.locator('.player-frame').screenshot({ path: out + 'stock-snow.png' });

// Double-clicking adds the countdown to the main track; adding Aurora again reuses its file.
await seek(0);
await lib.locator('[data-stock="countdown"]').dblclick();
await waitAdded('Countdown', 1);
p = await P();
const cdc = p.clips.find((c) => c.name === 'Countdown');
ok(cdc.trackId === mainId && Math.abs(cdc.duration - 3) < 0.05, 'double-clicking the countdown puts a 3 s clip on the main track');
const media1 = await page.evaluate(() => window.__clipora.mediaCount());
await seek(20);
await lib.locator('[data-stock="aurora"] button[aria-label="Add Aurora"]').click();
await waitAdded('Aurora', 2);
ok((await page.evaluate(() => window.__clipora.mediaCount())) === media1, 'adding Aurora again uses the same file');
await undo();
ok((await P()).clips.filter((c) => c.name === 'Aurora').length === 1, 'undo takes the second one away');

// Library files stay out of Your files, and are kept in the browser for next time.
await page.click('.asset-nav button:has-text("Your files")');
await wait(200);
const yours = await page.locator('.media-grid').innerText();
ok(!/Aurora|Snow|Countdown/.test(yours), 'library clips are not listed in Your files');
const kept = await page.evaluate(async () => (await (await caches.open('clipora-stock-v1')).keys()).map((r) => new URL(r.url).pathname).sort());
ok(['aurora', 'countdown', 'snow'].every((id) => kept.includes('/clipora-stock/' + id)), `made clips are kept for next time (${kept.join(', ')})`);
// Made again from the cache, a clip is quick.
const quick = await page.evaluate(async () => { const t = performance.now(); await window.__clipora.stockFile('snow'); return performance.now() - t; });
ok(quick < 1500, `a kept clip comes back at once (${quick.toFixed(0)} ms)`);

ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
