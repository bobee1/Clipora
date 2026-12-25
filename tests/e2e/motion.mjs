// Step 22 check: stabilize, smooth slow motion and motion blur.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
const doExport = process.env.SKIP_EXPORT !== '1';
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
  // Wait for the videos to land on their frames, then for one more draw.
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
/** Red on a canvas: centre (shares), amount, and the box it fills (shares). */
const RED = (cv) => {
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let n = 0, sx = 0, sy = 0, x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1, soft = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (r - g > 40 && r - b > 40) {
      const k = i / 4, x = k % cv.width, y = Math.floor(k / cv.width);
      soft++;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      if (r > 170 && g < 80 && b < 80) { n++; sx += x; sy += y; }
    }
  }
  // The unbroken run of red through the centre, across and down, in pixels: stray specks elsewhere don't count.
  const isRed = (x, y) => { const i = (y * cv.width + x) * 4; return d[i] - d[i + 1] > 40 && d[i] - d[i + 2] > 40; };
  let rw = 0, rh = 0;
  if (n) {
    const cx = Math.round(sx / n), cy = Math.round(sy / n);
    let a = cx, b = cx; while (a > 0 && isRed(a - 1, cy)) a--; while (b < cv.width - 1 && isRed(b + 1, cy)) b++;
    let u = cy, v = cy; while (u > 0 && isRed(cx, u - 1)) u--; while (v < cv.height - 1 && isRed(cx, v + 1)) v++;
    rw = b - a + 1; rh = v - u + 1;
  }
  return { x: n ? sx / n / cv.width : -1, y: n ? sy / n / cv.height : -1, share: n / (cv.width * cv.height), soft: soft / (cv.width * cv.height), bw: (x1 - x0 + 1) / cv.width, bh: (y1 - y0 + 1) / cv.height, rw, rh };
};
const redAt = () => page.evaluate((src) => new Function('return ' + src)()(document.querySelector('.player-frame canvas')), RED.toString());
const exportMp4 = async () => {
  await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 400000 });
};
const exportedBytes = async () => {
  const b64 = await page.evaluate(async () => {
    const v = document.querySelector('.modal video');
    const buf = new Uint8Array(await (await fetch(v.src)).arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  });
  await page.click('.modal button[aria-label="Close"]');
  return Buffer.from(b64, 'base64');
};
/** Red in the exported video at each time. */
const redInExport = (times) =>
  page.evaluate(async ({ times, src }) => {
    const f = new Function('return ' + src)();
    const v = document.querySelector('.modal video');
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    const outs = [];
    for (const t of times) {
      await new Promise((r) => { v.addEventListener('seeked', r, { once: true }); v.currentTime = t; });
      c.getContext('2d', { willReadFrequently: true }).drawImage(v, 0, 0);
      outs.push(f(c));
    }
    return outs;
  }, { times, src: RED.toString() });
const jitter = (xs) => { let s = 0; for (let i = 1; i < xs.length; i++) s += Math.abs(xs[i] - xs[i - 1]); return s / (xs.length - 1); };

// =============== stabilize ===============
await page.goto(URL);
await newProject(true);
// A busy picture with a red mark in the middle, shaken on every frame with keyframes.
const scene = await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 1600; c.height = 900;
  const g = c.getContext('2d');
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#5b6470'; g.fillRect(0, 0, 1600, 900);
  for (let i = 0; i < 900; i++) {
    const v = Math.floor(rnd() * 200) + 30;
    g.fillStyle = `rgb(${v},${Math.floor(v * (0.7 + rnd() * 0.5))},${Math.floor(v * (0.6 + rnd() * 0.6))})`;
    g.fillRect(rnd() * 1600, rnd() * 900, 8 + rnd() * 60, 8 + rnd() * 60);
  }
  g.fillStyle = '#e01818'; g.beginPath(); g.arc(800, 450, 34, 0, Math.PI * 2); g.fill();
  return c.toDataURL('image/png');
});
await (await importFile('busy.png', 'image/png', Buffer.from(scene.split(',')[1], 'base64'))).evaluate((b) => b.click());
await wait(400);
await page.evaluate(() => {
  const ed = window.__clipora.editor;
  const p = structuredClone(ed.get().project);
  const c = p.clips[0];
  c.duration = 2;
  c.transform.scale = { value: 1.3 };
  const kx = [], ky = [];
  for (let i = 0; i <= 60; i++) {
    const t = i / 30;
    kx.push({ t, v: 0.03 * Math.sin(i * 2.7) + 0.012 * Math.sin(i * 0.9), ease: 'hold' });
    ky.push({ t, v: 0.025 * Math.cos(i * 3.3), ease: 'hold' });
  }
  c.transform.x = { value: 0, keys: kx };
  c.transform.y = { value: 0, keys: ky };
  ed.set({ project: p, selection: [] });
});
await exportMp4();
const shaky = await exportedBytes();
ok(shaky.length > 20000, `a shaky test video was made (${(shaky.length / 1024).toFixed(0)} KB)`);

