// Step 19 check: remove background.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
const doExport = process.env.SKIP_EXPORT !== '1';
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(fileURLToPath(import.meta.url));
const personPng = fs.readFileSync(path.join(here, 'fixtures', 'person.png'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(400); };
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const jobDone = () => page.waitForFunction(() => window.__clipora.cutout.get().phase === 'idle', null, { timeout: 240000 });
const setNum = async (label, v) => {
  const box = page.locator(`.insp-body input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await wait(150);
};
const select = async (id) => {
  await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'cutout' }), id);
  await wait(200);
};
// The photo is square, centred on a 16:9 frame: a point on it, as shares of the frame.
const onPic = ([ix, iy]) => [0.5 + (ix - 0.5) * (9 / 16), iy];
const rgbAt = (pt, size = 0.025) => page.evaluate(({ fx, fy, size }) => {
  const cv = document.querySelector('.player-frame canvas');
  const s = Math.max(2, Math.floor(cv.height * size));
  const d = cv.getContext('2d').getImageData(Math.floor(cv.width * fx - s / 2), Math.floor(cv.height * fy - s / 2), s, s).data;
  const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; }
  return o.map((v) => v / (d.length / 4));
}, { fx: pt[0], fy: pt[1], size });
/** Share of the photo's area that isn't black, and of it the share that's mostly the given colour. */
const coverage = (hue) => page.evaluate((hue) => {
  const cv = document.querySelector('.player-frame canvas');
  const x0 = Math.floor(cv.width * (0.5 - 9 / 32)), w = Math.floor(cv.width * (9 / 16));
  const d = cv.getContext('2d').getImageData(x0, 0, w, cv.height).data;
  let lit = 0, tinted = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] + d[i + 1] + d[i + 2] > 30) lit++;
    if (hue && d[i + 1] > 150 && d[i + 1] - d[i] > 60 && d[i + 1] - d[i + 2] > 40) tinted++;
  }
  return { lit: lit / (d.length / 4), tinted: tinted / (d.length / 4) };
}, hue ?? null);
const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const diff = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
const fmt = (c) => c.map((v) => v.toFixed(0)).join(',');
const pts = { face: [0.44, 0.25], suit: [0.3, 0.7], wall: [0.6, 0.08], flag: [0.05, 0.3] };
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

// ---- a new 16:9 project with the photo on a black background ----
await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await (await importFile('person.png', 'image/png', personPng)).evaluate((b) => b.click());
await wait(500);
let p = await P();
const photo = p.clips.find((c) => c.kind === 'image');
ok(!!photo, 'the photo is on the timeline');
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await wait(150);
await page.click('.insp-body .seg button:has-text("Color")');
await wait(200);
p = await P();
ok(p.background.kind === 'color' && p.background.color === '#000000', 'the canvas background is plain black');

const T = photo.start + 1;
await seek(T);
const before = {};
for (const [k, pt] of Object.entries(pts)) before[k] = await rgbAt(onPic(pt));
// (Firefox shows the photo's dark red flag a shade darker than Chromium does)
ok(luma(before.wall) > 40 && luma(before.flag) > 34, `before, the wall and flag behind her show (${fmt(before.wall)}, ${fmt(before.flag)})`);
await page.screenshot({ path: out + 'c0-before.png', clip: await page.locator('.player-frame').boundingBox() });

// ---- turn it on ----
await select(photo.id);
ok(await page.locator('.insp-body button[aria-label="Remove background"]').count() === 1, 'the Cutout tab has a Remove background switch');
ok((await page.locator('.insp-body').textContent()).includes('Keeps the people in the picture, or an object you click'), 'a hint says what it keeps');
ok(await page.locator('.insp-body button[aria-label="Chroma key"]').count() === 1, 'the chroma key stays in the same tab, below it');
const t0 = Date.now();
await page.click('.insp-body button[aria-label="Remove background"]');
await jobDone();
console.log('photo cut out in', ((Date.now() - t0) / 1000).toFixed(1), 's');
let a = await clip(photo.id);
ok(a.cutout && a.cutout.feather === 0.2 && a.cutout.edge === 0 && a.cutout.stroke.width === 0, 'the switch turns remove background on with soft edges and no outline');
await seek(T);
const after = {};
for (const [k, pt] of Object.entries(pts)) after[k] = await rgbAt(onPic(pt));
await page.screenshot({ path: out + 'c1-cut.png', clip: await page.locator('.player-frame').boundingBox() });
ok(luma(after.wall) < 10 && luma(after.flag) < 10, `the wall and flag behind her are gone (${fmt(after.wall)}, ${fmt(after.flag)})`);
ok(diff(after.face, before.face) < 12 && diff(after.suit, before.suit) < 12, `her face and suit stay as they were (${fmt(after.face)}, ${fmt(after.suit)})`);
const base = await coverage();
ok(base.lit > 0.25 && base.lit < 0.8, `about the person's share of the photo is kept (${(base.lit * 100).toFixed(0)}%)`);
ok(await page.locator('.insp-body button:has-text("Remove now")').count() === 0, 'nothing is left to do once it has run');

// ---- edge position and softness ----
await setNum('Edge position', -100);
await seek(T);
const inner = await coverage();
await setNum('Edge position', 100);
await seek(T);
const outer = await coverage();
ok(inner.lit < base.lit - 0.005 && outer.lit > base.lit + 0.005, `Edge position pulls the edge in and pushes it out (${(inner.lit * 100).toFixed(1)}% < ${(base.lit * 100).toFixed(1)}% < ${(outer.lit * 100).toFixed(1)}%)`);
await setNum('Edge position', 0);
await setNum('Edge softness', 0);
await seek(T);
const hard = await coverage();
await setNum('Edge softness', 100);
await seek(T);
const soft = await coverage();
await page.screenshot({ path: out + 'c2-soft.png', clip: await page.locator('.player-frame').boundingBox() });
ok(soft.lit > hard.lit + 0.003, `Edge softness feathers the edge outward (${(hard.lit * 100).toFixed(1)}% → ${(soft.lit * 100).toFixed(1)}%)`);
await setNum('Edge softness', 20);

// ---- outline ----
await page.click('.insp-body button[aria-label="Outline color #3ccf91"]');
await wait(200);
a = await clip(photo.id);
ok(a.cutout.stroke.color === '#3ccf91' && a.cutout.stroke.width === 12, 'picking an outline colour turns a 12 px outline on');
await setNum('Outline width', 30);
await seek(T);
const ring = await coverage(true);
await page.screenshot({ path: out + 'c3-outline.png', clip: await page.locator('.player-frame').boundingBox() });
const farWall = await rgbAt(onPic([0.88, 0.1]));
ok(ring.tinted > 0.02 && luma(farWall) < 10, `a green outline runs round her (${(ring.tinted * 100).toFixed(1)}% of the photo) and the wall further out stays gone (${fmt(farWall)})`);
ok(diff(await rgbAt(onPic(pts.face)), before.face) < 12, 'the outline sits behind her, not over her face');
await page.keyboard.press('Control+z');
await wait(200);
ok((await clip(photo.id)).cutout.stroke.width === 12, 'undo takes the width back');

// ---- off and undo ----
await page.click('.insp-body button[aria-label="Remove background"]');
await seek(T);
ok(!(await clip(photo.id)).cutout && luma(await rgbAt(onPic(pts.wall))) > 40, 'the switch turns it off and the wall shows again');
await page.keyboard.press('Control+z');
await wait(200);
await seek(T);
ok(!!(await clip(photo.id)).cutout && luma(await rgbAt(onPic(pts.wall))) < 10 && (await page.evaluate(() => window.__clipora.cutout.get().phase)) === 'idle',
  'undo turns it back on at once, without working it out again');

// ---- the cut-out is kept with the project ----
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await wait(1500);
await seek(T);
ok(luma(await rgbAt(onPic(pts.wall))) < 10 && diff(await rgbAt(onPic(pts.face)), before.face) < 12, 'after a reload the photo opens already cut out');
await select(photo.id);
ok(await page.locator('.insp-body button:has-text("Remove now")').count() === 0 && (await page.evaluate(() => window.__clipora.cutout.get().phase)) === 'idle', 'and it is not worked out again');

// ---- a video clip ----
if (doExport) {
  // Make a short video of the photo with the app's own export, then bring it back in as a clip.
  await page.click('.insp-body button[aria-label="Remove background"]');
  await wait(200);
  await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
  const exportVideo = async () => {
    await page.click('button:has-text("Export")');
    await page.click('.modal .seg button:has-text("720p")');
    await page.click('.modal .btn.primary:has-text("Export")');
    await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
  };
  await exportVideo();
  const b64 = await page.evaluate(async () => {
    const v = document.querySelector('.modal video');
    const buf = new Uint8Array(await (await fetch(v.src)).arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  });
  await page.click('.modal button[aria-label="Close"]');
  const mp4 = Buffer.from(b64, 'base64');
  ok(mp4.length > 10000, `a ${(mp4.length / 1024).toFixed(0)} KB test video of the photo was made`);
  p = await P();
  const end = Math.max(...p.clips.map((c) => c.start + c.duration));
  await seek(end);
  await (await importFile('moving.mp4', 'video/mp4', mp4)).evaluate((b) => b.click());
  await wait(600);
  p = await P();
  const vid = p.clips.find((c) => c.kind === 'video');
  ok(!!vid, 'the video is on the timeline');
  await select(vid.id);
  const VT = vid.start + 1.5;
  await seek(VT);
  ok(luma(await rgbAt(onPic(pts.wall))) > 40, 'the video shows the wall before');
  const t1 = Date.now();
  await page.click('.insp-body button[aria-label="Remove background"]');
  await page.waitForFunction(() => window.__clipora.cutout.get().progress > 0.05, null, { timeout: 60000 });
  ok(await page.locator('[data-testid="cutout-progress"]').count() === 1 && await page.locator(`[data-clip="${vid.id}"] .rev-progress`).count() === 1,
    'while a video is worked through, the tab and the clip show how far it has got');
  await page.screenshot({ path: out + 'c4-working.png' });
  await jobDone();
  console.log('video cut out in', ((Date.now() - t1) / 1000).toFixed(1), 's');
  for (const dt of [0.3, 1.5, 2.6]) {
    await seek(vid.start + dt);
    const w = await rgbAt(onPic(pts.wall));
    const f = await rgbAt(onPic(pts.face));
    ok(luma(w) < 14 && luma(f) > 60, `video at ${dt}s: the wall is gone (${fmt(w)}) and her face stays (${fmt(f)})`);
  }
  await page.screenshot({ path: out + 'c5-video.png', clip: await page.locator('.player-frame').boundingBox() });

  // The photo back on, then both in one export.
  await select(photo.id);
  await page.click('.insp-body button[aria-label="Remove background"]');
  await wait(200);
  ok((await page.evaluate(() => window.__clipora.cutout.get().phase)) === 'idle', 'turning the photo back on needs no new work');
  await page.evaluate((id) => window.__clipora.editor.set({ selection: [] }), vid.id);
  await exportVideo();
  const ex = await page.evaluate(async ({ times, pts, onPicSrc }) => {
    const onPic = new Function('return ' + onPicSrc)();
    const v = document.querySelector('.modal video');
    if (!v.videoWidth) await new Promise((r) => v.addEventListener('loadeddata', r, { once: true }));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d');
    const res = [];
    for (const t of times) {
      v.currentTime = t;
      await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
      g.drawImage(v, 0, 0);
      const at = (pt) => { const [fx, fy] = onPic(pt); const s = 10; const d = g.getImageData(c.width * fx - s / 2, c.height * fy - s / 2, s, s).data; const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; } return o.map((x) => x / (d.length / 4)); };
      res.push({ t, wall: at(pts.wall), face: at(pts.face) });
    }
    window.__exportFrame = c.toDataURL('image/png');
    return res;
  }, { times: [T, VT], pts, onPicSrc: onPic.toString() });
  fs.writeFileSync(out + 'c6-export-frame.png', Buffer.from((await page.evaluate(() => window.__exportFrame)).split(',')[1], 'base64'));
  for (const r of ex) ok(luma(r.wall) < 16 && luma(r.face) > 60, `the export at ${r.t.toFixed(1)}s carries the cut-out (wall ${fmt(r.wall)}, face ${fmt(r.face)})`);
  await page.click('.modal button[aria-label="Close"]');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
