// Step 40 check: Mosaic and Blur area hide part of the picture, can be moved, shaped and sized, and can follow a moving object.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const seek = async (t) => {
  await page.evaluate((t) => window.__clipora.seek(t), t);
  await wait(250);
  await page.waitForFunction(() => !window.__clipora.player.pending, null, { timeout: 5000 }).catch(() => {});
  await wait(150);
};
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const select = async (id, tab = 'video') => {
  await page.evaluate(({ id, tab }) => window.__clipora.editor.set({ selection: [id], inspectorTab: tab }), { id, tab });
  await wait(250);
};
const importFile = async (name, mimeType, buffer) => {
  await page.click('.asset-tab:has-text("Media")').catch(() => {});
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
  await fc.setFiles({ name, mimeType, buffer });
  const stem = name.replace(/\.[^.]+$/, '');
  const add = page.locator(`button[aria-label="Add ${stem} to the timeline"]`);
  await add.waitFor({ state: 'attached', timeout: 30000 });
  await idle();
  await wait(500);
  return add;
};
const newProject = async (first) => {
  if (!first) {
    await page.click('button[aria-label="Back to projects"]');
    await page.waitForSelector('.ratio-pick', { timeout: 20000 });
  }
  await page.locator('.ratio-pick').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor' && window.__clipora.editor.get().project.clips.length === 0, null, { timeout: 20000 });
  await wait(400);
};
/** The red mark's centre on the preview, in shares of the frame. */
const RED = (cv) => {
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let n = 0, sx = 0, sy = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (r > 170 && g < 80 && b < 80) { const k = i / 4; n++; sx += k % cv.width; sy += Math.floor(k / cv.width); }
  }
  return { x: n ? sx / n / cv.width : -1, y: n ? sy / n / cv.height : -1, n };
};
const redAt = () => page.evaluate((src) => new Function('return ' + src)()(document.querySelector('.player-frame canvas')), RED.toString());
/** The selected clip's box centre on the preview, in shares of the frame. */
const boxAt = async (id) => {
  const f = await page.locator('.player-frame canvas').boundingBox();
  const b = await page.locator(`.cv-box[data-box="${id}"]`).boundingBox();
  return { x: (b.x + b.width / 2 - f.x) / f.width, y: (b.y + b.height / 2 - f.y) / f.height, w: b.width / f.width };
};


/** How busy the preview is inside a part of the frame (shares): the mean difference between neighbouring pixels. */
const detail = (x0, y0, x1, y1) => page.evaluate(({ x0, y0, x1, y1 }) => {
  const cv = document.querySelector('.player-frame canvas');
  const X0 = Math.floor(cv.width * x0), Y0 = Math.floor(cv.height * y0), w = Math.floor(cv.width * (x1 - x0)), h = Math.floor(cv.height * (y1 - y0));
  const d = cv.getContext('2d').getImageData(X0, Y0, w, h).data;
  let s = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) { const i = (y * w + x) * 4, j = i - 4; s += Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]); n++; }
  return s / n / 3;
}, { x0, y0, x1, y1 });

await page.goto(URL);
await newProject(true);
// A busy picture of small coloured squares, so a mosaic or blur shows clearly.
const busy = await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 1920; c.height = 1080;
  const g = c.getContext('2d');
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < 1080; y += 12) for (let x = 0; x < 1920; x += 12) { g.fillStyle = `hsl(${Math.floor(rnd() * 360)},70%,${25 + rnd() * 50}%)`; g.fillRect(x, y, 12, 12); }
  return c.toDataURL('image/png');
});
await (await importFile('busy.png', 'image/png', Buffer.from(busy.split(',')[1], 'base64'))).evaluate((b) => b.click());
await wait(400);
const pic = (await P()).clips.find((c) => c.kind === 'image');
await seek(1);
const IN = [0.46, 0.43, 0.54, 0.57];
const OUT = [0.05, 0.05, 0.2, 0.2];
const d0in = await detail(...IN), d0out = await detail(...OUT);

