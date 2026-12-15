// Step 20 check: auto reframe.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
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
const jobDone = () => page.waitForFunction(() => window.__clipora.reframe.get().phase === 'idle', null, { timeout: 240000 });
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
/** Centre of the red on the preview, as shares of the frame, and how much red there is. */
const redAt = () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let n = 0, sx = 0, sy = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 160 && d[i + 1] < 90 && d[i + 2] < 90) { const k = i / 4; n++; sx += k % cv.width; sy += Math.floor(k / cv.width); }
  return n ? { x: sx / n / cv.width, y: sy / n / cv.height, share: n / (cv.width * cv.height), w: cv.width, h: cv.height } : { x: -1, y: -1, share: 0, w: cv.width, h: cv.height };
});
const exportMp4 = async () => {
  await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
};

// ---- a test video: a red ball crossing a grey frame from left to right ----
await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
const ball = await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 1920; c.height = 1080;
  const g = c.getContext('2d');
  g.fillStyle = '#7a7d85'; g.fillRect(0, 0, 1920, 1080);
  return c.toDataURL('image/png');
});
await (await importFile('grey.png', 'image/png', Buffer.from(ball.split(',')[1], 'base64'))).evaluate((b) => b.click());
await wait(400);
// The ball: a small red picture on an overlay track, moving across with keyframes.
const dot = await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 200; c.height = 200;
  const g = c.getContext('2d');
  g.fillStyle = '#e02020'; g.beginPath(); g.arc(100, 100, 96, 0, Math.PI * 2); g.fill();
  return c.toDataURL('image/png');
});
await (await importFile('dot.png', 'image/png', Buffer.from(dot.split(',')[1], 'base64'))).evaluate((b) => b.click());
await wait(400);
await page.evaluate(() => {
  const ed = window.__clipora.editor;
  const p = structuredClone(ed.get().project);
  const grey = p.clips.find((c) => c.name === 'grey');
  const ball = p.clips.find((c) => c.name === 'dot');
  grey.start = 0;
  const tr = { id: 't_ball', kind: 'overlay', locked: false, hidden: false, muted: false };
  p.tracks.unshift(tr);
  ball.trackId = tr.id;
  ball.start = 0;
  ball.duration = grey.duration;
  ball.transform.scale = { value: 0.1 };
  ball.transform.x = { value: -0.35, keys: [{ t: 0, v: -0.35, ease: 'linear' }, { t: grey.duration, v: 0.35, ease: 'linear' }] };
  ed.set({ project: p, selection: [] });
});
await wait(300);
let p = await P();
const greyClip = p.clips.find((c) => c.trackId !== 't_ball' && c.kind === 'image');
await seek(0.2);
const r0 = await redAt();
await seek(greyClip.duration - 0.2);
const r1 = await redAt();
ok(r0.share > 0.002 && r0.x < 0.25 && r1.x > 0.75, `the test scene has a red ball crossing the frame (${r0.x.toFixed(2)} → ${r1.x.toFixed(2)})`);
await exportMp4();
const b64 = await page.evaluate(async () => {
  const v = document.querySelector('.modal video');
  const buf = new Uint8Array(await (await fetch(v.src)).arrayBuffer());
  let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
});
await page.click('.modal button[aria-label="Close"]');
const mp4 = Buffer.from(b64, 'base64');

