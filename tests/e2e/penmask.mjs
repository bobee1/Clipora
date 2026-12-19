// Step 85 check: drawing your own mask. On a white photo, the Pen mask is picked and three corners are clicked on
// the preview, then the first corner again: the export keeps the white triangle and leaves the rest black. Dragging
// a corner reshapes it, a midpoint adds a corner and a double-click takes one out. Smooth bows the sides, Invert
// keeps the outside, Feather softens the edge and Mask X moves it. Draw again, Enter, Escape, undo, the preview and
// a reload work.
import zlib from 'zlib';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';

function png(w, h, fn) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(fn(x, y), y * (w * 3 + 1) + 1 + x * 3);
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
const white = png(640, 360, () => [255, 255, 255]);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(400); };
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
/** Brightness (0 to 255) of export pixels at frame shares. */
const lum = async (pts) => (await page.evaluate((pts) => window.__clipora.stillPixels(1, pts, 640, 360), pts)).map((p) => Math.round((p[0] + p[1] + p[2]) / 3));
const one = async (x, y) => (await lum([[x, y]]))[0];
const frame = async () => page.locator('.player-frame').boundingBox();
const clickAt = async (fx, fy, opts) => { const b = await frame(); await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy, opts); await wait(120); };
const setNum = async (label, v) => {
  const box = page.locator(`.insp-body input[aria-label="${label} value"]`);
  await box.click(); await box.fill(String(v)); await box.press('Enter');
  await wait(400);
};
const PEN = page.locator('[data-testid=pen-draw]');

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await page.click('.asset-tab:has-text("Media")');
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles({ name: 'white.png', mimeType: 'image/png', buffer: white });
const add = page.locator('button[aria-label="Add white to the timeline"]');
await add.waitFor({ state: 'attached', timeout: 30000 });
await idle();
await wait(400);
await add.evaluate((b) => b.click());
await wait(700);
const pic = (await P()).clips.find((c) => c.kind === 'image');
// A black canvas behind the photo, in place of the blurred copy of it, so what the mask hides reads as black.
await page.evaluate(() => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  p.background = { kind: 'color', color: '#000000', blur: 0 };
  e.set({ project: p });
});
await page.evaluate((id) => { window.__clipora.editor.set({ selection: [id], inspectorTab: 'mask' }); window.__clipora.seek(1); }, pic.id);
await wait(500);
ok((await page.locator('[data-mask=pen]').count()) === 1, 'the Mask tab offers Pen');

// 1. Pick Pen: drawing starts, the clip stays whole.
await page.click('[data-mask=pen]');
await wait(400);
ok((await clip(pic.id)).mask?.shape === 'pen' && !(await clip(pic.id)).mask.points, 'Pen is picked with no shape yet');
ok(await PEN.isVisible(), 'the preview waits for corners');
ok(await page.locator('[data-testid=pen-hint]').isVisible(), 'the Mask tab says how to draw');
ok((await one(0.1, 0.1)) > 240, 'until it is drawn the photo shows whole');

// 2. Three corners, then the first again.
await clickAt(0.3, 0.3);
await clickAt(0.7, 0.3);
ok((await PEN.locator('.cv-pen-tip').innerText()).includes('1 more corner'), 'it says one more corner is needed');
await clickAt(0.5, 0.8);
ok((await PEN.locator('.cv-pen-dot').count()) === 3, 'three corners show on the preview');
await clickAt(0.3, 0.3);
await wait(400);
let c = await clip(pic.id);
ok(c.mask.points?.length === 3 && (await PEN.count()) === 0, 'clicking the first corner closes the shape');
ok(Math.abs(c.mask.maskX.value) < 0.01 && Math.abs(c.mask.maskY.value - 0.05) < 0.01, `its box sits round the shape (${c.mask.maskX.value}, ${c.mask.maskY.value})`);
let L = await lum([[0.5, 0.45], [0.15, 0.15], [0.85, 0.6], [0.36, 0.33], [0.5, 0.88]]);
ok(L[0] > 240 && L[3] > 240, `inside the triangle the photo shows (${L[0]}, ${L[3]})`);
ok(L[1] < 15 && L[2] < 15 && L[4] < 15, `outside it is gone (${L[1]}, ${L[2]}, ${L[4]})`);
ok((await page.locator('.cv-pen-point').count()) === 3 && (await page.locator('.cv-pen-mid').count()) === 3, 'its corners and midpoints have handles');