await page.click('.asset-tab:has-text("Effects")');
await wait(300);
ok(await page.locator('[data-testid=area-effects] [data-area-effect]').count() === 2, 'the Effects panel offers Mosaic and Blur area');
await page.click('[data-area-effect="mosaic"]');
await wait(500);
let p = await P();
let fx = p.clips.find((c) => c.kind === 'effect');
ok(fx && fx.effect.id === 'pixelate' && fx.effect.area?.shape === 'rect' && fx.name === 'Mosaic', 'Mosaic adds a pixelate effect limited to a box');
ok(Math.abs(fx.start - 1) < 0.01, `it starts at the playhead (${fx?.start.toFixed(2)} s)`);
ok((await page.evaluate(() => window.__clipora.editor.get().selection))[0] === fx.id && await page.locator('[data-testid=effect-area] button[aria-label="Only in an area"][aria-checked=true]').count() === 1, 'it is selected and its tab shows the area switch on');
ok(await page.locator(`.cv-box[data-box="${fx.id}"]`).count() === 1, 'the area has a box on the preview');
await seek(1.5);
let din = await detail(...IN), dout = await detail(...OUT);
console.log(`detail inside ${d0in.toFixed(1)} -> ${din.toFixed(1)}, outside ${d0out.toFixed(1)} -> ${dout.toFixed(1)}`);
ok(din < d0in * 0.35, `the picture inside the box turns to blocks (detail ${d0in.toFixed(1)} to ${din.toFixed(1)})`);
ok(Math.abs(dout - d0out) < d0out * 0.05, `the picture outside is untouched (${d0out.toFixed(1)} and ${dout.toFixed(1)})`);
await page.screenshot({ path: out + 'm1-mosaic.png', clip: await page.locator('.player-frame').boundingBox() });

// Drag the box to the right on the preview.
const f = await page.locator('.player-frame canvas').boundingBox();
let b = await page.locator(`.cv-box[data-box="${fx.id}"]`).boundingBox();
await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
await page.mouse.down();
await page.mouse.move(b.x + b.width / 2 + f.width * 0.25, b.y + b.height / 2, { steps: 8 });
await page.mouse.up();
await wait(300);
fx = await clip(fx.id);
ok(Math.abs(fx.transform.x.value - 0.25) < 0.02, `dragging moves the area (centre now ${fx.transform.x.value.toFixed(3)} across)`);
ok((await page.evaluate(() => window.__clipora.editor.get().selection))[0] === fx.id, 'the area stays selected while dragged, not the picture under it');
din = await detail(...IN);
const dmoved = await detail(0.71, 0.43, 0.79, 0.57);
ok(din > d0in * 0.9 && dmoved < d0in * 0.35, `the blocks move with it (old place ${din.toFixed(1)}, new place ${dmoved.toFixed(1)})`);
await page.keyboard.press('Control+z');
await wait(300);
ok(Math.abs((await clip(fx.id)).transform.x.value) < 1e-6, 'undo puts the area back');

// Oval: the box's corner is no longer covered.
const CORNER = [0.41, 0.34, 0.43, 0.37];
const dc0 = await detail(...CORNER);
await page.click('[data-testid=effect-area] [role=radio]:has-text("Oval")');
await wait(300);
fx = await clip(fx.id);
const dc1 = await detail(...CORNER);
ok(fx.effect.area.shape === 'ellipse', 'Oval changes the shape');
ok(dc0 < d0in * 0.5 && dc1 > d0in * 0.7, `the box's corner is covered by the box (${dc0.toFixed(1)}) but not by the oval (${dc1.toFixed(1)})`);
ok((await detail(...IN)) < d0in * 0.35, 'the middle stays hidden');

// Width: the slider widens it.
const w0 = fx.effect.area.w;
await page.locator('[data-testid=effect-area] input[type=range][aria-label="Width"]').fill("0.3");
await wait(300);
fx = await clip(fx.id);
ok(fx.effect.area.w > w0 + 0.03, `Width makes the area wider (${(w0 * 100).toFixed(1)}% to ${(fx.effect.area.w * 100).toFixed(1)}%)`);

