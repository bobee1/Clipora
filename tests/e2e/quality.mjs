// Step 39 check: video quality reduces noise, removes flicker and enhances detail in a processed copy.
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
const exportBytes = async () => {
  await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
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
  return Buffer.from(b64, 'base64');
};
const toast = () => page.evaluate(() => document.querySelector('.toast')?.textContent ?? '');
/** A picture made in the page: soft shading with a few shapes and fine stripes, as PNG bytes. */
const makePic = async () => Buffer.from((await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 1280, 720); gr.addColorStop(0, '#5a6a80'); gr.addColorStop(1, '#a08a70');
  g.fillStyle = gr; g.fillRect(0, 0, 1280, 720);
  g.fillStyle = '#d8d0c0'; g.fillRect(200, 200, 300, 220);
  g.fillStyle = '#304050'; g.beginPath(); g.arc(900, 360, 140, 0, Math.PI * 2); g.fill();
  for (let x = 560; x < 760; x += 6) { g.fillStyle = 'rgba(40,40,40,0.35)'; g.fillRect(x, 480, 3, 160); }
  return c.toDataURL('image/png');
})).split(',')[1], 'base64');
/** For a media file: per frame over a stretch, the brightness, and the fine detail (difference from its neighbours). */
const filmStats = (mediaId, from, to, fps) => page.evaluate(async ({ mediaId, from, to, fps }) => {
  const v = document.createElement('video');
  v.muted = true; v.src = window.__clipora.mediaUrl(mediaId);
  await new Promise((r) => (v.onloadeddata = r));
  const W = 320, H = 180;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  const lumas = [], hf = [], frames = [];
  for (let t = from; t < to - 1e-6; t += 1 / fps) {
    v.currentTime = t + 0.5 / fps;
    await new Promise((r) => (v.onseeked = r));
    g.drawImage(v, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data;
    const L = new Float32Array(W * H);
    let s = 0;
    for (let i = 0; i < W * H; i++) { L[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; s += L[i]; }
    lumas.push(s / (W * H));
    let e = 0, n = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      e += Math.abs(L[i] - (L[i - 1] + L[i + 1] + L[i - W] + L[i + W]) / 4); n++;
    }
    hf.push(e / n);
    frames.push(L);
  }
  // Change from one frame to the next, after taking out each frame's overall brightness.
  let td = 0, tn = 0;
  for (let k = 1; k < frames.length; k++) {
    const a = frames[k - 1], b = frames[k], da = lumas[k - 1], db = lumas[k];
    for (let i = 0; i < a.length; i += 7) { td += Math.abs(a[i] - da - (b[i] - db)); tn++; }
  }
  const mean = lumas.reduce((x, y) => x + y, 0) / lumas.length;
  const sd = Math.sqrt(lumas.reduce((x, y) => x + (y - mean) ** 2, 0) / lumas.length);
  return { mean, flicker: sd, detail: hf.reduce((x, y) => x + y, 0) / hf.length, temporal: td / tn, n: lumas.length };
}, { mediaId, from, to, fps });
const fmt = (s) => `brightness ${s.mean.toFixed(1)}, flicker ${s.flicker.toFixed(2)}, frame-to-frame ${s.temporal.toFixed(2)}, detail ${s.detail.toFixed(2)}`;

await page.goto(URL);
await newProject(true);
// A still picture with grain (noise that changes every frame) and brightness that jumps every other frame.
await (await importFile('still.png', 'image/png', await makePic())).evaluate((b) => b.click());
await wait(400);
await page.evaluate(() => {
  const ed = window.__clipora.editor;
  const p = structuredClone(ed.get().project);
  const c = p.clips.find((x) => x.kind === 'image');
  c.start = 0; c.duration = 2;
  const keys = [];
  for (let k = 0; k < 60; k += 2) keys.push({ t: k / 30, v: (k / 2) % 2 ? 0.12 : -0.12, ease: 'hold' });
  c.adjust = { grain: { value: 0.9 }, exposure: { value: -0.12, keys } };
  ed.set({ project: p, selection: [] });
});
const film = await exportBytes();
ok(film.length > 20000, `a noisy, flickering test video was made (${(film.length / 1024).toFixed(0)} KB)`);
await newProject(false);
await (await importFile('noisy.mp4', 'video/mp4', film)).evaluate((b) => b.click());
await wait(600);
let p = await P();
const vid = p.clips.find((c) => c.kind === 'video');
const orig = vid.mediaId;
const fps = p.fps;
const s0 = await filmStats(orig, 0.3, 1.7, fps);
console.log('original:', fmt(s0));
await select(vid.id, 'video');
ok(await page.locator('[data-testid=quality-section]').count() === 1, 'a video clip has a Video quality section');
ok(await page.locator('[data-testid=quality-apply]').isDisabled(), 'Apply waits until something is chosen');
await page.locator('[data-testid=quality-section] input[aria-label="Reduce noise"]').fill('80');
await page.locator('[data-testid=quality-section] [role=switch][aria-label="Remove flicker"]').click();
await page.click('[data-testid=quality-apply]');
await page.waitForFunction(() => window.__clipora.processing.get().phase === 'working', null, { timeout: 8000 }).catch(() => {});
ok(await page.locator('[data-testid=quality-progress]').count() === 1, 'it shows its progress while it works');
const t0 = Date.now();
await page.waitForFunction((id) => { const c = window.__clipora.editor.get().project.clips.find((x) => x.id === id); return c.processed && window.__clipora.processing.get().phase === 'idle'; }, vid.id, { timeout: 300000 });
console.log(`processed in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
let c = await clip(vid.id);
ok(c.quality?.denoise === 80 && c.quality.deflicker && !c.quality.enhance, 'the clip keeps its quality settings');
ok(c.processed.mediaId === orig && c.mediaId !== orig, 'the clip now plays a cleaned copy and remembers the original');
const s1 = await filmStats(c.mediaId, 0.3 - c.processed.from + c.processed.inPoint - c.inPoint + c.inPoint, 1.7 - c.processed.from, fps);
console.log('cleaned: ', fmt(s1));
ok(s1.temporal < s0.temporal * 0.6, `noise from frame to frame is cut by more than 40% (${s0.temporal.toFixed(2)} to ${s1.temporal.toFixed(2)})`);
ok(s1.flicker < s0.flicker * 0.35, `the flicker is mostly gone (${s0.flicker.toFixed(2)} to ${s1.flicker.toFixed(2)})`);
ok(Math.abs(s1.mean - s0.mean) < 6, `the overall brightness stays (${s0.mean.toFixed(1)} and ${s1.mean.toFixed(1)})`);
ok(Math.abs(c.duration - vid.duration) < 1e-6 && Math.abs(c.start - vid.start) < 1e-6, 'the clip keeps its place and length');
ok(await page.locator('[data-testid=quality-section]').textContent().then((t) => t.includes('Applied')), 'the section says it is applied');
// Undo and redo.
await page.keyboard.press('Control+z');
await wait(300);
c = await clip(vid.id);
ok(!c.quality && c.mediaId === orig, 'undo puts the clip back on the original');
await page.keyboard.press('Control+Shift+z');
await wait(300);
c = await clip(vid.id);
ok(c.quality && c.mediaId !== orig, 'redo brings the cleaned copy back');

// Enhance alone gives more fine detail than the original.
await select(vid.id, 'video');
await page.locator('[data-testid=quality-section] input[aria-label="Reduce noise"]').fill('0');
await page.locator('[data-testid=quality-section] [role=switch][aria-label="Remove flicker"]').click();
await page.locator('[data-testid=quality-section] [role=switch][aria-label="Enhance"]').click();
await page.click('[data-testid=quality-apply]');
await page.waitForFunction((id) => { const c = window.__clipora.editor.get().project.clips.find((x) => x.id === id); return c.quality?.enhance && !c.quality.deflicker && c.processed && window.__clipora.processing.get().phase === 'idle'; }, vid.id, { timeout: 300000 });
c = await clip(vid.id);
const s2 = await filmStats(c.mediaId, 0.3 - c.processed.from, 1.7 - c.processed.from, fps);
console.log('enhanced:', fmt(s2));
ok(s2.detail > s0.detail * 1.15, `enhance brings out fine detail (${s0.detail.toFixed(2)} to ${s2.detail.toFixed(2)})`);
ok(c.processed.mediaId === orig, 'a new setting is made from the original, not from the last copy');

// Remove goes back to the original.
await page.click('[data-testid=quality-remove]');
await wait(500);
c = await clip(vid.id);
ok(!c.quality && !c.processed && c.mediaId === orig, 'Remove puts the clip back on its original file');
ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
