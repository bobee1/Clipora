// Steps 147 and 148 check: Media > Collage. Pick photos in order, pick a grid, see a preview, add the collage at the end of
// the timeline (background on the main track, pictures in their cells), undo it, pop the pictures in one by one,
// and save the collage as a photo.
import { createRequire } from 'module';
import zlib from 'zlib';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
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
// Ten photos in plain colours; the third is upright, so filling its space has to crop it.
const COLOURS = [['red', [220, 40, 40]], ['green', [40, 200, 70]], ['blue', [40, 70, 220]], ['yellow', [235, 215, 40]], ['purple', [150, 50, 200]], ['c6', [20, 200, 200]], ['c7', [200, 120, 30]], ['c8', [120, 120, 120]], ['c9', [250, 150, 200]], ['c10', [90, 60, 30]]];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const at = (t, pts) => page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 640, 360), [t, pts]);
const near = (a, b, d = 12) => a.every((v, i) => Math.abs(v - b[i]) <= d);
const C = Object.fromEntries(COLOURS);

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles(COLOURS.map(([n, rgb], i) => ({ name: `${n}.png`, mimeType: 'image/png', buffer: i === 2 ? png(360, 640, rgb) : png(640, 360, rgb) })));
await page.waitForFunction((n) => document.querySelectorAll('.media-card').length >= n, COLOURS.length, { timeout: 60000 });
await idle();
await wait(600);

// ---------- the panel ----------
await page.click('.asset-nav button:has-text("Collage")');
const panel = page.locator('[data-testid=collage]');
await panel.waitFor();
ok((await panel.locator('.auto-tile').count()) === COLOURS.length, `the Collage panel lists the photos (${await panel.locator('.auto-tile').count()})`);
const ids = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid=collage] .auto-tile')].map((b) => [b.getAttribute('aria-label').replace(/^Put | in the collage$/g, ''), b.getAttribute('data-media')])));
const pick = (name) => panel.locator(`.auto-tile[data-media="${ids[name]}"]`).click();
await pick('red');
ok(await panel.locator('text=Pick at least one more').isVisible(), 'with one photo picked it asks for another');
await pick('green');
let grids = await panel.locator('[data-collage]').evaluateAll((b) => b.map((x) => x.getAttribute('data-collage')));
ok(grids.length >= 4 && grids.includes('cols2') && grids.includes('wide2'), `two photos offer the grids for two (${grids.join(', ')})`);
for (const n of ['blue', 'yellow', 'purple']) await pick(n);
const nums = await panel.locator('.auto-tile .auto-num').allTextContents();
ok(nums.join() === '1,2,3,4,5', `the photos are numbered in the order picked (${nums.join()})`);
grids = await panel.locator('[data-collage]').evaluateAll((b) => b.map((x) => x.getAttribute('data-collage')));
ok(grids.join() === 'mosaic5,mosaic5b,hero5,center5,diamond5', `five photos offer the grids for five (${grids.join(', ')})`);
await panel.locator('[data-collage="hero5"]').click();
ok((await panel.locator('[data-collage="hero5"]').getAttribute('aria-pressed')) === 'true', 'a grid can be picked');
await page.waitForFunction(() => document.querySelector('[data-testid=collage-preview] img')?.complete, null, { timeout: 30000 });
const pv = await page.evaluate(async () => {
  const img = document.querySelector('[data-testid=collage-preview] img');
  const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight); const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const px = (x, y) => Array.from(g.getImageData(Math.round(x * (c.width - 1)), Math.round(y * (c.height - 1)), 1, 1).data.slice(0, 3));
  return { w: img.naturalWidth, h: img.naturalHeight, left: px(0.25, 0.5), tr: px(0.875, 0.25) };
});
ok(pv.w === 320 && pv.h === 180 && near(pv.left, C.red, 25) && near(pv.tr, C.blue, 25), `the preview shows the collage (${pv.w}×${pv.h}, ${pv.left} and ${pv.tr})`);
await panel.locator('input[aria-label="Spacing"]').fill('0.04');
await panel.locator('input[aria-label="Corners"]').fill('0');
await panel.locator('button[aria-label="Background #111111"]').click();

