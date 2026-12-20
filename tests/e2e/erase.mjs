// Step 103 check: AI remove. A grey photo with a red square: brushing over the square on the preview takes it out
// (the photo clip moves to a cleaned copy, the original is kept), the marks show in red until then, Undo stroke and
// Remove all put it back, the eraser takes marks away, marks stay on the picture when the clip is flipped, a reload
// keeps it, and a video made from the photo is cleaned in every frame by Remove. Quick checks use a stand-in filler
// (the colour round the marks); with MODEL=1 the real fill model also runs on a photo and on the video.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const MODEL = process.env.MODEL === '1';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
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
/** Export pixels at points of the frame (shares), at time t. */
const at = (t, pts) => page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 640, 360), [t, pts]);
const px = async (t, x, y) => (await at(t, [[x, y]]))[0];
const isRed = (p) => p[0] > 180 && p[1] < 70 && p[2] < 70;
const isGrey = (p, d = 14) => Math.abs(p[0] - 90) <= d && Math.abs(p[1] - 90) <= d && Math.abs(p[2] - 90) <= d;
const near = (a, b, d) => Math.abs(a - b) <= d;
const select = async (id, tab = 'remove') => {
  await page.evaluate(({ id, tab }) => window.__clipora.editor.set({ selection: [id], inspectorTab: tab }), { id, tab });
  await wait(300);
};
const E = page.locator('[data-testid=erase]');
const BR = page.locator('[data-testid=erase-brush]');
/** Paints a stroke on the brush layer from (a) to (b), in shares of the clip's box. */
const paint = async (a, b, steps = 12) => {
  const r = await BR.boundingBox();
  await page.mouse.move(r.x + a[0] * r.width, r.y + a[1] * r.height);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(r.x + (a[0] + ((b[0] - a[0]) * i) / steps) * r.width, r.y + (a[1] + ((b[1] - a[1]) * i) / steps) * r.height);
  await page.mouse.up();
  await wait(300);
};
const waitClean = (id) => page.waitForFunction((id) => {
  const c = window.__clipora.editor.get().project.clips.find((x) => x.id === id);
  return window.__clipora.erase.job.get().phase === 'idle' && c && JSON.stringify(c.erase ?? null) === JSON.stringify(c.erased?.erase ?? null);
}, id, { timeout: 180000 });
const size = (s) => page.evaluate((s) => window.__clipora.erase.ui.set({ size: s }), s);

/** A grey picture with a red square in the middle, as PNG bytes. */
const makePic = async () => Buffer.from((await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
  const g = c.getContext('2d');
  g.fillStyle = 'rgb(90,90,90)'; g.fillRect(0, 0, 1280, 720);
  g.fillStyle = 'rgb(230,20,20)'; g.fillRect(560, 280, 160, 160);
  g.fillStyle = 'rgb(20,40,220)'; g.fillRect(80, 80, 120, 120);
  return c.toDataURL('image/png');
})).split(',')[1], 'base64');

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
if (!MODEL) await page.evaluate(() => window.__clipora.erase.model.standIn(true));
const pic = await makePic();
await (await importFile('square.png', 'image/png', pic)).evaluate((b) => b.click());
await wait(800);
const photo = (await P()).clips.find((c) => c.kind === 'image');
const orig = photo.mediaId;
ok(isRed(await px(0.5, 0.5, 0.5)) && isGrey(await px(0.5, 0.8, 0.5)), 'the photo shows a red square on grey');
await select(photo.id, 'video');
ok((await page.locator('.insp-tabs [role=tab]:has-text("AI remove"), .insp-tabs button:has-text("AI remove")').count()) === 1, 'photos have an AI remove tab');
await select(photo.id);
await E.waitFor({ timeout: 8000 });
await BR.waitFor({ timeout: 8000 });
ok(true, 'the tab shows its section and a brush over the photo on the preview');

