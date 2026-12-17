// Step 35 check: motion tracking pins a text clip to something moving in a video.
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

await page.goto(URL);
await newProject(true);
// A busy picture with a red mark off its centre, moved along a curve and slowly zoomed in.
const scene = await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 1600; c.height = 900;
  const g = c.getContext('2d');
  let s = 11; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#5b6470'; g.fillRect(0, 0, 1600, 900);
  for (let i = 0; i < 1100; i++) {
    const v = Math.floor(rnd() * 200) + 30;
    g.fillStyle = `rgb(${v},${Math.floor(v * (0.7 + rnd() * 0.5))},${Math.floor(v * (0.6 + rnd() * 0.6))})`;
    g.fillRect(rnd() * 1600, rnd() * 900, 8 + rnd() * 50, 8 + rnd() * 50);
  }
  g.fillStyle = '#e01818'; g.beginPath(); g.arc(1000, 380, 30, 0, Math.PI * 2); g.fill();
  return c.toDataURL('image/png');
});
await (await importFile('scene.png', 'image/png', Buffer.from(scene.split(',')[1], 'base64'))).evaluate((b) => b.click());
await wait(400);
await page.evaluate(() => {
  const ed = window.__clipora.editor;
  const p = structuredClone(ed.get().project);
  const c = p.clips[0];
  c.duration = 2;
  const kx = [], ky = [];
  for (let i = 0; i <= 60; i++) {
    const t = i / 30;
    kx.push({ t, v: 0.09 * Math.sin(Math.PI * t), ease: 'linear' });
    ky.push({ t, v: 0.05 * Math.sin(2 * Math.PI * t), ease: 'linear' });
  }
  c.transform.x = { value: 0, keys: kx };
  c.transform.y = { value: 0, keys: ky };
  c.transform.scale = { value: 1.25, keys: [{ t: 0, v: 1.25, ease: 'linear' }, { t: 2, v: 1.55, ease: 'linear' }] };
  ed.set({ project: p, selection: [] });
});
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
const movie = Buffer.from(b64, 'base64');
ok(movie.length > 20000, `a test video with a moving mark was made (${(movie.length / 1024).toFixed(0)} KB)`);

await newProject(false);
await (await importFile('moving.mp4', 'video/mp4', movie)).evaluate((b) => b.click());
await wait(600);
const vid = (await P()).clips.find((c) => c.kind === 'video');
await select(vid.id, 'track');
ok(await page.locator('.insp-tabs button:has-text("Tracking")').count() === 1, 'a video clip has a Tracking tab');
ok(await page.locator('[data-testid=track-empty]').count() === 1, 'with nothing over the video, it says to add text or a sticker first');
ok(await page.locator('[data-testid=track-box]').count() === 1, 'the tracking box shows on the preview');

// Text over the video, placed a little to the right of the mark.
await page.click('.asset-tab:has-text("Text")');
await page.click('.asset-content .btn.primary:has-text("Add text")');
await wait(400);
let p = await P();
const txt = p.clips.find((c) => c.kind === 'text');
await seek(0);
const red0 = await redAt();
ok(red0.n > 200, `the mark shows at the start (${red0.x.toFixed(3)}, ${red0.y.toFixed(3)})`);
await page.evaluate(({ id, x, y }) => {
  const ed = window.__clipora.editor;
  const p = structuredClone(ed.get().project);
  const c = p.clips.find((c) => c.id === id);
  c.start = 0; c.duration = 2;
  c.transform.x = { value: x - 0.5 + 0.12 };
  c.transform.y = { value: y - 0.5 - 0.08 };
  ed.set({ project: p });
}, { id: txt.id, x: red0.x, y: red0.y });
await select(vid.id, 'track');
ok(await page.locator('[data-testid=track-section] select option').count() === 1, 'the text is offered as the follower');

// Drag the box onto the mark, then make it smaller from a corner.
const tb = await page.locator('[data-testid=track-box]').boundingBox();
const f = await page.locator('.player-frame canvas').boundingBox();
const tx = f.x + red0.x * f.width, ty = f.y + red0.y * f.height;
await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
await page.mouse.down();
await page.mouse.move(tx, ty, { steps: 8 });
await page.mouse.up();
const se = page.locator('[data-testid=track-box] .cv-handle.se');
const sb = await se.boundingBox();
await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
await page.mouse.down();
await page.mouse.move(sb.x + sb.width / 2 - tb.width * 0.3, sb.y + sb.height / 2 - tb.height * 0.3, { steps: 6 });
await page.mouse.up();
// Corner sizing moves the centre; put it back on the mark.
let tb2 = await page.locator('[data-testid=track-box]').boundingBox();
await page.mouse.move(tb2.x + tb2.width / 2, tb2.y + tb2.height / 2);
await page.mouse.down();
await page.mouse.move(tx, ty, { steps: 6 });
await page.mouse.up();
tb2 = await page.locator('[data-testid=track-box]').boundingBox();
ok(Math.abs(tb2.x + tb2.width / 2 - tx) < 4 && Math.abs(tb2.y + tb2.height / 2 - ty) < 4, 'dragging moves the box onto the mark');
ok(tb2.width < tb.width * 0.85 && tb2.width > tb.width * 0.5, `a corner makes the box smaller (${tb.width.toFixed(0)} to ${tb2.width.toFixed(0)} px)`);
ok((await clip(vid.id)).transform.x.keys?.length === undefined && (await clip(txt.id)).transform.x.keys === undefined, 'moving the box changes no clip');
await page.screenshot({ path: out + 't1-box.png', clip: await page.locator('.player-frame').boundingBox() });