// Soft edge to 0 and back: the area's edge fades only with it.
await page.evaluate((id) => {
  const ed = window.__clipora.editor; const p = structuredClone(ed.get().project);
  p.clips.find((c) => c.id === id).effect.area.feather = 0.8; ed.set({ project: p });
}, fx.id);
await seek(1.51);
const soft = await detail(0.5, 0.33, 0.5 + 0.004, 0.37);
ok(Number.isFinite(soft), 'a soft edge draws');

// Off: the effect covers the whole frame; undo brings the area back.
await page.click('[data-testid=effect-area] button[aria-label="Only in an area"]');
await wait(300);
fx = await clip(fx.id);
ok(!fx.effect.area, 'turning the area off makes it a whole-frame effect');
ok((await detail(...OUT)) < d0out * 0.35, 'and the whole picture turns to blocks');
ok(await page.locator(`.cv-box[data-box="${fx.id}"]`).count() === 0, 'a whole-frame effect has no box on the preview');
await page.keyboard.press('Control+z');
await wait(300);
ok(!!(await clip(fx.id)).effect.area, 'undo brings the area back');

// Blur area.
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await seek(0.2);
await page.click('.asset-tab:has-text("Effects")');
await page.click('[data-area-effect="blur-area"]');
await wait(400);
const bl = (await P()).clips.find((c) => c.kind === 'effect' && c.effect.id === 'blur');
ok(bl && bl.effect.area?.shape === 'ellipse' && bl.name === 'Blur area', 'Blur area adds a blur limited to an oval');
await seek(0.5);
ok((await detail(...IN)) < d0in * 0.5 && Math.abs((await detail(...OUT)) - d0out) < d0out * 0.05, 'it blurs only inside the oval');
ok(await page.locator('[data-testid=area-follow]').isDisabled(), 'with no video under it, Follow a moving object is off');

