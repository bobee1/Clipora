// Step 46 check: relight. A light set-up on a flat grey picture brightens and tints it near the light and darkens it
// away from it, matching the sum in the core package; the light can be dragged on the small map in the panel (one
// undo step), and its colour, brightness, size and darkening change the picture as expected. Light the person stays
// off until the clip has a person matte; after Remove background has run once on a photo, the light falls on the
// person more than on the wall behind. Export frames carry the light.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(new globalThis.URL(import.meta.url).pathname);
const personPng = fs.readFileSync(path.join(here, 'fixtures', 'person.png'));

// A flat grey 640 x 360 PNG.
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
const GREY = 128;
const greyPng = png(640, 360, [GREY, GREY, GREY]);

// The same sum as lightPixel in packages/core/src/relight.ts.
function lightPixel(rgb, u, v, aspect, L, onPerson = 1) {
  const dx = (u - L.x) * aspect, dy = v - L.y;
  const fall = Math.exp(-(dx * dx + dy * dy) / (L.size * L.size));
  const reach = fall * (L.person ? 0.3 + 0.7 * onPerson : 1);
  const dark = 1 - L.ambient * (1 - reach) * 0.75;
  return rgb.map((c, i) => { const lit = c * dark; return Math.max(0, Math.min(1, lit + lit * L.color[i] * L.strength * reach * 1.4 + L.color[i] * L.strength * reach * 0.06)); });
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(300); };
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const pixels = (t, pts) => page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 640, 360), [t, pts]);
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const setNum = async (label, v) => {
  const box = page.locator(`[data-testid=relight] input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await wait(200);
};
const importFile = async (name, mimeType, buffer) => {
  await page.click('.asset-tab:has-text("Media")').catch(() => {});
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
  await fc.setFiles({ name, mimeType, buffer });
  const add = page.locator(`button[aria-label="Add ${name.replace(/\.[^.]+$/, '')} to the timeline"]`);
  await add.waitFor({ state: 'attached', timeout: 30000 });
  await idle();
  await wait(400);
  return add;
};
const R = page.locator('[data-testid=relight]');
const near = (a, b, tol) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
const fmt = (c) => c.map((v) => Math.round(v)).join(',');

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await (await importFile('grey.png', 'image/png', greyPng)).evaluate((b) => b.click());
await wait(500);
const grey = (await P()).clips.find((c) => c.kind === 'image');
ok(!!grey, 'a flat grey picture fills the frame');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'retouch' }), grey.id);
await R.waitFor({ timeout: 10000 });
ok(await R.locator('button[aria-pressed=true]').textContent() === 'None', 'the Retouch tab has a Relight section, off');
const T = 1;
const PTS = [[0.88, 0.55], [0.05, 0.1], [0.5, 0.5]];
const plain = await pixels(T, PTS);
ok(plain.every((c) => near(c, [GREY, GREY, GREY], 2)), `without a light the picture is plain grey (${plain.map(fmt).join(' / ')})`);

// 1. A set-up.
await R.locator('[data-preset=golden]').click();
await wait(300);
let c = await clip(grey.id);
ok(c.relight?.preset === 'golden' && c.relight.x === 0.88, 'Golden hour puts a warm light on the right');
const L = () => ({ x: c.relight.x, y: c.relight.y, color: hex(c.relight.color), strength: c.relight.strength, size: c.relight.size, ambient: c.relight.ambient, person: false });
const expectAt = (pts) => pts.map(([u, v]) => lightPixel([GREY / 255, GREY / 255, GREY / 255], u, v, 16 / 9, L()).map((x) => x * 255));
let got = await pixels(T, PTS);
let want = expectAt(PTS);
ok(got.every((g, i) => near(g, want[i], 4)), `the picture matches the light's sum at three places (got ${got.map(fmt).join(' / ')}, want ${want.map(fmt).join(' / ')})`);
ok(got[0][0] > GREY + 60 && got[0][0] > got[0][2] + 40, 'near the light it is brighter and warm');
ok(got[1][0] < GREY - 15, 'far from it, darker');
await page.evaluate(() => window.__clipora.seek(1));
await wait(400);
await page.screenshot({ path: out + 'rl1-golden.png', clip: await page.locator('.player-frame').boundingBox() });
// The preview shows it too.
const prev = await page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const g = cv.getContext('2d');
  const at = (u, v) => Array.from(g.getImageData(Math.round(u * (cv.width - 1)), Math.round(v * (cv.height - 1)), 1, 1).data.slice(0, 3));
  return [at(0.88, 0.55), at(0.05, 0.1)];
});
ok(prev[0][0] > GREY + 50 && prev[1][0] < GREY - 10, `the preview shows the light (${prev.map(fmt).join(' / ')})`);

// 2. Drag the light on the map: one undo step.
const pad = page.locator('[data-testid=relight-pad]');
await pad.scrollIntoViewIfNeeded();
const box = await pad.boundingBox();
await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.3, { steps: 5 });
await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.25, { steps: 5 });
await page.mouse.up();
await wait(300);
c = await clip(grey.id);
ok(Math.abs(c.relight.x - 0.2) < 0.02 && Math.abs(c.relight.y - 0.25) < 0.02 && c.relight.preset === 'custom', `dragging on the map moves the light (${c.relight.x.toFixed(2)}, ${c.relight.y.toFixed(2)}), now a custom light`);
got = await pixels(T, [[0.2, 0.25], [0.88, 0.55]]);
ok(got[0][0] > GREY + 60 && got[1][0] < GREY - 5, `the bright spot moved with it (${got.map(fmt).join(' / ')})`);
await undo();
c = await clip(grey.id);
ok(c.relight.x === 0.88 && c.relight.preset === 'golden', 'one undo puts it back');
await pad.focus();
await page.keyboard.press('ArrowLeft');
await wait(200);
c = await clip(grey.id);
ok(Math.abs(c.relight.x - 0.86) < 1e-6, 'arrow keys nudge it');
await undo();