// ---- the video in a fresh project ----
await page.click('button[aria-label="Back to projects"]');
await page.waitForSelector('.ratio-pick', { timeout: 20000 });
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor' && window.__clipora.editor.get().project.clips.length === 0, null, { timeout: 20000 });
await wait(400);
await (await importFile('ball.mp4', 'video/mp4', mp4)).evaluate((b) => b.click());
await wait(600);
p = await P();
const vid = p.clips.find((c) => c.kind === 'video');
ok(!!vid && p.ratio === '16:9', `a ${(mp4.length / 1024).toFixed(0)} KB video of the ball is on a 16:9 timeline`);
await select(vid.id);
ok(await page.locator('.insp-body h4:has-text("Auto reframe")').count() === 1, 'the Video tab has an Auto reframe section');
ok(await page.locator('.insp-body [aria-label="Reframe to"] button.on:has-text("9:16")').count() === 1, 'it offers 9:16 first for a 16:9 project');
await page.click('.insp-body [aria-label="Motion speed"] button:has-text("Fast")');
const t0 = Date.now();
await page.click('.insp-body .reframe button:has-text("Reframe")');
await page.waitForFunction(() => window.__clipora.reframe.get().phase === 'working', null, { timeout: 5000 }).catch(() => {});
await jobDone();
console.log('reframed in', ((Date.now() - t0) / 1000).toFixed(1), 's');
p = await P();
let a = p.clips.find((c) => c.id === vid.id);
ok(p.ratio === '9:16' && p.width === 1080 && p.height === 1920, 'the canvas is now 9:16');
const cover = (1920 / 720) / (1080 / 1280);
ok(a.reframe?.speed === 'fast' && Math.abs(a.transform.scale.value - cover) < 0.01, `the clip fills the tall canvas (scale ${a.transform.scale.value.toFixed(2)})`);
ok((a.transform.x.keys?.length ?? 0) >= 2, `the clip moves with ${(a.transform.x.keys?.length ?? 0)} position keyframes`);
const xs = [];
for (const dt of [0.4, vid.duration / 2, vid.duration - 0.4]) {
  await seek(vid.start + dt);
  const r = await redAt();
  xs.push(r.x);
  ok(r.share > 0.001 && Math.abs(r.x - 0.5) < 0.1, `at ${dt.toFixed(1)}s the ball stays in view near the middle (${r.x.toFixed(2)})`);
}
await page.screenshot({ path: out + 'r1-reframed.png', clip: await page.locator('.player-frame').boundingBox() });

// ---- remove, undo ----
await page.click('.insp-body .reframe button:has-text("Remove reframe")');
await wait(200);
a = await clip(vid.id);
ok(!a.reframe && a.transform.scale.value === 1 && !a.transform.x.keys, 'Remove reframe puts the clip back to fit, centred');
await seek(vid.start + 0.4);
const off = await redAt();
ok(off.share > 0 && off.x < 0.3, `without it the ball starts well left of the middle (${off.x.toFixed(2)})`);
await page.keyboard.press('Control+z');
await wait(200);
ok(!!(await clip(vid.id)).reframe, 'undo brings the reframe back');

// ---- a photo: the person comes to the middle ----
await seek(vid.start + vid.duration);
await (await importFile('person.png', 'image/png', personPng)).evaluate((b) => b.click());
await wait(500);
p = await P();
const photo = p.clips.find((c) => c.kind === 'image');
await select(photo.id);
await page.click('.insp-body [aria-label="Reframe to"] button:has-text("9:16")');
await page.click('.insp-body .reframe button:has-text("Reframe")');
await jobDone();
a = await clip(photo.id);
// Her face is left of the photo's centre, at about 0.44 of its width: the photo moves right to bring her in.
ok(a.reframe && a.transform.x.value > 0.04 && Math.abs(a.transform.scale.value - 16 / 9) < 0.01, `the photo is filled and moved toward her (x ${a.transform.x.value.toFixed(3)})`);
await seek(photo.start + 1);
await page.screenshot({ path: out + 'r2-photo.png', clip: await page.locator('.player-frame').boundingBox() });

// ---- every clip at once ----
await page.click('.insp-body [aria-label="Reframe to"] button:has-text("1:1")');
await page.click('.insp-body .reframe input[type="checkbox"]');
await page.click('.insp-body .reframe button:has-text("Reframe")');
await jobDone();
p = await P();
ok(p.ratio === '1:1' && p.clips.filter((c) => c.kind === 'video' || c.kind === 'image').every((c) => c.reframe), 'Every video and photo clip reframes the whole project to 1:1');
await page.keyboard.press('Control+z');
await wait(200);
p = await P();
ok(p.ratio === '9:16', 'one undo takes the whole change back');

if (doExport) {
  await exportMp4();
  const ex = await page.evaluate(async (times) => {
    const v = document.querySelector('.modal video');
    if (!v.videoWidth) await new Promise((r) => v.addEventListener('loadeddata', r, { once: true }));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d');
    const res = [];
    for (const t of times) {
      v.currentTime = t;
      await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
      g.drawImage(v, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let n = 0, sx = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 160 && d[i + 1] < 90 && d[i + 2] < 90) { n++; sx += (i / 4) % c.width; }
      res.push({ t, x: n ? sx / n / c.width : -1, w: c.width, h: c.height });
    }
    return res;
  }, [vid.start + 0.4, vid.start + vid.duration - 0.4]);
  for (const r of ex) ok(r.h > r.w && Math.abs(r.x - 0.5) < 0.1, `the tall export at ${r.t.toFixed(1)}s keeps the ball near the middle (${r.x.toFixed(2)}, ${r.w}x${r.h})`);
  await page.click('.modal button[aria-label="Close"]');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
