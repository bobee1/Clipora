// Step 47 check: smart cutout. In the Cutout tab, Remove background can keep An object instead of People: clicks on
// the preview pick it (Add), take a part away (Take away or Alt), and Undo click and Clear go back; a video follows
// the object from the clicked frame through the clip. First with a stand-in model that fills the colour under each
// click (exact checks on the plumbing), then with the real SlimSAM model on a photo and a video.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: [...(process.env.CHROMIUM_EXTRA ? process.env.CHROMIUM_EXTRA.split('|') : []), '--no-sandbox'] });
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
const jobDone = (ms = 240000) => page.waitForFunction(() => window.__clipora.cutout.get().phase === 'idle', null, { timeout: ms });
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const seek = async (t) => {
  await page.evaluate((t) => window.__clipora.seek(t), t);
  await wait(250);
  await page.waitForFunction(() => !window.__clipora.player.pending, null, { timeout: 5000 }).catch(() => {});
  await wait(150);
};
const select = async (id, tab = 'cutout') => {
  await page.evaluate(({ id, tab }) => window.__clipora.editor.set({ selection: [id], inspectorTab: tab }), { id, tab });
  await wait(300);
};
const importFile = async (name, mimeType, buffer) => {
  await page.click('.asset-tab:has-text("Media")').catch(() => {});
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
  await fc.setFiles({ name, mimeType, buffer });
  const add = page.locator(`button[aria-label="Add ${name.replace(/\.[^.]+$/, '')} to the timeline"]`);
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
/** Plain black canvas behind the clips, so what a cut-out takes away reads as black. */
const blackCanvas = async () => {
  await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
  await page.waitForTimeout(150);
  await page.click('.insp-body .seg button:has-text("Color")');
  await page.waitForTimeout(200);
  const b = (await P()).background;
  ok(b.kind === 'color' && b.color === '#000000', 'the canvas background is plain black');
};
const pix = (t, pts) => page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 640, 360), [t, pts]);
const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const fmt = (c) => c.map((v) => Math.round(v)).join(',');
/** Clicks the preview at a point given in shares of the frame (the clip fills it). */
const clickAt = async ([x, y], mods = []) => {
  const b = await page.locator('[data-testid=object-pick]').boundingBox();
  for (const m of mods) await page.keyboard.down(m);
  await page.mouse.click(b.x + b.width * x, b.y + b.height * y);
  for (const m of mods) await page.keyboard.up(m);
  await wait(300);
};

// The scene: a flat blue wall with an orange ball on the left and a cyan square on the right.
const BALL = [0.3, 0.5], SQUARE = [0.72, 0.45], WALL = [0.5, 0.12];
const drawScene = (dx) => `
  const c = document.createElement('canvas'); c.width = 1600; c.height = 900;
  const g = c.getContext('2d');
  g.fillStyle = '#2b3a55'; g.fillRect(0, 0, 1600, 900);
  g.fillStyle = '#ff8a1e'; g.beginPath(); g.arc(${480 + dx}, 450, 120, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#2fd4e0'; g.fillRect(1032, 290, 240, 240);
  return c;`;

// A stand-in model: fills the colour under each click (a flood fill), less what a take-away click fills.
const STANDIN = `async (key, src, w, h, prompt) => {
  window.__calls.push({ key, prompt: JSON.parse(JSON.stringify(prompt)) });
  const s = 256 / Math.max(w, h), W = Math.round(w * s), H = Math.round(h * s);
  const cv = new OffscreenCanvas(W, H); const g = cv.getContext('2d'); g.drawImage(src, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  const fill = (u, v) => {
    const set = new Uint8Array(W * H);
    const x0 = Math.min(W - 1, Math.floor(u * W)), y0 = Math.min(H - 1, Math.floor(v * H));
    const k0 = (y0 * W + x0) * 4, c = [d[k0], d[k0 + 1], d[k0 + 2]];
    const q = [y0 * W + x0]; set[q[0]] = 1;
    while (q.length) {
      const i = q.pop(), x = i % W, y = (i - x) / W;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx; if (set[j]) continue;
        const o = j * 4;
        if (Math.abs(d[o] - c[0]) + Math.abs(d[o + 1] - c[1]) + Math.abs(d[o + 2] - c[2]) > 60) continue;
        set[j] = 1; q.push(j);
      }
    }
    return set;
  };
  const data = new Uint8Array(W * H);
  for (const p of prompt.points) if (p.keep) { const f = fill(p.x, p.y); for (let i = 0; i < f.length; i++) if (f[i]) data[i] = 255; }
  for (const p of prompt.points) if (!p.keep) { const f = fill(p.x, p.y); for (let i = 0; i < f.length; i++) if (f[i]) data[i] = 0; }
  await new Promise((r) => setTimeout(r, 5));
  return { w: W, h: H, data };
}`;
const standIn = () => page.evaluate((src) => {
  window.__calls = [];
  window.__realObject ??= window.__clipora.objectModel.run;
  window.__clipora.objectModel.run = new Function('return ' + src)();
}, STANDIN);