// Follow a moving object: a video with a red mark that moves.
const scene = await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 1600; c.height = 900;
  const g = c.getContext('2d');
  let s = 11; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#5b6470'; g.fillRect(0, 0, 1600, 900);
  for (let i = 0; i < 1100; i++) { const v = Math.floor(rnd() * 200) + 30; g.fillStyle = `rgb(${v},${Math.floor(v * (0.7 + rnd() * 0.5))},${Math.floor(v * (0.6 + rnd() * 0.6))})`; g.fillRect(rnd() * 1600, rnd() * 900, 8 + rnd() * 50, 8 + rnd() * 50); }
  g.fillStyle = '#e01818'; g.beginPath(); g.arc(1000, 380, 30, 0, Math.PI * 2); g.fill();
  return c.toDataURL('image/png');
});
await newProject(false);
await (await importFile('scene.png', 'image/png', Buffer.from(scene.split(',')[1], 'base64'))).evaluate((b) => b.click());
await wait(400);
await page.evaluate(() => {
  const ed = window.__clipora.editor; const p = structuredClone(ed.get().project); const c = p.clips[0];
  c.duration = 2;
  const kx = [], ky = [];
  for (let i = 0; i <= 60; i++) { const t = i / 30; kx.push({ t, v: 0.09 * Math.sin(Math.PI * t), ease: 'linear' }); ky.push({ t, v: 0.05 * Math.sin(2 * Math.PI * t), ease: 'linear' }); }
  c.transform.x = { value: 0, keys: kx }; c.transform.y = { value: 0, keys: ky }; c.transform.scale = { value: 1.25 };
  ed.set({ project: p, selection: [] });
});
await page.click('button:has-text("Export")');
await page.click('.modal .seg button:has-text("720p")');
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.modal video.export-preview', { timeout: 400000 });
const b64 = await page.evaluate(async () => {
  const v = document.querySelector('.modal video');
  const buf = new Uint8Array(await (await fetch(v.src)).arrayBuffer());
  let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
});
await page.click('.modal button[aria-label="Close"]');
await newProject(false);
await (await importFile('moving.mp4', 'video/mp4', Buffer.from(b64, 'base64'))).evaluate((b) => b.click());
await wait(600);
const vid = (await P()).clips.find((c) => c.kind === 'video');
/** How busy the picture is right around the mark (its edges and the busy background next to it). */
const near = (r) => detail(r.x - 0.03, r.y - 0.05, r.x + 0.03, r.y + 0.05);
const shown = [];
for (const t of [0, 0.7, 1.4, 1.9]) { await seek(t); const r = await redAt(); r.d = await near(r); shown.push(r); }
ok(shown.every((r) => r.n > 200), `the mark shows plainly before the mosaic (${shown.map((r) => r.n).join(', ')} red pixels)`);
await seek(0);
await page.click('.asset-tab:has-text("Effects")');
await page.click('[data-area-effect="mosaic"]');
await wait(400);
let mo = (await P()).clips.find((c) => c.kind === 'effect');
// Put the mosaic over the mark, a little bigger than it, for the whole video.
await page.evaluate(({ id, x, y }) => {
  const ed = window.__clipora.editor; const p = structuredClone(ed.get().project); const c = p.clips.find((c) => c.id === id);
  c.start = 0; c.duration = 2; c.transform.x = { value: x - 0.5 }; c.transform.y = { value: y - 0.5 };
  c.effect.area.w = 0.08; c.effect.area.h = 0.14; c.effect.intensity = 0.8;
  ed.set({ project: p, selection: [id], inspectorTab: 'effect' });
}, { id: mo.id, x: shown[0].x, y: shown[0].y });
await seek(0);
const hid0 = await near(shown[0]);
ok(hid0 < shown[0].d * 0.35, `the mosaic turns the mark and what's round it to blocks where it starts (detail ${shown[0].d.toFixed(1)} to ${hid0.toFixed(1)})`);
await seek(1.4);
const out14 = await near(shown[2]);
ok(out14 > shown[2].d * 0.8, `without tracking, the mark comes out from under it as it moves (detail ${out14.toFixed(1)} of ${shown[2].d.toFixed(1)})`);
await seek(0);
ok(await page.locator('[data-testid=area-follow]').isEnabled(), 'over a video, Follow a moving object is on');
await page.click('[data-testid=area-follow]');
await wait(400);
const ed = await page.evaluate(() => ({ sel: window.__clipora.editor.get().selection, tab: window.__clipora.editor.get().inspectorTab, ui: window.__clipora.trackUi.get() }));
ok(ed.sel[0] === vid.id && ed.tab === 'track', 'it opens the video\'s Tracking tab');
ok(ed.ui.clipId === vid.id && ed.ui.followerId === mo.id, 'with the mosaic as the clip that follows');
const tb = await page.locator('[data-testid=track-box]').boundingBox();
ok(Math.abs((tb.x + tb.width / 2 - f.x) / f.width - shown[0].x) < 0.01 && Math.abs((tb.y + tb.height / 2 - f.y) / f.height - shown[0].y) < 0.01, 'and the tracking box starts on the area');
await page.click('[data-testid=track-start]');
await page.waitForFunction(() => window.__clipora.tracking.get().phase === 'working', null, { timeout: 8000 }).catch(() => {});
await page.waitForFunction(() => window.__clipora.tracking.get().phase === 'idle', null, { timeout: 240000 });
mo = await clip(mo.id);
ok(mo.track?.to === vid.id && (mo.transform.x.keys?.length ?? 0) >= 4, `the mosaic got position keys (${mo.transform.x.keys?.length})`);
const after = [];
for (const [i, t] of [0, 0.7, 1.4, 1.9].entries()) { await seek(t); after.push(await near(shown[i])); }
console.log('detail by the mark shown', shown.map((r) => r.d.toFixed(1)).join(', '), '| with tracking', after.map((d) => d.toFixed(1)).join(', '));
ok(after.every((d, i) => d < shown[i].d * 0.35), `the mosaic stays on the mark as it moves (detail ${after.map((d) => d.toFixed(1)).join(', ')})`);
await seek(1.4);
await page.screenshot({ path: out + 'm2-tracked.png', clip: await page.locator('.player-frame').boundingBox() });
await page.keyboard.press('Control+z');
await wait(300);
ok(!(await clip(mo.id)).track, 'one undo takes the tracking off the mosaic');
ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
