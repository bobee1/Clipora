// Step 66 check: linked clips. Text, overlays and sound move with the main-track clip they sit on.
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




const near = (a, b, e = 0.02) => Math.abs(a - b) <= e;
const mainId = (p) => p.tracks.find((t) => t.kind === 'main').id;
const mains = (p) => p.clips.filter((c) => c.trackId === mainId(p)).sort((a, b) => a.start - b.start);
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const sel = (ids) => page.evaluate((ids) => window.__clipora.editor.set({ selection: ids }), ids);
const key = async (k) => { await blur(); await page.keyboard.press(k); await wait(300); };
const btn = page.locator('button[aria-label="Link clips to the main track"]');

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
ok((await btn.count()) === 1, 'the timeline toolbar has a Link clips button');
ok((await btn.getAttribute('aria-pressed')) === 'false', 'linking starts off');
let p = await P();
const [m1, m2, m3] = mains(p);
ok(m1 && m2 && m3, `the sample has three main clips (${mains(p).length})`);

// A text half a second into the second main clip, and a sticker 1 s into the third.
await seek(m2.start + 0.5);
await page.evaluate(() => window.__clipora.editor.set({ assetTab: 'text', selection: [] }));
await wait(300);
await page.locator('.asset-content button.btn.primary:has-text("Add text")').click();
await wait(400);
p = await P();
const text = p.clips.filter((c) => c.kind === 'text').sort((a, b) => b.start - a.start).find((c) => near(c.start, m2.start + 0.5));
ok(!!text, 'a text is added on the second clip ' + JSON.stringify(p.clips.filter((c) => c.kind === 'text').map((c) => c.start)) + ' m2 ' + m2.start);
await sel([]);

// Off: deleting the first main clip leaves the text where it was.
await sel([m1.id]);
await key('Delete');
ok(near((await clip(text.id)).start, m2.start + 0.5), 'with linking off, the text stays put when a main clip is deleted');
await undo();
ok(near((await clip(m2.id)).start, m2.start), 'undo brings the clip back');

await btn.click();
await wait(300);
ok((await btn.getAttribute('aria-pressed')) === 'true' && (await P()).linkClips === true, 'the button turns linking on');

// Delete the first clip: the text moves with the second clip.
await sel([m1.id]);
await key('Delete');
p = await P();
const m2now = p.clips.find((c) => c.id === m2.id);
ok(near(m2now.start, 0), 'the second clip closes up to the start');
ok(near((await clip(text.id)).start, 0.5), `the text moves with it (${(await clip(text.id)).start.toFixed(2)} s)`);
await undo();
ok(near((await clip(text.id)).start, m2.start + 0.5) && (await clip(m1.id)), 'one undo step puts both back');

// Drag the second clip to the front: the text rides along during the drag and after it.
const sb = await page.locator('.tl-scroll').boundingBox();
const zoom = await page.evaluate(() => window.__clipora.editor.get().zoom);
const sl = await page.evaluate(() => document.querySelector('.tl-scroll').scrollLeft);
const xAt = (t) => sb.x + t * zoom - sl;
const b2 = await page.locator(`[data-clip="${m2.id}"]`).boundingBox();
await page.mouse.move(b2.x + 30, b2.y + b2.height / 2);
await page.mouse.down();
const target = xAt(0.05);
for (let i = 1; i <= 12; i++) await page.mouse.move(b2.x + 30 + ((target - (b2.x + 30)) * i) / 12, b2.y + b2.height / 2);
await wait(200);
const mid = await clip(text.id);
await page.mouse.up();
await wait(400);
p = await P();
const order = mains(p).map((c) => c.id);
ok(order[0] === m2.id, 'dragging the second clip to the front reorders the main track');
const m2s = p.clips.find((c) => c.id === m2.id).start;
ok(near((await clip(text.id)).start, m2s + 0.5), `the text follows it to ${(await clip(text.id)).start.toFixed(2)} s`);
ok(Math.abs(mid.start - (m2.start + 0.5)) > 0.2, `and already moved during the drag (${mid.start.toFixed(2)} s)`);
await undo();
ok(near((await clip(text.id)).start, m2.start + 0.5) && mains(await P())[0].id === m1.id, 'one undo step undoes the drag and the text');

// Trim the first clip shorter by dragging its right edge: the text moves left by as much.
const b1 = await page.locator(`[data-clip="${m1.id}"]`).boundingBox();
await sel([m1.id]);
await wait(200);
await page.mouse.move(b1.x + b1.width - 2, b1.y + 8);
await page.mouse.down();
for (let i = 1; i <= 8; i++) await page.mouse.move(b1.x + b1.width - 2 - zoom * i / 8, b1.y + 8);
await page.mouse.up();
await wait(400);
p = await P();
const cut = m1.duration - p.clips.find((c) => c.id === m1.id).duration;
ok(cut > 0.5, `dragging the first clip's right edge trims it (${cut.toFixed(2)} s shorter)`);
ok(near((await clip(text.id)).start, m2.start + 0.5 - cut, 0.03), 'the text moves left by the same amount');
await undo();

// A locked track keeps its clips.
const lockLabel = await page.locator(`[aria-label^="Lock "]`).evaluateAll((els, tid) => els.map((e) => e.getAttribute('aria-label')), text.trackId);
const textTrackIndex = (await P()).tracks.findIndex((t) => t.id === text.trackId);
await page.locator('.tl-head, .track-head').nth(textTrackIndex).locator('button[aria-label^="Lock "]').click().catch(async () => {
  await page.evaluate((tid) => { const ed = window.__clipora.editor; const p = structuredClone(ed.get().project); p.tracks.find((t) => t.id === tid).locked = true; ed.set({ project: p }); }, text.trackId);
});
await wait(200);
ok((await P()).tracks.find((t) => t.id === text.trackId).locked, 'the text track is locked');
await sel([m1.id]);
await key('Delete');
ok(near((await clip(text.id)).start, m2.start + 0.5), 'a clip on a locked track stays put');
await undo();
await page.evaluate((tid) => { const ed = window.__clipora.editor; const p = structuredClone(ed.get().project); p.tracks.find((t) => t.id === tid).locked = false; ed.set({ project: p }); }, text.trackId);

// The setting is saved with the project.
await page.screenshot({ path: out + 'linkage.png' });
await wait(1500);
await page.click('button[aria-label="Back to projects"]');
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(600);
const reopened = await P();
ok((await btn.getAttribute('aria-pressed')) === 'true', 'linking stays on when the project is opened again ' + JSON.stringify({ name: reopened.name, link: reopened.linkClips, n: reopened.clips.length }));
await btn.click();
await wait(200);
ok((await P()).linkClips === undefined, 'and can be turned off again');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
