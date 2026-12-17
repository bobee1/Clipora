// Step 36 check: split scenes finds the cuts in a video and splits the clip there.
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

/** A picture made in the page: a background colour with shapes, as PNG bytes. */
const makePic = async (seed, bg) => Buffer.from((await page.evaluate(({ seed, bg }) => {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
  const g = c.getContext('2d');
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = bg; g.fillRect(0, 0, 1280, 720);
  for (let i = 0; i < 160; i++) {
    g.fillStyle = `hsl(${Math.floor(rnd() * 360)},${40 + rnd() * 40}%,${30 + rnd() * 40}%)`;
    g.beginPath(); g.arc(rnd() * 1280, rnd() * 720, 10 + rnd() * 50, 0, Math.PI * 2); g.fill();
  }
  return c.toDataURL('image/png');
}, { seed, bg })).split(',')[1], 'base64');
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

await page.goto(URL);
await newProject(true);
// Three shots, each panning slowly, cut together: 1.0 s, 0.8 s and 1.2 s.
const shots = [[3, '#1d4e89'], [17, '#7a3b12'], [29, '#2f6b33']];
for (const [seed, bg] of shots) await (await importFile(`shot${seed}.png`, 'image/png', await makePic(seed, bg))).evaluate((b) => b.click());
await wait(400);
await page.evaluate(() => {
  const ed = window.__clipora.editor;
  const p = structuredClone(ed.get().project);
  const lens = [1, 0.8, 1.2];
  let t = 0;
  p.clips.filter((c) => c.kind === 'image').forEach((c, i) => {
    c.start = t; c.duration = lens[i]; t += lens[i];
    c.transform.scale = { value: 1.15 };
    c.transform.x = { value: -0.03, keys: [{ t: 0, v: -0.03, ease: 'linear' }, { t: lens[i], v: 0.03, ease: 'linear' }] };
  });
  ed.set({ project: p, selection: [] });
});
const film = await exportBytes();
ok(film.length > 20000, `a test video with three shots was made (${(film.length / 1024).toFixed(0)} KB)`);

await newProject(false);
await (await importFile('three.mp4', 'video/mp4', film)).evaluate((b) => b.click());
await wait(600);
let p = await P();
const vid = p.clips.find((c) => c.kind === 'video');
await select(vid.id, 'video');
ok(await page.locator('[data-testid=scenes-section]').count() === 1, 'a video clip has a Scenes section in its Video tab');
const t0 = Date.now();
await page.click('[data-testid=split-scenes]');
await page.waitForFunction(() => window.__clipora.scenes.get().phase === 'working', null, { timeout: 8000 }).catch(() => {});
const saw = await page.locator('[data-testid=scenes-progress]').count();
await page.waitForFunction(() => window.__clipora.scenes.get().phase === 'idle', null, { timeout: 240000 });
console.log('looked through in', ((Date.now() - t0) / 1000).toFixed(1), 's');
await wait(200);
ok(saw === 1, 'it shows its progress while looking');
p = await P();
const parts = p.clips.filter((c) => c.kind === 'video').sort((a, b) => a.start - b.start);
const fps = p.fps;
console.log(parts.map((c) => `${c.start.toFixed(3)} +${c.duration.toFixed(3)} in ${c.inPoint.toFixed(3)}`).join(' | '));
ok(parts.length === 3, `the clip is split into three scenes (${parts.length})`);
if (parts.length === 3) {
  ok(Math.abs(parts[1].start - 1) < 0.5 / fps + 1e-3 && Math.abs(parts[2].start - 1.8) < 0.5 / fps + 1e-3, `the splits land on the cuts, to the frame (${parts[1].start.toFixed(3)} s and ${parts[2].start.toFixed(3)} s)`);
  ok(Math.abs(parts[1].inPoint - parts[1].start) < 1e-3 && Math.abs(parts[2].inPoint - parts[2].start) < 1e-3, 'each part starts at its own place in the video');
  ok(Math.abs(parts.reduce((s, c) => s + c.duration, 0) - vid.duration) < 1e-3, 'the parts add up to the whole clip');
}
ok((await toast()).includes('3 scenes'), `it says how many scenes it made ("${await toast()}")`);
ok((await page.evaluate(() => window.__clipora.editor.get().selection.length)) === 3, 'the new parts are selected');
await page.keyboard.press('Control+z');
await wait(300);
ok((await P()).clips.filter((c) => c.kind === 'video').length === 1, 'one undo puts the clip back together');

// One shot only: nothing is split.
await newProject(false);
await (await importFile('one.png', 'image/png', await makePic(41, '#553366'))).evaluate((b) => b.click());
await wait(400);
await page.evaluate(() => {
  const ed = window.__clipora.editor;
  const p = structuredClone(ed.get().project);
  const c = p.clips[0];
  c.duration = 1.5;
  c.transform.scale = { value: 1.3, keys: [{ t: 0, v: 1.15, ease: 'linear' }, { t: 1.5, v: 1.45, ease: 'linear' }] };
  c.transform.x = { value: 0, keys: [{ t: 0, v: -0.05, ease: 'linear' }, { t: 1.5, v: 0.05, ease: 'linear' }] };
  ed.set({ project: p, selection: [] });
});
const single = await exportBytes();
await newProject(false);
await (await importFile('single.mp4', 'video/mp4', single)).evaluate((b) => b.click());
await wait(600);
const one = (await P()).clips.find((c) => c.kind === 'video');
await select(one.id, 'video');
await page.click('[data-testid=split-scenes]');
await page.waitForFunction(() => window.__clipora.scenes.get().phase === 'working', null, { timeout: 8000 }).catch(() => {});
await page.waitForFunction(() => window.__clipora.scenes.get().phase === 'idle', null, { timeout: 240000 });
await wait(200);
ok((await P()).clips.filter((c) => c.kind === 'video').length === 1, 'a single moving shot with zoom is not split');
ok((await toast()).includes('No scene changes'), 'and it says no scene changes were found');
await page.screenshot({ path: out + 's1-panel.png', clip: await page.locator('.inspector').boundingBox() });
ok(errs.length === 0, 'no errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