// Track.
let t0 = Date.now();
await page.click('[data-testid=track-start]');
await page.waitForFunction(() => window.__clipora.tracking.get().phase === 'working', null, { timeout: 8000 }).catch(() => {});
const sawProgress = await page.locator('[data-testid=track-progress]').count();
await page.waitForFunction(() => window.__clipora.tracking.get().phase === 'idle', null, { timeout: 240000 });
console.log('tracked in', ((Date.now() - t0) / 1000).toFixed(1), 's');
let tc = await clip(txt.id);
ok(sawProgress === 1, 'tracking shows its progress');
ok(tc.track?.to === vid.id && tc.track.scale === false, 'the text is marked as following the video');
ok((tc.transform.x.keys?.length ?? 0) >= 4 && (tc.transform.y.keys?.length ?? 0) >= 4, `the text got position keys (${tc.transform.x.keys?.length} across, ${tc.transform.y.keys?.length} down)`);
ok((tc.transform.x.keys?.length ?? 0) < 61, 'fewer keys than frames: straight stretches are simplified');
ok(!tc.transform.scale.keys, 'size is left alone without Follow size');
ok(await page.locator('[data-testid=track-pinned] .trk-pin').count() === 1, 'the Tracking tab lists the text as following this clip');
await page.screenshot({ path: out + 't3-panel.png', clip: await page.locator('.inspector').boundingBox() });

const offsets = [];
await select(txt.id, 'video');
ok(await page.locator('[data-testid=tracked-note]').count() === 1, "the text's Basic tab says it follows the video");
for (const t of [0, 0.35, 0.7, 1.05, 1.4, 1.75, 1.95]) {
  await seek(t);
  const r = await redAt();
  const b = await boxAt(txt.id);
  offsets.push({ t, dx: b.x - r.x, dy: b.y - r.y, rx: r.x, ry: r.y });
}
const o0 = offsets[0];
const drift = Math.max(...offsets.map((o) => Math.hypot(o.dx - o0.dx, o.dy - o0.dy)));
const travel = Math.max(...offsets.map((o) => Math.hypot(o.rx - o0.rx, o.ry - o0.ry)));
console.log(offsets.map((o) => `${o.t}: mark ${o.rx.toFixed(3)},${o.ry.toFixed(3)} offset ${o.dx.toFixed(3)},${o.dy.toFixed(3)}`).join('\n'));
ok(travel > 0.08, `the mark travels ${(travel * 100).toFixed(1)}% of the frame`);
ok(drift < 0.012, `the text keeps its place beside the mark to within ${(drift * 100).toFixed(2)}% of the frame`);
await seek(1.05);
await page.screenshot({ path: out + 't2-tracked.png', clip: await page.locator('.player-frame').boundingBox() });

// Undo takes the whole tracking back in one step; redo brings it back.
await page.keyboard.press('Control+z');
await wait(300);
tc = await clip(txt.id);
ok(!tc.track && !tc.transform.x.keys, 'one undo takes the tracking away');
await page.keyboard.press('Control+Shift+z');
await wait(300);
tc = await clip(txt.id);
ok(tc.track?.to === vid.id && tc.transform.x.keys?.length >= 4, 'redo brings it back');

// Follow size: the mark grows by 1.55 / 1.25 over the clip, and the text should grow with it.
await select(vid.id, 'track');
await seek(0);
await page.click('[data-testid=track-section] button[aria-label="Follow size"]');
await page.click('[data-testid=track-start]');
await page.waitForFunction(() => window.__clipora.tracking.get().phase === 'working', null, { timeout: 8000 }).catch(() => {});
await page.waitForFunction(() => window.__clipora.tracking.get().phase === 'idle', null, { timeout: 240000 });
tc = await clip(txt.id);
const sk = tc.transform.scale.keys ?? [];
const grow = sk.length ? sk[sk.length - 1].v / sk[0].v : 0;
ok(tc.track?.scale === true && sk.length >= 2, `with Follow size the text gets size keys (${sk.length})`);
ok(Math.abs(grow - 1.55 / 1.25) < 0.07, `and grows ${grow.toFixed(3)}× as the mark does (${(1.55 / 1.25).toFixed(3)}×)`);
await select(txt.id, 'video');
await seek(1.95);
const rEnd = await redAt();
const bEnd = await boxAt(txt.id);
const want = { x: o0.dx * grow, y: o0.dy * grow };
ok(Math.hypot(bEnd.x - rEnd.x - want.x, bEnd.y - rEnd.y - want.y) < 0.015, 'its distance from the mark grows with it too');

// Remove tracking puts the text back to fixed values.
await page.click('[data-testid=tracked-note] button:has-text("Remove")');
await wait(300);
tc = await clip(txt.id);
ok(!tc.track && !tc.transform.x.keys && !tc.transform.y.keys && !tc.transform.scale.keys, 'Remove takes the tracking and its keys away');
await select(vid.id, 'track');
ok(await page.locator('[data-testid=track-pinned]').count() === 0, 'and the Tracking tab no longer lists it');

ok(errs.length === 0, 'no errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