await newProject(false);
await (await importFile('shaky.mp4', 'video/mp4', shaky)).evaluate((b) => b.click());
await wait(600);
let p = await P();
const sv = p.clips.find((c) => c.kind === 'video');
const track = async () => {
  const xs = [], ys = [];
  for (let i = 0; i < 24; i++) {
    await seek(0.4 + i / 30);
    const r = await redAt();
    xs.push(r.x); ys.push(r.y);
  }
  return { xs, ys, j: jitter(xs) + jitter(ys) };
};
const before = await track();
ok(before.j > 0.02, `the shaky video jumps about ${(before.j * 100).toFixed(1)}% of the frame each frame`);
await select(sv.id);
ok(await page.locator('.insp-body h4:has-text("Stabilize")').count() === 1, 'the Video tab has a Stabilize section');
ok(await page.locator('.insp-body h4:has-text("Motion blur")').count() === 1, 'and a Motion blur section');
const ts = Date.now();
await page.click('.insp-body button[aria-label="Stabilize"]');
await page.waitForFunction(() => window.__clipora.stabilize.get().phase === 'working', null, { timeout: 8000 }).catch(() => {});
const sawProgress = await page.locator('[data-testid=stab-progress]').count();
await page.waitForFunction(() => window.__clipora.stabilize.get().phase === 'idle', null, { timeout: 240000 });
console.log('measured in', ((Date.now() - ts) / 1000).toFixed(1), 's');
let a = await clip(sv.id);
const steps = await page.evaluate((m) => window.__clipora.stepCount(m), sv.mediaId);
ok(a.stabilize === 'recommended' && sawProgress === 1, 'switching it on picks Recommended and shows the measuring progress');
ok(steps >= 55, `the motion of ${steps} frame steps was measured`);
ok(await page.locator('.insp-body [aria-label="Stabilize level"] button[aria-checked="true"]:has-text("Recommended")').count() === 1, 'the level buttons show Recommended');
const after = await track();
ok(after.j < before.j * 0.35, `stabilized, the mark moves ${(after.j * 100).toFixed(2)}% a frame instead of ${(before.j * 100).toFixed(2)}%`);
ok(after.xs.every((x) => x > 0.3 && x < 0.7), 'the mark stays near the middle');
await page.screenshot({ path: out + 'm1-stabilized.png', clip: await page.locator('.player-frame').boundingBox() });
const zoomOf = (lv) => page.evaluate(({ m, lv }) => window.__clipora.stabilizeAt(m, lv, 1).zoom, { m: sv.mediaId, lv });
const zr = await zoomOf('recommended'), zl = await zoomOf('least'), zm = await zoomOf('most');
ok(zl <= 1.0601 && zr <= 1.1201 && zm <= 1.2201 && zl <= zr + 0.002 && zr <= zm + 0.002, `each level keeps its crop: least ${zl.toFixed(3)}, recommended ${zr.toFixed(3)}, most ${zm.toFixed(3)}`);
await page.click('.insp-body [aria-label="Stabilize level"] button:has-text("Most stable")');
await wait(200);
a = await clip(sv.id);
ok(a.stabilize === 'most' && (await page.evaluate(() => window.__clipora.stabilize.get().phase)) === 'idle', 'Most stable switches at once, with no new measuring');
const most = await track();
ok(most.j <= after.j * 1.3 + 0.002, `Most stable holds as steady (${(most.j * 100).toFixed(2)}%)`);
await page.click('.insp-body [aria-label="Stabilize level"] button:has-text("Least crop")');
await wait(200);
const least = await track();
ok(least.j < before.j * 0.6, `Least crop still takes out most of the shake (${(least.j * 100).toFixed(2)}%)`);
await page.click('.insp-body button[aria-label="Stabilize"]');
await wait(200);
ok(!(await clip(sv.id)).stabilize, 'switching it off takes it away');
await seek(0.4 + 5 / 30);
const offAt = await redAt();
ok(Math.abs(offAt.x - before.xs[5]) < 0.01, 'and the picture shakes as before');
await page.keyboard.press('Control+z');
await wait(250);
ok((await clip(sv.id)).stabilize === 'least', 'undo brings it back');
await page.click('.insp-body [aria-label="Stabilize level"] button:has-text("Recommended")');
await wait(200);