// ---------- add it ----------
await panel.locator('[data-testid=collage-add]').click();
await wait(600);
let p = await P();
const main = p.tracks.find((t) => t.kind === 'main').id;
const bg = p.clips.find((c) => c.kind === 'color');
const pics = p.clips.filter((c) => c.layout).sort((a, b) => a.layout.cell - b.layout.cell);
ok(bg && bg.trackId === main && bg.color === '#111111' && bg.start === 0 && bg.duration === 5, `the background goes on the main track (${bg?.color}, ${bg?.start}–${bg && bg.start + bg.duration} s)`);
ok(pics.length === 5 && pics.every((c) => c.trackId !== main && c.start === 0 && c.duration === 5 && c.layout.id === 'hero5') && new Set(pics.map((c) => c.layout.group)).size === 1, 'the five photos are placed in the grid, one group, above it');
ok(pics.map((c) => c.mediaId).join() === ['red', 'green', 'blue', 'yellow', 'purple'].map((n) => ids[n]).join(), 'in the order picked');
const sel = await page.evaluate(() => window.__clipora.editor.get().selection);
ok(sel.length === 5, 'and they are selected');
const px = await at(2, [[0.25, 0.5], [0.625, 0.25], [0.875, 0.25], [0.625, 0.75], [0.875, 0.75], [0.5, 0.5], [0.01, 0.5]]);
ok(near(px[0], C.red) && near(px[1], C.green) && near(px[2], C.blue) && near(px[3], C.yellow) && near(px[4], C.purple), `the export shows each photo in its cell (${px.slice(0, 5).map((c) => c.join(',')).join(' / ')})`);
ok(near(px[5], [17, 17, 17]) && near(px[6], [17, 17, 17]), `the spacing between and around them shows the background (${px[5]} and ${px[6]})`);

// ---------- undo ----------
await blur();
await page.keyboard.press('Control+z');
await wait(400);
p = await P();
ok(p.clips.length === 0, `one undo takes the whole collage away (${p.clips.length} clips left)`);
await page.keyboard.press('Control+Shift+z');
await wait(400);
ok((await P()).clips.length === 6, 'and redo brings it back');

// ---------- pop in one by one, after the first collage ----------
await panel.locator('.check-row:has-text("Pop the pictures in one by one") input').check();
await panel.locator('.seg[aria-label="Length"] button:has-text("8 s")').click();
await panel.locator('[data-testid=collage-add]').click();
await wait(600);
p = await P();
const bg2 = p.clips.filter((c) => c.kind === 'color').sort((a, b) => b.start - a.start)[0];
const pics2 = p.clips.filter((c) => c.layout && c.start >= 5).sort((a, b) => a.layout.cell - b.layout.cell);
ok(bg2.start === 5 && bg2.duration === 8, `the next collage goes at the end of the timeline (${bg2.start} s, ${bg2.duration} s long)`);
ok(pics2.length === 5 && pics2.every((c, i) => Math.abs(c.start - (5 + 0.25 * i)) < 1e-6 && Math.abs(c.start + c.duration - 13) < 1e-6 && c.anim?.in?.id === 'zoom-in'), `its photos pop in a quarter second apart and end together (${pics2.map((c) => c.start).join(', ')})`);
const early = await at(5.1, [[0.875, 0.75]]);
ok(near(early[0], [17, 17, 17]), `the last photo isn't there yet at the start (${early[0]})`);

// ---------- the Layout tab still works on it ----------
await page.evaluate((ids) => window.__clipora.editor.set({ selection: ids }), pics2.map((c) => c.id));
await page.evaluate((t) => window.__clipora.seek(t), 7);
await page.click('.asset-tab:has-text("Layout")');
await wait(400);
const swap = page.locator('button:has-text("Swap")').first();
if (await swap.count()) {
  await swap.click();
  await wait(400);
  const moved = (await P()).clips.find((c) => c.id === pics2[0].id);
  ok(moved.layout.cell === 1, `the Layout tab can swap a collage's photos round (first photo now in cell ${moved.layout.cell + 1})`);
} else ok(false, 'the Layout tab offers Swap for the collage');
await page.click('.asset-tab:has-text("Media")');
await page.click('.asset-nav button:has-text("Collage")');

// ---------- save as photo ----------
const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), panel.locator('[data-testid=collage-photo]').click()]);
const f = await dl.path();
const head = fs.readFileSync(f).subarray(0, 24);
const w = head.readUInt32BE(16), h = head.readUInt32BE(20);
ok(dl.suggestedFilename().endsWith('collage.png') && head.subarray(1, 4).toString() === 'PNG' && w === 1920 && h === 1080, `Save as photo makes a full-size PNG (${dl.suggestedFilename()}, ${w}×${h})`);
ok((await P()).clips.length === 12, 'saving the photo changes nothing on the timeline');

// ---------- at most nine ----------
await panel.locator('button:has-text("Clear")').click();
for (const [n] of COLOURS.slice(0, 9)) await pick(n);
ok(await panel.locator(`.auto-tile[data-media="${ids.c10}"]`).isDisabled(), 'a tenth photo cannot be added (nine at most)');
grids = await panel.locator('[data-collage]').evaluateAll((b) => b.map((x) => x.getAttribute('data-collage')));
ok(grids.includes('grid9'), `nine photos offer the nine-square grid (${grids.join(', ')})`);