// 1. Brush over the square: it goes.
// The brush, 25% of the photo's height wide, covers the square in one stroke across it.
await size(0.25);
const t0 = Date.now();
await paint([0.46, 0.5], [0.54, 0.5]);
await waitClean(photo.id);
let c = await clip(photo.id);
ok(c.erase?.strokes.length === 1 && c.erased?.mediaId === orig && c.mediaId !== orig, `the clip shows a cleaned copy and keeps the original (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
const mid = await px(0.5, 0.5, 0.5), edge = await px(0.5, 0.45, 0.42), blue = await px(0.5, 0.11, 0.19), far = await px(0.5, 0.8, 0.8);
ok(!isRed(mid) && !isRed(edge), `the red square is gone (middle ${mid}, edge ${edge})`);
if (!MODEL) ok(isGrey(mid, 20), `filled with the grey round it (${mid})`);
ok(blue[2] > 180 && isGrey(far, 3), `the rest of the photo is untouched (blue ${blue}, grey ${far})`);
ok((await E.locator('[data-testid=erase-note]').textContent()).startsWith('Removed'), 'the section says it is removed');

// 2. Undo stroke and Remove all.
await size(0.05);
await paint([0.1, 0.8], [0.2, 0.8]);
await waitClean(photo.id);
await E.locator('[data-testid=erase-undo]').click();
await wait(300);
await waitClean(photo.id);
c = await clip(photo.id);
ok(c.erase.strokes.length === 1 && c.erased && c.mediaId !== orig && !isRed(await px(0.5, 0.5, 0.5)), 'Undo stroke takes the last stroke back and cleans again');
await E.locator('[data-testid=erase-clear]').click();
await wait(500);
c = await clip(photo.id);
ok(!c.erase && !c.erased && c.mediaId === orig && isRed(await px(0.5, 0.5, 0.5)), 'Remove all puts the original photo back');
await blur();
await page.keyboard.press('Control+z');
await wait(500);
c = await clip(photo.id);
ok(c.erase?.strokes.length === 1 && c.erased && !isRed(await px(0.5, 0.5, 0.5)), 'and undo brings the cleaned photo back');
await E.locator('[data-testid=erase-clear]').click();
await wait(500);

// 3. The eraser takes marks away; a mark is a part of the photo, not of the screen.
await size(0.1);
await paint([0.42, 0.5], [0.58, 0.5]);
await waitClean(photo.id);
const leftRed = await px(0.5, 0.45, 0.5);
// (The real model fills a band inside the red square with red, as it should, so the colour is checked with the stand-in.)
if (!MODEL) ok(!isRed(leftRed), `a stroke across the square takes out the band it covers (${leftRed})`);
await E.locator('[data-testid=erase-eraser-mode]').click();
await paint([0.44, 0.5], [0.46, 0.5], 4);
await E.locator('[data-testid=erase-brush-mode]').click();
await waitClean(photo.id);
c = await clip(photo.id);
ok(c.erase.strokes.length === 2 && c.erase.strokes[1].keep === true, 'the eraser adds a stroke that takes marks away');
ok(isRed(await px(0.5, 0.45, 0.5)) && (MODEL || !isRed(await px(0.5, 0.54, 0.5))), 'so the part it went over shows the photo again' + (MODEL ? '' : ' and the rest stays removed'));
await E.locator('[data-testid=erase-clear]').click();
await wait(400);
await page.evaluate((id) => { const ed = window.__clipora.editor; const p = structuredClone(ed.get().project); p.clips.find((x) => x.id === id).flipH = true; ed.set({ project: p }); }, photo.id);
await wait(400);
await size(0.22);
await paint([0.885, 0.19], [0.895, 0.2], 3);
await waitClean(photo.id);
c = await clip(photo.id);
const sx = c.erase.strokes[0].pts[0];
ok(near(sx, 0.115, 0.02), `on a flipped clip the mark lands on the photo where it shows (x ${sx.toFixed(3)} of the photo)`);
const bl = await px(0.5, 0.89, 0.19);
ok(bl[2] < 150, `and the blue square that shows there is taken out (${bl})`);
await E.locator('[data-testid=erase-clear]').click();
await page.evaluate((id) => { const ed = window.__clipora.editor; const p = structuredClone(ed.get().project); delete p.clips.find((x) => x.id === id).flipH; ed.set({ project: p }); }, photo.id);
await wait(400);

// 4. Reload: the cleaned photo and its marks are kept.
await size(0.25);
await paint([0.46, 0.5], [0.54, 0.5]);
await waitClean(photo.id);
const before = await px(0.5, 0.5, 0.5);
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await wait(1200);
if (!MODEL) await page.evaluate(() => window.__clipora.erase.model.standIn(true));
c = await clip(photo.id);
const after = await px(0.5, 0.5, 0.5);
ok(c.erase?.strokes.length === 1 && c.erased?.mediaId === orig && near(after[0], before[0], 3) && !isRed(after), `a reload keeps the cleaned photo (${after})`);
await select(photo.id);
await E.waitFor();
ok((await E.locator('[data-testid=erase-note]').textContent()).startsWith('Removed'), 'and the section still says removed');

// 5. A video: every frame cleaned by Remove.
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await page.evaluate((id) => { const ed = window.__clipora.editor; const p = structuredClone(ed.get().project); p.clips.find((x) => x.id === id).duration = 2; ed.set({ project: p }); }, photo.id);
await E.locator('[data-testid=erase-clear]').click().catch(() => {});
await select(photo.id);
await E.locator('[data-testid=erase-clear]').click();
await wait(400);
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
await page.evaluate((id) => { const ed = window.__clipora.editor; const p = structuredClone(ed.get().project); p.clips = p.clips.filter((x) => x.id !== id); ed.set({ project: p }); }, photo.id);
await wait(400);
await (await importFile('squarevid.mp4', 'video/mp4', Buffer.from(b64, 'base64'))).evaluate((b) => b.click());
await wait(1000);
const vid = (await P()).clips.find((x) => x.kind === 'video');
ok(!!vid && isRed(await px(1, 0.5, 0.5)), 'a video of the photo is on the timeline, square and all');
await select(vid.id);
await E.waitFor();
ok(await E.locator('[data-testid=erase-run]').isDisabled(), 'Remove waits for marks');
await size(0.25);
await paint([0.46, 0.5], [0.54, 0.5]);
c = await clip(vid.id);
ok(c.erase?.strokes.length === 1 && !c.processed, 'brushing a video only marks it');
ok(isRed(await px(1, 0.5, 0.5)), 'nothing is removed until Remove is pressed');
const t1 = Date.now();
const fillsBefore = await page.evaluate(() => window.__clipora.erase.model.count);
await E.locator('[data-testid=erase-run]').click();
await page.waitForFunction((id) => { const c = window.__clipora.editor.get().project.clips.find((x) => x.id === id); return c?.processed?.erase; }, vid.id, { timeout: 400000 });
await wait(800);
c = await clip(vid.id);
const fills = await page.evaluate(() => window.__clipora.erase.model.count);
ok(!!c.processed && c.mediaId !== vid.mediaId, `the clip plays a cleaned copy (${((Date.now() - t1) / 1000).toFixed(1)} s, ${fills} pictures filled in all)`);
ok(fills - fillsBefore <= 4, `frames whose part round the marks doesn't change reuse the fill (${fills - fillsBefore} filled for 60 frames of a still shot)`);
const v1 = await px(0.2, 0.5, 0.5), v2 = await px(1.0, 0.5, 0.5), v3 = await px(1.8, 0.5, 0.5);
ok(!isRed(v1) && !isRed(v2) && !isRed(v3), `the square is gone from every frame (${v1} / ${v2} / ${v3})`);
ok(isGrey(await px(1, 0.8, 0.5), 10), 'the rest of the video is untouched');
ok((await E.locator('[data-testid=erase-note]').textContent()).startsWith('Removed from every frame'), 'the section says it is removed from every frame');
await E.locator('[data-testid=erase-clear]').click();
await page.waitForFunction((id) => { const c = window.__clipora.editor.get().project.clips.find((x) => x.id === id); return c && !c.processed && !c.erase; }, vid.id, { timeout: 60000 });
ok(isRed(await px(1, 0.5, 0.5)), 'Remove all puts the video back as it was');

// 6. A moving object: the square slides across the video, and with Moving object on the marks follow it.
const redAcross = async (t) => {
  const pts = Array.from({ length: 80 }, (_, i) => [(i + 0.5) / 80, 0.5]);
  const row = await at(t, pts);
  const reds = row.map((p, i) => (isRed(p) ? (i + 0.5) / 80 : null)).filter((x) => x !== null);
  return reds.length ? { n: reds.length, mid: reds.reduce((a, b) => a + b, 0) / reds.length } : { n: 0, mid: null };
};
await page.evaluate((id) => { const ed = window.__clipora.editor; const p = structuredClone(ed.get().project); p.clips = p.clips.filter((x) => x.id !== id); ed.set({ project: p }); }, vid.id);
await (await importFile('square2.png', 'image/png', pic)).evaluate((b) => b.click());
await wait(800);
const slide = (await P()).clips.find((x) => x.kind === 'image');
await page.evaluate((id) => { const ed = window.__clipora.editor; const p = structuredClone(ed.get().project); const c = p.clips.find((x) => x.id === id); c.duration = 2; c.panZoom = { from: { x: 0.3, y: 0.5, zoom: 1.6 }, to: { x: 0.7, y: 0.5, zoom: 1.6 }, ease: 'steady' }; ed.set({ project: p }); }, slide.id);
await wait(400);
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await page.click('button:has-text("Export")');
await page.click('.modal .seg button:has-text("720p")');
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.modal video.export-preview', { timeout: 400000 });
const b64m = await page.evaluate(async () => {
  const v = document.querySelector('.modal video');
  const buf = new Uint8Array(await (await fetch(v.src)).arrayBuffer());
  let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
});
await page.click('.modal button[aria-label="Close"]');
await page.evaluate((id) => { const ed = window.__clipora.editor; const p = structuredClone(ed.get().project); p.clips = p.clips.filter((x) => x.id !== id); ed.set({ project: p }); }, slide.id);
await (await importFile('moving.mp4', 'video/mp4', Buffer.from(b64m, 'base64'))).evaluate((b) => b.click());
await wait(1000);
const mv = (await P()).clips.find((x) => x.kind === 'video');
const r0 = await redAcross(0.1), r1 = await redAcross(1.0), r2 = await redAcross(1.9);
ok(r0.n > 5 && r2.n > 5 && r0.mid - r2.mid > 0.3, `in the video the square slides across (middle at ${r0.mid?.toFixed(2)}, ${r1.mid?.toFixed(2)}, ${r2.mid?.toFixed(2)})`);
await page.evaluate(() => window.__clipora.seek(0.1));
await wait(400);
await select(mv.id);
await E.waitFor();
ok((await E.locator('[data-testid=erase-follow]').getAttribute('aria-checked')) === 'false', 'videos have a Moving object switch, off');
await E.locator('[data-testid=erase-follow]').click();
await wait(300);
ok((await clip(mv.id)).erase?.follow === true, 'turning it on marks the clip to follow');
// The square is 160 x 160 in a 1280 x 720 photo seen at 1.6 times: 0.2 by 0.36 of the frame. Brush over all of it,
// corners included, in three strokes.
await size(0.25);
for (const y of [0.38, 0.5, 0.62]) await paint([r0.mid - 0.09, y], [r0.mid + 0.09, y], 6);
c = await clip(mv.id);
ok(c.erase.strokes.length === 3 && Math.abs(c.erase.at - 0.1) < 0.05 && !c.erase.path, `the mark is kept with the frame it was drawn on (${c.erase.at})`);
const t2 = Date.now();
await E.locator('[data-testid=erase-run]').click();
await page.waitForFunction((id) => { const c = window.__clipora.editor.get().project.clips.find((x) => x.id === id); return c?.processed?.erase?.path; }, mv.id, { timeout: 400000 });
await wait(800);
c = await clip(mv.id);
const path = c.erase.path;
const n = path.length / 4;
const dxEnd = path[4 * (n - 1) + 1];
ok(n > 25 && dxEnd < -0.3, `Clipora followed the square (${n} places, it moved ${(dxEnd * 100).toFixed(0)}% across; ${((Date.now() - t2) / 1000).toFixed(1)} s in all)`);
const q0 = await redAcross(0.1), q1 = await redAcross(1.0), q2 = await redAcross(1.9);
ok(q0.n === 0 && q1.n === 0 && q2.n === 0, `the moving square is gone at the start, middle and end (${q0.n}, ${q1.n}, ${q2.n} red points left)`);
if (q0.n || q1.n || q2.n) {
  for (const t of [0.1, 1.0, 1.9]) {
    await page.evaluate((t) => window.__clipora.seek(t), t);
    await wait(700);
    await page.locator('.player-frame').screenshot({ path: `${out}erase-moving-${t}.png` });
  }
  console.log('INFO path', JSON.stringify(path.slice(0, 24)), 'red at', JSON.stringify(q0));
}
await page.evaluate(() => window.__clipora.seek(1.0));
await wait(600);
const shown = await page.evaluate(() => {
  const cv = document.querySelector('.cv-erase-marks');
  return !!cv;
});
ok(shown, 'the brush layer is on the video while the tab is open');
await E.locator('[data-testid=erase-follow]').click();
await wait(300);
c = await clip(mv.id);
ok(!c.erase.follow && !c.erase.path && (await E.locator('[data-testid=erase-run]').isEnabled()), 'turning it off drops the path, and Remove can make the copy again for one spot');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