await page.goto(URL);
await newProject(true);
const scene = await page.evaluate((src) => new Function(src)().toDataURL('image/png'), drawScene(0));
await (await importFile('scene.png', 'image/png', Buffer.from(scene.split(',')[1], 'base64'))).evaluate((b) => b.click());
await wait(500);
await blackCanvas();
const photo = (await P()).clips.find((c) => c.kind === 'image');
await standIn();
await select(photo.id);
const T = 1;
const before = await pix(T, [BALL, SQUARE, WALL]);
ok(luma(before[0]) > 100 && luma(before[1]) > 100 && luma(before[2]) > 30, `the photo shows a ball, a square and the wall (${before.map(fmt).join(' / ')})`);

// ---- 1. pick an object on a photo ----
await page.click('.insp-body button[aria-label="Remove background"]');
await jobDone();
ok(await page.locator('[data-testid=cutout-people][aria-checked=true]').count() === 1, 'Remove background keeps People at first');
await page.click('[data-testid=cutout-object]');
await wait(300);
let c = await clip(photo.id);
ok(c.cutout?.target && c.cutout.target.points.length === 0, 'An object waits for a click');
let px = await pix(T, [BALL, SQUARE, WALL]);
ok(px.every((p, i) => Math.abs(luma(p) - luma(before[i])) < 3), 'with nothing picked the whole photo shows');
ok(await page.locator('[data-testid=object-pick]').count() === 1, 'the preview takes clicks');
ok((await page.locator('[data-testid=object-pick] .cv-picker-tip').textContent()) === 'Click the object to keep', 'and says what to do');
ok(await page.locator('[data-testid=cutout-takeaway]').isDisabled(), 'Take away waits for a first click');
await clickAt(BALL);
await jobDone();
c = await clip(photo.id);
const p0 = c.cutout.target.points[0];
ok(c.cutout.target.points.length === 1 && p0.keep && Math.abs(p0.x - BALL[0]) < 0.01 && Math.abs(p0.y - BALL[1]) < 0.01, `a click on the ball is kept as a point on it (${p0.x}, ${p0.y})`);
ok((await page.evaluate(() => window.__calls.length)) === 1, 'the model is asked once');
px = await pix(T, [BALL, SQUARE, WALL]);
ok(luma(px[0]) > 100 && luma(px[1]) < 8 && luma(px[2]) < 8, `only the ball is kept (${px.map(fmt).join(' / ')})`);
ok(await page.locator('.cv-objdot').count() === 1, 'a dot marks the click');
await page.screenshot({ path: out + 'sc1-ball.png', clip: await page.locator('.player-frame').boundingBox() });

await clickAt(SQUARE);
await jobDone();
px = await pix(T, [BALL, SQUARE, WALL]);
ok(luma(px[0]) > 100 && luma(px[1]) > 100 && luma(px[2]) < 8, 'a second click adds the square');
await page.click('[data-testid=cutout-takeaway]');
await clickAt(SQUARE);
await jobDone();
c = await clip(photo.id);
px = await pix(T, [BALL, SQUARE, WALL]);
ok(c.cutout.target.points.map((p) => p.keep).join() === 'true,true,false' && luma(px[1]) < 8 && luma(px[0]) > 100, 'Take away leaves the square out again');
ok(await page.locator('.cv-objdot.off').count() === 1, 'shown with a red dot');
await page.click('[data-testid=cutout-add]');
await clickAt(SQUARE, ['Alt']);
c = await clip(photo.id);
ok(c.cutout.target.points.length === 4 && c.cutout.target.points[3].keep === false, 'Alt-click also takes away');
await page.click('button:has-text("Undo click")');
await jobDone();
c = await clip(photo.id);
ok(c.cutout.target.points.length === 3, 'Undo click takes the last click back');
await undo();
await jobDone();
c = await clip(photo.id);
ok(c.cutout.target.points.length === 4, 'and Ctrl+Z puts it back');
await page.waitForFunction(() => window.__clipora.cutout.get().phase === 'idle' && !document.querySelector('.cutout-work button.btn.small:not([aria-label])'), null, { timeout: 30000 }).catch(() => {});
await wait(500);
await jobDone();
const n1 = await page.evaluate(() => window.__calls.length);
await undo();
await undo();
await jobDone();
await wait(300);
px = await pix(T, [BALL, SQUARE, WALL]);
c = await clip(photo.id);
ok(c.cutout.target.points.length === 2 && luma(px[0]) > 100 && luma(px[1]) > 100, 'undoing back to two clicks shows the ball and the square again');
const n2 = await page.evaluate(() => window.__calls.length);
ok(n2 === n1 && n1 <= 4, `undo reuses mattes already worked out (${n1} model runs, none more after undo)`);
await page.click('button:has-text("Clear")');
await wait(300);
px = await pix(T, [BALL, SQUARE, WALL]);
ok(px.every((p, i) => Math.abs(luma(p) - luma(before[i])) < 3), 'Clear shows the whole photo again');
await page.click('[data-testid=cutout-people]');
await jobDone();
c = await clip(photo.id);
ok(c.cutout && !c.cutout.target, 'People goes back to the person cut-out');
ok(await page.locator('[data-testid=object-pick]').count() === 0, 'and the preview stops taking clicks');