// ---------- shapes and slanted cells (step 148) ----------
await panel.locator('button:has-text("Clear")').click();
await pick('red');
await pick('blue');
grids = await panel.locator('[data-collage]').evaluateAll((b) => b.map((x) => x.getAttribute('data-collage')));
ok(['slant2', 'slantrows2', 'circles2', 'hearts2'].every((g) => grids.includes(g)), `two photos also offer slanted halves, circles and hearts (${grids.join(', ')})`);
ok((await panel.locator('[data-collage="hearts2"] svg path').count()) === 2, "the heart grid's button draws two hearts");
await panel.locator('input[aria-label="Spacing"]').fill('0.04');
await panel.locator('input[aria-label="Corners"]').fill('0');
await panel.locator('button[aria-label="Background #111111"]').click();
await panel.locator('.check-row:has-text("Pop the pictures in one by one") input').uncheck();
await panel.locator('.seg[aria-label="Length"] button:has-text("5 s")').click();
await panel.locator('[data-collage="slant2"]').click();
await page.waitForFunction(() => document.querySelector('[data-testid=collage-preview] img')?.complete, null, { timeout: 30000 });
await wait(600);
// Drag the first photo onto the second in the preview: they swap
const img = panel.locator('[data-testid=collage-preview] .collage-drag');
const ib = await img.boundingBox();
await page.mouse.move(ib.x + ib.width * 0.2, ib.y + ib.height * 0.5);
await page.mouse.down();
await page.mouse.move(ib.x + ib.width * 0.6, ib.y + ib.height * 0.5, { steps: 6 });
ok((await panel.locator('.collage-cells .over').count()) === 1, 'dragging over the other photo marks where it will go');
await page.mouse.move(ib.x + ib.width * 0.8, ib.y + ib.height * 0.5, { steps: 4 });
await page.mouse.up();
await wait(300);
const order = await panel.locator('.auto-tile.on').evaluateAll((b) => b.map((x) => [x.getAttribute('data-media'), x.querySelector('.auto-num').textContent]));
const numOf = (n) => order.find(([id]) => id === ids[n])?.[1];
ok(numOf('blue') === '1' && numOf('red') === '2', `dropping it there swaps the two photos (blue ${numOf('blue')}, red ${numOf('red')})`);
await page.waitForFunction(() => document.querySelector('[data-testid=collage-preview] img')?.complete, null, { timeout: 30000 });
await wait(600);
const end2 = (await P()).clips.filter((c) => c.trackId === main).reduce((e, c) => Math.max(e, c.start + c.duration), 0);
await panel.locator('[data-testid=collage-add]').click();
await wait(600);
p = await P();
const sl = p.clips.filter((c) => c.layout?.id === 'slant2').sort((a, b) => a.layout.cell - b.layout.cell);
ok(sl.length === 2 && sl.every((c) => c.mask?.shape === 'pen' && c.mask.points.length === 4) && sl[0].mediaId === ids.blue, 'the slanted halves are cut along their corners, blue first');
// the slanted line runs from 60% across at the top to 40% at the bottom
const sp = await at(end2 + 1, [[0.5, 0.15], [0.5, 0.85], [0.3, 0.5], [0.7, 0.5], [0.5, 0.5]]);
ok(near(sp[0], C.blue) && near(sp[1], C.red) && near(sp[2], C.blue) && near(sp[3], C.red), `the export follows the slant (${sp.slice(0, 4).map((c) => c.join(',')).join(' / ')})`);
ok(near(sp[4], [17, 17, 17]), `with the background in the slanted gap (${sp[4]})`);
// circles
await panel.locator('[data-collage="circles2"]').click();
await wait(300);
const end3 = end2 + 5;
await panel.locator('[data-testid=collage-add]').click();
await wait(600);
const cp = await at(end3 + 1, [[0.25, 0.5], [0.75, 0.5], [0.04, 0.12], [0.5, 0.5]]);
ok(near(cp[0], C.blue) && near(cp[1], C.red) && near(cp[2], [17, 17, 17]) && near(cp[3], [17, 17, 17]), `two circles show the photos with the background round them (${cp.map((c) => c.join(',')).join(' / ')})`);
await blur();
await page.keyboard.press('Control+z');
await wait(400);
ok(!(await P()).clips.some((c) => c.layout?.id === 'circles2'), 'one undo takes the circles away');

ok(errs.length === 0, 'no errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