// 3. Drag a corner.
const h = await page.locator('.cv-pen-point[data-point="2"]').boundingBox();
const b = await frame();
await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
await page.mouse.down();
await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + b.height * 0.07, { steps: 4 });
await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + b.height * 0.14, { steps: 4 });
await page.mouse.up();
await wait(400);
ok((await one(0.5, 0.88)) > 240, 'dragging the bottom corner down reshapes the mask');
await undo();
ok((await one(0.5, 0.88)) < 15 && (await clip(pic.id)).mask.points.length === 3, 'one undo takes the whole drag back');

// 4. Add and take out corners.
await page.locator('.cv-pen-mid[data-mid="0"]').click();
await wait(400);
ok((await clip(pic.id)).mask.points.length === 4, 'a midpoint adds a corner');
await page.locator('.cv-pen-point[data-point="1"]').dblclick();
await wait(400);
ok((await clip(pic.id)).mask.points.length === 3, 'double-clicking a corner takes it out');
await page.locator('.cv-pen-point[data-point="1"]').dblclick();
await wait(400);
ok((await clip(pic.id)).mask.points.length === 3, 'but a shape keeps at least three corners');

// 5. Smooth, invert, feather, move.
ok((await one(0.5, 0.27)) < 15, 'just above the top side is outside');
await setNum('Smooth', 100);
ok((await clip(pic.id)).mask.maskRound.value === 1 && (await one(0.5, 0.27)) > 240, 'Smooth bows the sides out into curves');
await setNum('Smooth', 0);
await page.locator('button[aria-label="Invert mask"]').click();
await wait(400);
L = await lum([[0.5, 0.45], [0.15, 0.15]]);
ok(L[0] < 15 && L[1] > 240, `Invert keeps the outside instead (${L})`);
await page.locator('button[aria-label="Invert mask"]').click();
await wait(300);
const sharp = await lum(Array.from({ length: 21 }, (_, i) => [0.34 + i * 0.004, 0.5]));
await setNum('Feather', 50);
const soft = await lum(Array.from({ length: 21 }, (_, i) => [0.34 + i * 0.004, 0.5]));
const mids = (a) => a.filter((v) => v > 30 && v < 225).length;
ok(mids(soft) > mids(sharp) + 3, `Feather softens the edge (${mids(soft)} part-lit pixels against ${mids(sharp)})`);
await setNum('Feather', 0);
await setNum('Mask X', 20);
L = await lum([[0.7, 0.45], [0.33, 0.45]]);
ok(L[0] > 240 && L[1] < 15, `Mask X moves the drawn shape (${L})`);
await setNum('Mask X', 0);

// 6. The preview.
await page.evaluate(() => window.__clipora.seek(1.2));
await wait(600);
const pv = await page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const g = cv.getContext('2d');
  const at = (x, y) => { const d = g.getImageData(Math.round(cv.width * x), Math.round(cv.height * y), 1, 1).data; return Math.round((d[0] + d[1] + d[2]) / 3); };
  return [at(0.5, 0.45), at(0.15, 0.15)];
});
ok(pv[0] > 240 && pv[1] < 15, `the preview shows the same (${pv})`);

// 7. Draw again: Escape keeps the old shape, Enter closes a new one.
const before = (await clip(pic.id)).mask.points;
await page.locator('button:has-text("Draw again")').click();
await wait(300);
ok(await PEN.isVisible(), 'Draw again starts drawing');
await clickAt(0.2, 0.2);
await page.keyboard.press('Escape');
await wait(300);
ok((await PEN.count()) === 0 && JSON.stringify((await clip(pic.id)).mask.points) === JSON.stringify(before), 'Escape keeps the shape it had');
await page.locator('button:has-text("Draw again")').click();
await wait(300);
await clickAt(0.1, 0.1);
await clickAt(0.4, 0.1);
await clickAt(0.4, 0.4);
await clickAt(0.9, 0.9);
await page.keyboard.press('Backspace');
await clickAt(0.1, 0.4);
await page.keyboard.press('Enter');
await wait(400);
c = await clip(pic.id);
L = await lum([[0.25, 0.25], [0.6, 0.6]]);
ok(c.mask.points.length === 4 && L[0] > 240 && L[1] < 15, `Enter closes a new square, and Backspace took back a stray corner (${c.mask.points.length} corners; ${L})`);

// 8. Reload.
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await wait(1000);
L = await lum([[0.25, 0.25], [0.6, 0.6]]);
ok((await clip(pic.id)).mask.points.length === 4 && L[0] > 240 && L[1] < 15, 'a reload keeps the drawn mask');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
