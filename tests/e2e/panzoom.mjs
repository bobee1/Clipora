// Step 81 check: pan and zoom. A photo whose red rises from left to right and green from top to bottom shows,
// in the export, which part of it is in view. Pan right moves the view from left of the middle to right of it,
// smoothly; Zoom in starts with the whole photo and ends closer in; Steady moves at one speed. The start and end
// frames can be dragged and zoomed by hand, swapped, and the move carries on across a split. Move all photos gives
// each photo its own move. The preview, undo, Off and a reload work.
import zlib from 'zlib';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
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
const PW = 1280, PH = 720;
const ramp = png(PW, PH, (x, y) => [Math.round((x / (PW - 1)) * 255), Math.round((y / (PH - 1)) * 255), 60]);
const plain = png(320, 180, () => [90, 90, 90]);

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
/** Export pixels (red, green) at points of the frame, at time t. */
const at = (t, pts) => page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 640, 360), [t, pts]);
const centre = async (t) => (await at(t, [[0.5, 0.5]]))[0];
const corner = async (t) => (await at(t, [[0.02, 0.02]]))[0];
const near = (a, b, d = 7) => Math.abs(a - b) <= d;
const PZ = page.locator('[data-testid=panzoom]');
const move = async (id) => { await PZ.locator(id ? `[data-move="${id}"]` : '.retouch-look:has-text("Off")').click(); await wait(400); };

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await (await importFile('ramp.png', 'image/png', ramp)).evaluate((b) => b.click());
await wait(800);
const pic = (await P()).clips.find((c) => c.kind === 'image');
ok(!!pic && pic.start === 0, `the photo is on the timeline (${pic?.duration} s)`);
const D = pic.duration, END = D - 0.02;
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'video' }), pic.id);
await PZ.waitFor({ timeout: 8000 });
ok((await PZ.locator('.retouch-look:has-text("Off")').getAttribute('aria-pressed')) === 'true', 'the Picture tab has Pan and zoom, off');
ok((await PZ.locator('[data-move]').count()) === 8, 'it offers eight ready moves');
const still = await centre(D / 2);
ok(near(still[0], 128) && near(still[1], 128), `without it the photo fills the frame as it is (${still.slice(0, 2)})`);

// 1. Pan right.
await move('pan-right');
let c = await clip(pic.id);
ok(c.panZoom?.move === 'pan-right', 'Pan right is set');
const s0 = await centre(0.01), s1 = await centre(D / 2), s2 = await centre(END), q = await centre(D / 4);
ok(near(s0[0], 0.38 * 255) && near(s2[0], 0.62 * 255), `the view's middle moves from left of the photo's middle to right of it (red ${s0[0]} to ${s2[0]})`);
ok(near(s1[0], 128) && near(s1[1], 128) && near(s0[1], 128), `half way it is at the middle, at the same height all along (${s1.slice(0, 2)})`);
ok(q[0] < (s0[0] + s1[0]) / 2 - 3, `Smooth starts gently: a quarter of the way it has gone less than half as far (red ${q[0]})`);
await PZ.locator('.seg button:has-text("Steady")').click();
await wait(400);
const qs = await centre(D / 4);
ok((await clip(pic.id)).panZoom.ease === 'steady' && near(qs[0], (0.38 + 0.06) * 255, 5), `Steady moves at one speed (red ${qs[0]} a quarter of the way)`);
await undo();
ok(!(await clip(pic.id)).panZoom.ease, 'undo puts Smooth back');

// 2. Zoom in.
await move('zoom-in');
const z0 = await corner(0.01), z1 = await corner(END);
ok(z0[0] < 12 && z0[1] < 12, `Zoom in starts with the whole photo (corner ${z0.slice(0, 2)})`);
const edge = (0.5 - 0.5 / 1.3 + 0.02 / 1.3) * 255;
ok(near(z1[0], edge, 8) && near(z1[1], edge, 8), `and ends closer in (corner ${z1.slice(0, 2)}, about ${edge.toFixed(0)} expected)`);
ok(near((await centre(END))[0], 128), 'keeping the middle in the middle');