// Kept after a reload: no new measuring.
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await wait(1500);
ok((await page.evaluate((m) => window.__clipora.stepCount(m), sv.mediaId)) >= 55, 'after a reload the measured motion is still known');
await select(sv.id);
await wait(500);
ok((await page.evaluate(() => window.__clipora.stabilize.get().phase)) === 'idle', 'and nothing is measured again');
const reloaded = await track();
ok(reloaded.j < before.j * 0.35, `the clip opens stabilized (${(reloaded.j * 100).toFixed(2)}%)`);

if (doExport) {
  await exportMp4();
  const ex = await redInExport(Array.from({ length: 16 }, (_, i) => 0.4 + (i + 0.5) / 30));
  const ej = jitter(ex.map((r) => r.x)) + jitter(ex.map((r) => r.y));
  ok(ex.every((r) => r.share > 0) && ej < before.j * 0.4, `the 720p export is steady too (${(ej * 100).toFixed(2)}% a frame)`);
  await page.click('.modal button[aria-label="Close"]');
}

// =============== smooth slow motion ===============
await newProject(false);
const grey = await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
  const g = c.getContext('2d'); g.fillStyle = '#7a7d85'; g.fillRect(0, 0, 1280, 720);
  return c.toDataURL('image/png');
});
await (await importFile('grey.png', 'image/png', Buffer.from(grey.split(',')[1], 'base64'))).evaluate((b) => b.click());
await wait(300);
const dot = await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 200; c.height = 200;
  const g = c.getContext('2d'); g.fillStyle = '#e02020'; g.beginPath(); g.arc(100, 100, 96, 0, Math.PI * 2); g.fill();
  return c.toDataURL('image/png');
});
await (await importFile('dot.png', 'image/png', Buffer.from(dot.split(',')[1], 'base64'))).evaluate((b) => b.click());
await wait(300);
await page.evaluate(() => {
  const ed = window.__clipora.editor;
  const p = structuredClone(ed.get().project);
  const grey = p.clips.find((c) => c.name === 'grey');
  const ball = p.clips.find((c) => c.name === 'dot');
  grey.start = 0; grey.duration = 1.5;
  const tr = { id: 't_ball', kind: 'overlay', locked: false, hidden: false, muted: false };
  p.tracks.unshift(tr);
  ball.trackId = tr.id; ball.start = 0; ball.duration = 1.5;
  ball.transform.scale = { value: 0.09 };
  ball.transform.x = { value: -0.45, keys: [{ t: 0, v: -0.45, ease: 'linear' }, { t: 1.5, v: 0.45, ease: 'linear' }] };
  ed.set({ project: p, selection: [] });
});
await exportMp4();
const ballMp4 = await exportedBytes();
await newProject(false);
await (await importFile('ball.mp4', 'video/mp4', ballMp4)).evaluate((b) => b.click());
await wait(600);
p = await P();
const bv = p.clips.find((c) => c.kind === 'video');
const origMedia = bv.mediaId;
await select(bv.id, 'speed');
ok(await page.locator('.insp-body h4:has-text("Smooth slow-mo")').count() === 1, 'the Speed tab has a Smooth slow-mo section');
ok(await page.locator('.insp-body button[aria-label="Smooth slow-mo"][disabled]').count() === 1, 'it waits until the clip is slowed');
await page.click('.insp-body [aria-label="Quick speeds"] button:has-text("0.5×")');
await wait(300);
a = await clip(bv.id);
ok(Math.abs(a.speed - 0.5) < 1e-6 && Math.abs(a.duration - 3) < 0.05, 'the clip plays at 0.5× and lasts 3 s');
const run = async (t0) => {
  const rs = [];
  for (let i = 0; i < 10; i++) {
    await seek(t0 + i / 30);
    // the preview can show the frame a moment late on a busy machine: read until two reads agree
    let r = await redAt();
    for (let k = 0; k < 10; k++) {
      await page.waitForTimeout(80);
      const r2 = await redAt();
      if (Math.abs(r2.x - r.x) < 0.0015) break;
      r = r2;
    }
    rs.push(r);
  }
  return rs;
};
const distinct = (rs) => new Set(rs.map((r) => Math.round(r.x * 400))).size;
const plain = await run(1.0);
ok(distinct(plain) <= 6, `without smoothing the ball holds each frame twice (${distinct(plain)} places in 10 frames)`);
const tp = Date.now();
await page.click('.insp-body button[aria-label="Smooth slow-mo"]');
await page.waitForFunction(() => window.__clipora.processing.get().phase === 'working', null, { timeout: 8000 }).catch(() => {});
const sawSmooth = await page.locator('[data-testid=smooth-progress]').count();
await page.waitForFunction(() => window.__clipora.processing.get().phase === 'idle', null, { timeout: 300000 });
console.log('smoothed in', ((Date.now() - tp) / 1000).toFixed(1), 's');
a = await clip(bv.id);
ok(sawSmooth === 1 && a.smooth === 'flow' && a.processed?.smooth === 'flow' && a.processed.fps === 60 && a.mediaId !== origMedia, `switching it on makes a 60 fps optical-flow copy (${a.processed?.fps} fps)`);
ok(a.processed.mediaId === origMedia && Math.abs(a.duration - 3) < 0.05, 'the clip keeps its length and remembers its original');
const flow = await run(1.0);
// The copy's own frames at the same moments, read straight from the file: tells a bad copy from a slow preview.
const own = await page.evaluate(async ({ url, times, red }) => {
  const v = document.createElement('video'); v.muted = true; v.src = url;
  await new Promise((r) => (v.onloadeddata = r));
  const cv = document.createElement('canvas'); cv.width = v.videoWidth; cv.height = v.videoHeight;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const f = new Function('return ' + red)();
  const xs = [];
  for (const t of times) {
    await new Promise((r) => { v.onseeked = r; v.currentTime = t; });
    g.drawImage(v, 0, 0); xs.push(f(cv).x);
  }
  return xs;
}, { url: await page.evaluate((m) => window.__clipora.mediaUrl(m), a.mediaId), times: Array.from({ length: 10 }, (_, i) => a.inPoint + (1.0 + i / 30 - a.start) * a.speed + 2e-4), red: RED.toString() });
console.log('copy frames x:', own.map((x) => (x * 100).toFixed(1)).join(' '), '| preview x:', flow.map((r) => (r.x * 100).toFixed(1)).join(' '));
const dx = flow.slice(1).map((r, i) => r.x - flow[i].x);
ok(distinct(flow) >= 9, `with optical flow the ball moves on every frame (${distinct(flow)} places in 10 frames)`);
ok(dx.every((d) => d > 0.004 && d < 0.018), `in even steps (${dx.map((d) => (d * 100).toFixed(1)).join(', ')}% of the width)`);
const sharp = plain[0].share;
ok(flow.every((r) => r.share > sharp * 0.75), `the in-between balls stay solid (${Math.min(...flow.map((r) => r.share / sharp)).toFixed(2)} of a real frame's red at least)`);
await page.screenshot({ path: out + 'm2-flow.png', clip: await page.locator('.player-frame').boundingBox() });
await page.click('.insp-body [aria-label="Smoothing"] button:has-text("Frame blending")');
await page.waitForFunction(() => window.__clipora.processing.get().phase === 'working', null, { timeout: 8000 }).catch(() => {});
await page.waitForFunction(() => window.__clipora.processing.get().phase === 'idle', null, { timeout: 300000 });
a = await clip(bv.id);
ok(a.processed?.smooth === 'blend' && a.processed.mediaId === origMedia, 'Frame blending makes a blended copy from the same original');
const blend = await run(1.0);
const ghost = Math.min(...blend.map((r) => r.share / sharp));
ok(ghost < 0.75 && distinct(blend) >= 8, `blending fades between frames (the faintest frame has ${ghost.toFixed(2)} of the solid red)`);
await page.click('.insp-body [aria-label="Smoothing"] button:has-text("Optical flow")');
await page.waitForFunction(() => window.__clipora.processing.get().phase === 'idle', null, { timeout: 300000 });
await wait(300);
a = await clip(bv.id);
ok(a.processed?.smooth === 'flow' && (await page.evaluate(() => window.__clipora.processing.get().phase)) === 'idle', 'going back to Optical flow reuses the copy already made');
await page.click('.insp-body button[aria-label="Smooth slow-mo"]');
await wait(300);
a = await clip(bv.id);
ok(!a.smooth && !a.processed && a.mediaId === origMedia && Math.abs(a.inPoint) < 1e-6, 'switching it off goes back to the original video');
await page.keyboard.press('Control+z');
await wait(300);
a = await clip(bv.id);
ok(a.smooth === 'flow' && a.processed?.smooth === 'flow', 'undo brings the smooth copy back');
await page.click('button[aria-label="Reverse"]');
await wait(300);
ok((await clip(bv.id)).processed && !(await clip(bv.id)).reversed, 'a smoothed clip asks for smoothing to be off before it reverses');