// 3. Colour, brightness, size, darkening.
await R.locator('input[type=color]').fill('#00ff00');
await wait(300);
c = await clip(grey.id);
got = await pixels(T, [[0.88, 0.55]]);
ok(c.relight.color === '#00ff00' && got[0][1] > got[0][0] + 50, `a green light makes the spot green (${fmt(got[0])})`);
await setNum('Brightness', 0);
await setNum('Darken the rest', 100);
c = await clip(grey.id);
got = await pixels(T, PTS);
want = expectAt(PTS);
ok(got.every((g, i) => near(g, want[i], 4)) && got[1][0] < 45, `with no brightness and full darkening the far corner goes dark (${got.map(fmt).join(' / ')})`);
await setNum('Brightness', 80);
await setNum('Darken the rest', 30);
await setNum('Light size', 20);
c = await clip(grey.id);
got = await pixels(T, [[0.88, 0.55], [0.7, 0.55]]);
want = expectAt([[0.88, 0.55], [0.7, 0.55]]);
ok(c.relight.size === 0.2 && near(got[0], want[0], 4) && near(got[1], want[1], 4) && got[1][1] < got[0][1] - 60, `a small light falls off quickly (${got.map(fmt).join(' / ')})`);

// 4. Light the person: off without a matte.
const sw = R.locator('button[role=switch][aria-label="Light the person"]');
ok(await sw.isDisabled(), 'Light the person waits for a person matte');
ok(/Remove background/.test(await R.locator('[data-testid=relight-person-hint]').textContent()), 'and says how to get one');

// 5. Remove the light; undo.
await R.locator('button:has-text("Remove")').first().click();
await wait(200);
ok(!(await clip(grey.id)).relight, 'Remove takes the light off');
got = await pixels(T, PTS);
ok(got.every((g) => near(g, [GREY, GREY, GREY], 2)), 'and the picture is plain again');
await undo();
ok(!!(await clip(grey.id)).relight, 'undo brings it back');

// 6. On a photo with a person matte.
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  pr.clips = pr.clips.filter((x) => x.id !== id);
  e.set({ project: pr, selection: [] });
}, grey.id);
await (await importFile('person.png', 'image/png', personPng)).evaluate((b) => b.click());
await wait(500);
const photo = (await P()).clips.find((x) => x.kind === 'image');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'cutout' }), photo.id);
await wait(300);
await page.locator('.insp-body button[aria-label="Remove background"]').click();
await page.waitForFunction(() => window.__clipora.cutout.get().phase === 'idle', null, { timeout: 240000 });
await wait(500);
await page.locator('.insp-body button[aria-label="Remove background"]').click();
await wait(300);
ok(!(await clip(photo.id)).cutout, 'Remove background ran once and is off again');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'retouch' }), photo.id);
await wait(300);
await R.locator('[data-preset=spot]').click();
await wait(300);
ok(!(await sw.isDisabled()), 'now Light the person can be turned on');
// The square photo sits in the middle of the 16:9 frame; a point on it as shares of the frame.
const onPic = ([ix, iy]) => [0.5 + (ix - 0.5) * (9 / 16), iy];
// Light between her face and the wall: face at (0.44, 0.25), wall at (0.62, 0.08) of the photo.
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  const c = pr.clips.find((x) => x.id === id);
  Object.assign(c.relight, { x: 0.53, y: 0.17, size: 0.35, ambient: 0.4, strength: 0.9 });
  e.set({ project: pr });
}, photo.id);
await wait(300);
const P2 = [onPic([0.44, 0.25]), onPic([0.62, 0.08])];
const raw = await page.evaluate(([id, P2]) => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  delete pr.clips.find((x) => x.id === id).relight;
  window.__keep = e.get().project;
  e.set({ project: pr });
  return window.__clipora.stillPixels(1, P2, 640, 360);
}, [photo.id, P2]);
await page.evaluate(() => window.__clipora.editor.set({ project: window.__keep }));
await wait(200);
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const all = await pixels(T, P2);
await sw.click();
await wait(300);
ok((await clip(photo.id)).relight.person === true, 'Light the person turns on');
const person = await pixels(T, P2);
const gain = (a, i) => lum(a[i]) / Math.max(1, lum(raw[i]));
console.log(`  face: ${gain(all, 0).toFixed(2)}x lit everywhere, ${gain(person, 0).toFixed(2)}x on the person; wall: ${gain(all, 1).toFixed(2)}x, ${gain(person, 1).toFixed(2)}x`);
ok(gain(person, 0) > 1.15, 'her face is lit');
ok(gain(person, 1) < gain(all, 1) - 0.15, 'the wall behind her gets less light than before');
ok(gain(person, 0) - gain(person, 1) > gain(all, 0) - gain(all, 1) + 0.1, 'so the light falls on her more than on the wall');
await page.evaluate(() => window.__clipora.seek(1));
await wait(400);
await page.screenshot({ path: out + 'rl2-person.png', clip: await page.locator('.player-frame').boundingBox() });
await page.screenshot({ path: out + 'rl3-panel.png' });

ok(errs.length === 0, 'no errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