// 3. The views by hand.
const views = PZ.locator('.pz-view');
ok((await views.count()) === 2, 'it shows the start and end views');
const endFrame = PZ.locator('[data-view=to] .pz-frame');
const fb = await endFrame.boundingBox(), pb = await PZ.locator('[data-view=to] .pz-pic').boundingBox();
ok(fb && pb && near(fb.width / pb.width, 1 / 1.3, 0.02), `the end frame covers the part in view (${(fb.width / pb.width).toFixed(3)} of the width)`);
await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
await page.mouse.down();
await page.mouse.move(fb.x + fb.width / 2 + pb.width * 0.05, fb.y + fb.height / 2 + pb.height * 0.05, { steps: 6 });
await page.mouse.move(fb.x + fb.width / 2 + pb.width * 0.1, fb.y + fb.height / 2 + pb.height * 0.05, { steps: 6 });
await page.mouse.up();
await wait(400);
c = await clip(pic.id);
ok(near(c.panZoom.to.x, 0.6, 0.01) && near(c.panZoom.to.y, 0.55, 0.01) && !c.panZoom.move, `dragging the end frame moves the end view (${c.panZoom.to.x.toFixed(3)}, ${c.panZoom.to.y.toFixed(3)})`);
const e2 = await centre(END);
ok(near(e2[0], 0.6 * 255) && near(e2[1], 0.55 * 255), `and the end of the clip shows there (${e2.slice(0, 2)})`);
await undo();
c = await clip(pic.id);
ok(c.panZoom.to.x === 0.5 && c.panZoom.move === 'zoom-in', 'one undo takes the whole drag back');
await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
await page.mouse.down();
// far past the photo's edge, but inside the window (Firefox's test tool doesn't move the pointer outside it)
await page.mouse.move(Math.min(fb.x + fb.width * 3, page.viewportSize().width - 2), fb.y + fb.height / 2, { steps: 6 });
await page.mouse.up();
await wait(400);
c = await clip(pic.id);
ok(near(c.panZoom.to.x, 1 - 0.5 / 1.3, 0.001), `the frame stops at the photo's edge (${c.panZoom.to.x.toFixed(3)})`);
const box = PZ.locator('[data-view=to] input[aria-label="End zoom value"]');
await box.click();
await box.fill('200');
await box.press('Enter');
await wait(400);
c = await clip(pic.id);
ok(c.panZoom.to.zoom === 2 && near(c.panZoom.to.x, 1 - 0.5 / 1.3, 0.001), `End zoom 200% zooms in around the same middle (${c.panZoom.to.x.toFixed(3)})`);
const zEnd = await at(END, [[0.02, 0.5], [0.98, 0.5]]);
ok(near(zEnd[0][0], (0.615 - 0.25 + 0.02 * 0.5) * 255, 8) && near(zEnd[1][0], (0.615 + 0.25 - 0.02 * 0.5) * 255, 8), `the end shows half the photo's width there (red ${zEnd[0][0]} to ${zEnd[1][0]})`);
await PZ.locator('[data-view=to] .pz-frame').focus();
await page.keyboard.press('ArrowLeft');
await wait(300);
ok(near((await clip(pic.id)).panZoom.to.x, 1 - 0.5 / 1.3 - 0.02, 0.001), 'arrow keys nudge a frame');

// 4. Swap.
const before = (await clip(pic.id)).panZoom;
await PZ.locator('button:has-text("Swap start and end")').click();
await wait(400);
c = await clip(pic.id);
ok(JSON.stringify(c.panZoom.from) === JSON.stringify(before.to) && JSON.stringify(c.panZoom.to) === JSON.stringify(before.from), 'Swap runs the move the other way');

// 5. Split keeps the move going.
await move('pan-right');
const cutAt = Math.round(D * 0.4 * 30) / 30;
const pre = await centre(cutAt - 0.034), post = await centre(cutAt + 0.034), last = await centre(END);
await page.evaluate((t) => window.__clipora.seek(t), cutAt);
await wait(200);
await blur();
await page.keyboard.press('Control+b');
await wait(500);
const parts = (await P()).clips.filter((x) => x.kind === 'image').sort((a, b) => a.start - b.start);
ok(parts.length === 2, 'the photo is split in two');
const pre2 = await centre(cutAt - 0.034), post2 = await centre(cutAt + 0.034), last2 = await centre(END);
ok(near(pre2[0], pre[0], 3) && near(post2[0], post[0], 3) && near(last2[0], last[0], 3), `the move carries on across the cut as before (${pre2[0]}, ${post2[0]}, ${last2[0]})`);
await undo();
ok((await P()).clips.filter((x) => x.kind === 'image').length === 1, 'undo joins it again');

// 6. Preview.
await page.evaluate((t) => window.__clipora.seek(t), END);
await wait(700);
const pv = await page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  return Array.from(cv.getContext('2d').getImageData(Math.round(cv.width / 2), Math.round(cv.height / 2), 1, 1).data);
});
ok(near(pv[0], 0.62 * 255, 9), `the preview shows the same view (red ${pv[0]})`);

// 7. Move all photos.
await (await importFile('plain.png', 'image/png', plain)).evaluate((b) => b.click());
await wait(800);
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'video' }), pic.id);
await PZ.waitFor();
await PZ.locator('[data-testid=pz-all]').click();
await wait(500);
const photos = (await P()).clips.filter((x) => x.kind === 'image').sort((a, b) => a.start - b.start);
ok(photos.length === 2 && photos.every((x) => x.panZoom?.move) && photos[0].panZoom.move !== photos[1].panZoom.move, `Move all photos gives each its own move (${photos.map((x) => x.panZoom?.move)})`);
await undo();

// 8. Off and reload.
await move('pan-left');
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await wait(1200);
ok((await clip(pic.id))?.panZoom?.move === 'pan-left', 'a reload keeps the move');
ok(near((await centre(0.01))[0], 0.62 * 255), 'and it still plays');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'video' }), pic.id);
await PZ.waitFor();
await move(null);
ok(!(await clip(pic.id)).panZoom && near((await centre(0.01))[0], 128), 'Off shows the whole photo again');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