if (doExport) {
  await exportMp4();
  const ex = await redInExport(Array.from({ length: 10 }, (_, i) => 1.0 + (i + 0.5) / 30));
  ok(new Set(ex.map((r) => Math.round(r.x * 400))).size >= 9, `the 720p export moves on every frame too (${new Set(ex.map((r) => Math.round(r.x * 400))).size} places in 10 frames: ${ex.map((r) => r.x.toFixed(3)).join(' ')})`);
  await page.click('.modal button[aria-label="Close"]');
}

// =============== motion blur ===============
await select(bv.id, 'speed');
await page.click('.insp-body button[aria-label="Smooth slow-mo"]');
await wait(300);
await page.click('.insp-body [aria-label="Quick speeds"] button:has-text("1×")');
await wait(300);
a = await clip(bv.id);
ok(a.speed === 1 && !a.processed, 'back at 1× on the original');
await seek(0.75);
const still = await redAt();
await select(bv.id, 'video');
await page.click('.insp-body button[aria-label="Motion blur"]');
await page.waitForFunction(() => window.__clipora.processing.get().phase === 'working', null, { timeout: 8000 }).catch(() => {});
await page.waitForFunction(() => window.__clipora.processing.get().phase === 'idle', null, { timeout: 300000 });
a = await clip(bv.id);
ok(a.motionBlur?.amount === 50 && a.processed?.blur?.direction === 'both' && a.mediaId !== origMedia, 'Motion blur makes a blurred copy with Blur 50, Blend 100, both ways');
await seek(0.75);
const blurred = await redAt();
const ratio0 = still.rw / Math.max(1, still.rh), ratio1 = blurred.rw / Math.max(1, blurred.rh);
ok(ratio1 > ratio0 * 1.3, `the moving ball is smeared along its path (width to height ${ratio0.toFixed(2)} → ${ratio1.toFixed(2)})`);
ok(Math.abs(blurred.y - still.y) < 0.02 || blurred.y < 0, 'and not up or down');
await page.screenshot({ path: out + 'm3-blur.png', clip: await page.locator('.player-frame').boundingBox() });
await page.click('.insp-body [aria-label="Blur direction"] button:has-text("Forward")');
await wait(300);
ok(await page.locator('.insp-body button:has-text("Apply motion blur")').count() === 1, 'changing a setting offers Apply motion blur');
await page.click('.insp-body button:has-text("Apply motion blur")');
await page.waitForFunction(() => window.__clipora.processing.get().phase === 'working', null, { timeout: 8000 }).catch(() => {});
await page.waitForFunction(() => window.__clipora.processing.get().phase === 'idle', null, { timeout: 300000 });
a = await clip(bv.id);
ok(a.processed?.blur?.direction === 'forward' && (await page.locator('.insp-body button:has-text("Apply motion blur")').count()) === 0, 'applying makes the forward blur');
await seek(0.75);
const fwd = await redAt();
ok(fwd.rw / Math.max(1, fwd.rh) > ratio0 * 1.2, `forward blur smears too (${(fwd.rw / Math.max(1, fwd.rh)).toFixed(2)})`);
await page.click('.insp-body button[aria-label="Motion blur"]');
await wait(300);
a = await clip(bv.id);
ok(!a.motionBlur && !a.processed && a.mediaId === origMedia, 'switching it off goes back to the sharp original');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
