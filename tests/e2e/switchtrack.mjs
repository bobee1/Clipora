// Step 92 check: switching a clip between the main track and an overlay. Red, green and blue photos sit end to end
// on the main track. Move to an overlay (clip menu) lifts green onto an overlay track at the same time, keeping its
// keyframes and filter, and the main track closes the gap, so green shows over blue in the export. Alt+O puts it back
// into the main track; the Basic tab's button lifts it again; two clips switch at once; undo works; a text clip and
// a locked main track don't offer it.
import zlib from 'zlib';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';

function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb, y * (w * 3 + 1) + 1 + x * 3);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const blur = () => page.evaluate(() => document.activeElement?.blur());
const toastText = async () => (await page.locator('.toast').last().innerText().catch(() => '')).trim();
const select = async (ids) => { await page.evaluate((ids) => window.__clipora.editor.set({ selection: ids }), ids); await wait(250); };
const mainId = async () => (await P()).tracks.find((t) => t.kind === 'main').id;
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const colourAt = async (t) => {
  const [px] = await page.evaluate((t) => window.__clipora.stillPixels(t, [[0.5, 0.5]], 320, 180), t);
  return px[0] > 150 && px[1] < 90 ? 'red' : px[1] > 150 && px[0] < 90 ? 'green' : px[2] > 150 && px[0] < 90 ? 'blue' : px.join(',');
};
const menuItems = async (id) => {
  await page.click(`[data-clip="${id}"]`, { button: 'right', position: { x: 20, y: 14 } });
  await wait(200);
  const items = await page.locator('[role=menuitem]').allInnerTexts();
  return items.map((s) => s.trim());
};

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await page.click('.asset-tab:has-text("Media")');
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles([
  { name: 'red.png', mimeType: 'image/png', buffer: png(320, 180, [220, 30, 30]) },
  { name: 'green.png', mimeType: 'image/png', buffer: png(320, 180, [30, 200, 40]) },
  { name: 'blue.png', mimeType: 'image/png', buffer: png(320, 180, [30, 40, 220]) },
]);
for (const n of ['red', 'green', 'blue']) await page.locator(`button[aria-label="Add ${n} to the timeline"]`).waitFor({ state: 'attached', timeout: 30000 });
await idle();
for (const n of ['red', 'green', 'blue']) {
  await page.evaluate(() => window.__clipora.seek(1e6));
  await page.locator(`button[aria-label="Add ${n} to the timeline"]`).evaluate((b) => b.click());
  await wait(400);
}
await page.evaluate(() => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  const order = ['red', 'green', 'blue'];
  for (const [i, n] of order.entries()) Object.assign(p.clips.find((c) => c.name === n), { start: i * 3, duration: 3 });
  const g = p.clips.find((c) => c.name === 'green');
  g.transform.scale = { value: 1, keys: [{ t: 0, v: 1, ease: 'linear' }, { t: 2, v: 1.2, ease: 'linear' }] };
  g.filter = { id: 'vivid', intensity: { value: 0.5 } };
  g.transition = { id: 'mix', duration: 0.5 };
  e.set({ project: p });
});
await wait(400);
const byName = async (n) => (await P()).clips.find((c) => c.name === n);
const R = await byName('red'), G = await byName('green'), B = await byName('blue');
const M = await mainId();
ok([R, G, B].every((c) => c.trackId === M) && G.start === 3 && B.start === 6, 'red, green and blue are end to end on the main track');
ok((await colourAt(4)) === 'green' && (await colourAt(7)) === 'blue', 'green plays at 4 s, blue at 7 s');

// 1. The clip menu lifts green to an overlay.
let items = await menuItems(G.id);
ok(items.some((s) => s.startsWith('Move to an overlay')), `the clip menu offers Move to an overlay (${items.find((s) => s.startsWith('Move'))})`);
await page.click('[role=menuitem]:has-text("Move to an overlay")');
await wait(400);
let g = await clip(G.id);
let b = await clip(B.id);
const p1 = await P();
ok(g.trackId !== M && p1.tracks.find((t) => t.id === g.trackId)?.kind === 'overlay' && g.start === 3 && g.duration === 3, `green is on an overlay track at the same time (${g.start} s)`);
ok(g.transform.scale.keys?.length === 2 && g.filter?.id === 'vivid' && !g.transition, 'it keeps its keyframes and filter; the transition after it is taken off, as transitions play only on the main track');
ok(b.start === 3, `the main track closes the gap: blue now starts at ${b.start} s`);
ok((await colourAt(4)) === 'green' && (await colourAt(2)) === 'red', 'the export shows green over blue at 4 s');
ok((await toastText()).includes('1 clip moved to an overlay'), `a note says so (${await toastText()})`);

// 2. Alt+O puts it back into the main track, at the place nearest its middle.
await select([G.id]);
await blur();
await page.keyboard.press('Alt+o');
await wait(400);
g = await clip(G.id);
const mainOrder = (await P()).clips.filter((c) => c.trackId === M).sort((a, b) => a.start - b.start).map((c) => c.name);
ok(g.trackId === M && (await P()).tracks.filter((t) => t.kind === 'overlay').length === 0, 'Alt+O puts it back into the main track, and the empty overlay track goes');
ok(mainOrder.length === 3 && mainOrder[0] === 'red', `the main track holds all three (${mainOrder.join(', ')})`);
ok((await toastText()).includes('moved into the main track'), 'and says so');

// 3. The Basic tab's button.
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'basic' }), G.id);
await wait(400);
const btn = page.locator('.insp-body .frame-tool[aria-label="Move to an overlay"]');
ok((await btn.count()) === 1, 'the Basic tab has an Overlay button for a main-track clip');
await btn.click();
await wait(400);
ok((await clip(G.id)).trackId !== M && (await page.locator('.insp-body .frame-tool[aria-label="Move to the main track"]').count()) === 1, 'it lifts the clip, and the button turns into Main track');

// 4. Undo.
await blur();
await page.keyboard.press('Control+z');
await wait(400);
ok((await clip(G.id)).trackId === M, 'undo puts it back');

// 5. Two clips at once.
const mainNow = (await P()).clips.filter((c) => c.trackId === M).sort((a, b) => a.start - b.start);
await select([mainNow[0].id, mainNow[1].id]);
await blur();
await page.keyboard.press('Alt+o');
await wait(400);
const left = (await P()).clips.filter((c) => c.trackId === M);
ok(left.length === 1 && left[0].start === 0, `two selected clips lift together, leaving one clip on the main track (${left.length})`);
ok((await toastText()).includes('2 clips moved to an overlay'), 'and the note counts them');
await blur();
await page.keyboard.press('Control+z');
await wait(400);

// 6. Not for text, nor with the main track locked.
await page.click('.asset-tab:has-text("Text")');
await page.locator('.asset-content .btn.primary:has-text("Add text")').click();
await wait(400);
const text = (await P()).clips.find((c) => c.kind === 'text');
items = await menuItems(text.id);
ok(!items.some((s) => s.startsWith('Move to')), 'a text clip is not offered the switch');
await page.keyboard.press('Escape');
await wait(200);
await page.evaluate(() => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  p.tracks.find((t) => t.kind === 'main').locked = true;
  e.set({ project: p });
});
await wait(300);
items = await menuItems(G.id);
ok(!items.some((s) => s.startsWith('Move to')), 'nor a clip on a locked main track');
await page.keyboard.press('Escape');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