// ---- 2. a video: the object is followed from the clicked frame ----
await page.evaluate(() => {
  const ed = window.__clipora.editor;
  const p = structuredClone(ed.get().project);
  const c = p.clips[0];
  c.duration = 2;
  delete c.cutout;
  // The whole picture slides left, so the ball and square move across the frame.
  c.transform.x = { value: 0, keys: [{ t: 0, v: 0.12, ease: 'linear' }, { t: 2, v: -0.12, ease: 'linear' }] };
  c.transform.scale = { value: 1.3, keys: [] };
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
const movie = Buffer.from(b64, 'base64');
ok(movie.length > 10000, `a test video with a moving ball was made (${(movie.length / 1024).toFixed(0)} KB)`);
await newProject(false);
await (await importFile('slide.mp4', 'video/mp4', movie)).evaluate((b) => b.click());
await wait(600);
await blackCanvas();
const vid = (await P()).clips.find((x) => x.kind === 'video');
await standIn();
// Where the ball and square are in the video at a time: the picture, scaled 1.3, slides from +0.12 to -0.12.
const at = (pt, t) => [0.5 + (pt[0] - 0.5) * 1.3 + 0.12 - 0.12 * t, 0.5 + (pt[1] - 0.5) * 1.3];
const vb = await pix(0.05, [at(BALL, 0.05), at(SQUARE, 0.05)]);
ok(luma(vb[0]) > 90 && luma(vb[1]) > 90, `the video shows the ball and the square (${vb.map(fmt).join(' / ')})`);
await select(vid.id);
await page.click('.insp-body button[aria-label="Remove background"]');
await jobDone();
await page.click('[data-testid=cutout-object]');
await seek(0.5);
await clickAt(at(BALL, 0.5));
await jobDone(400000);
c = await clip(vid.id);
ok(Math.abs(c.cutout.target.at - 0.5) < 0.02, `the click is kept with its frame (${c.cutout.target.at.toFixed(3)} s)`);
const vcalls = await page.evaluate(() => window.__calls);
ok(vcalls[0].prompt.points.length === 1 && !vcalls[0].prompt.box && vcalls[0].key.endsWith('@15'), 'the clicked frame is worked out first, from the click');
ok(vcalls.length >= 20 && vcalls.length <= 23, `then every third frame on to the end and back to the start (${vcalls.length} frames for 2 s)`);
const follow = vcalls.find((x) => x.key.endsWith('@45'));
const expectX = at(BALL, 1.5)[0];
// The frame is 16:9 and the video fills it, so shares of the frame are shares of the video.
ok(follow && follow.prompt.box && Math.abs(follow.prompt.points[0].x - expectX) < 0.03, `later frames start from the ball's place on the frame before (${follow?.prompt.points[0].x.toFixed(3)} near ${expectX.toFixed(3)})`);
for (const t of [0.1, 1.0, 1.85]) {
  const q = await pix(t, [at(BALL, t), at(SQUARE, t)]);
  ok(luma(q[0]) > 90 && luma(q[1]) < 8, `at ${t} s the ball is kept and the square is gone (${q.map(fmt).join(' / ')})`);
}
await seek(1.2);
ok(await page.locator('.cv-objdot').count() === 0, 'the dots show only on the clicked frame');
ok(/Picked on the frame at/.test(await page.locator('[data-testid=cutout-object-tools]').textContent()), 'the panel says which frame was clicked');
await page.click('button:has-text("Go to the picked frame")');
await wait(400);
ok(Math.abs((await page.evaluate(() => window.__clipora.getPlayhead())) - 0.5) < 0.02 && (await page.locator('.cv-objdot').count()) === 1, 'Go to the picked frame goes back to it');
await page.screenshot({ path: out + 'sc2-video.png' });

// ---- 3. the real model ----
await page.evaluate(() => { window.__clipora.objectModel.run = window.__realObject; });
// On the video: a click on the square this time.
await page.click('button:has-text("Clear")');
await wait(300);
const t0 = Date.now();
await clickAt(at(SQUARE, 0.5));
await jobDone(600000);
console.log('  real model: video cut out in', ((Date.now() - t0) / 1000).toFixed(1), 's');
ok(errs.length === 0 || console.log(errs), 'the real model ran without errors');
for (const t of [0.5, 0.1, 1.85]) {
  const q = await pix(t, [at(BALL, t), at(SQUARE, t), at([0.5, 0.12], t)]);
  ok(luma(q[1]) > 90 && luma(q[0]) < 12 && luma(q[2]) < 12, `real model at ${t} s: the square is kept, the ball and wall are gone (${q.map(fmt).join(' / ')})`);
}
await seek(0.5);
await page.screenshot({ path: out + 'sc3-real.png', clip: await page.locator('.player-frame').boundingBox() });

ok(errs.length === 0, 'no errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
