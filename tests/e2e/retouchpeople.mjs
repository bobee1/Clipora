// Step 120 check: retouch several people. A photo of two people side by side (the astronaut photo twice, the second
// mirrored) and a video of the same two drifting left. Find people numbers them from the left and shows each face;
// everyone's settings reach both, a person can be left as they are or given their own, Same as everyone puts them
// back, and the body tools find a body for each person. In the video the numbers hold as they move, and only the
// person picked is changed in the frames the export makes. Kept after a reload.
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const here = path.dirname(fileURLToPath(import.meta.url));
const PERSON = path.join(here, 'fixtures', 'person.png');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'people-'));
const pairPng = path.join(dir, 'pair.png');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', PERSON, '-i', PERSON, '-filter_complex', '[1]hflip[b];[0][b]hstack,pad=1024:576:0:32:black', pairPng]);
const pairMp4 = path.join(dir, 'pairvideo.mp4');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=1280x720:r=30:d=3', '-loop', '1', '-t', '3', '-i', pairPng,
  '-filter_complex', "[0][1]overlay=x='128-22*t':y=72:shortest=1", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', pairMp4]);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const facesIdle = () => page.waitForFunction(() => window.__clipora.faces.get().phase === 'idle', null, { timeout: 300000 });
const select = async (id) => { await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'retouch' }), id); await wait(300); };
const setNum = async (label, v) => {
  const box = page.locator(`.insp-body input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await wait(400);
};
const f1 = (v) => Number(v).toFixed(1);
const lum = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
/** Pixels of a square patch of the preview around a point (shares of the frame); size is a share of the frame height. */
const patch = (pt, size = 0.03) => page.evaluate(({ fx, fy, size }) => {
  const cv = document.querySelector('.player-frame canvas');
  const s = Math.max(3, Math.floor(cv.height * size));
  return Array.from(cv.getContext('2d').getImageData(Math.floor(cv.width * fx - s / 2), Math.floor(cv.height * fy - s / 2), s, s).data);
}, { fx: pt[0], fy: pt[1], size });
/** A rectangle of the preview (shares of the frame). */
const rect = (x0, y0, x1, y1) => page.evaluate(([x0, y0, x1, y1]) => {
  const cv = document.querySelector('.player-frame canvas');
  return Array.from(cv.getContext('2d').getImageData(Math.floor(cv.width * x0), Math.floor(cv.height * y0), Math.max(1, Math.floor(cv.width * (x1 - x0))), Math.max(1, Math.floor(cv.height * (y1 - y0)))).data);
}, [x0, y0, x1, y1]);
const change = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) if (i % 4 !== 3) s += Math.abs(a[i] - b[i]); return s / (a.length * 0.75); };
const rough = (d) => {
  const s = Math.round(Math.sqrt(d.length / 4));
  const L = (x, y) => lum(d, (y * s + x) * 4);
  let t = 0, n = 0;
  for (let y = 1; y < s - 1; y++) for (let x = 1; x < s - 1; x++) { t += Math.abs(L(x, y) - (L(x - 1, y) + L(x + 1, y) + L(x, y - 1) + L(x, y + 1)) / 4); n++; }
  return t / n;
};
const importFile = async (file, mimeType) => {
  await page.click('.asset-tab:has-text("Media")').catch(() => {});
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
  await fc.setFiles({ name: path.basename(file), mimeType, buffer: fs.readFileSync(file) });
  const add = page.locator(`button[aria-label="Add ${path.basename(file).replace(/\.[^.]+$/, '')} to the timeline"]`);
  await add.waitFor({ state: 'attached', timeout: 30000 });
  await idle();
  await wait(500);
  return add;
};
const note = () => page.locator('[data-testid="person-note"]').innerText().catch(() => '');
const person = async (id) => { await page.click(id === null ? '.person-chip.everyone' : `.person-chip[data-person="${id}"]`); await wait(300); };

// The photo fills the 16:9 frame; points on each person (the right one is mirrored).
const L = { cheek: [0.205, 0.2689], contour: [0.179, 0.2956] };
const R = { cheek: [1 - 0.205, 0.2689], contour: [1 - 0.179, 0.2956] };

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await (await importFile(pairPng, 'image/png')).evaluate((b) => b.click());
await wait(700);
const photo = (await P()).clips.find((c) => c.kind === 'image');
await select(photo.id);
const base = { lc: await patch(L.cheek), rc: await patch(R.cheek), lj: await patch(L.contour, 0.02), rj: await patch(R.contour, 0.02), lb: await rect(0.02, 0.5, 0.48, 0.8), rb: await rect(0.52, 0.5, 0.98, 0.8) };

// ---- find the people ----
ok((await page.locator('[data-testid="find-people"]').count()) === 1, 'the Retouch tab offers Find people');
await page.click('[data-testid="find-people"]');
await facesIdle();
await wait(800);
ok((await page.locator('.person-chip').count()) === 3, `it finds two people and offers Everyone, Person 1 and Person 2 (${(await page.locator('.person-chip').allTextContents()).join(', ')})`);
await page.waitForFunction(() => document.querySelectorAll('.person-chip img').length === 2, null, { timeout: 15000 }).catch(() => {});
ok((await page.locator('.person-chip img').count()) === 2, 'each person is shown by their face');
const order = await page.evaluate((m) => {
  const ids = window.__clipora.peopleAt(m, 0, false);
  const xs = window.__clipora.facePoints(m).map((f) => f.noseTip[0]);
  return ids.map((id, i) => ({ id, x: xs[i] })).sort((a, b) => a.x - b.x).map((p) => p.id);
}, photo.mediaId);
ok(order.join() === '1,2', `Person 1 is the one on the left (${order.join(', ')} from the left)`);

// ---- everyone ----
await setNum('Smooth skin', 100);
ok(rough(await patch(L.cheek)) < rough(base.lc) * 0.75 && rough(await patch(R.cheek)) < rough(base.rc) * 0.75, `everyone's Smooth skin reaches both people (left ${f1(rough(base.lc))} → ${f1(rough(await patch(L.cheek)))}, right ${f1(rough(base.rc))} → ${f1(rough(await patch(R.cheek)))})`);

// ---- one person left as they are ----
await person(2);
ok(/everyone's settings/.test(await note()), `picking Person 2 says they have everyone's settings ("${await note()}")`);
await page.click('.retouch-looks[aria-label="Retouch looks"] button:has-text("None")');
await wait(500);
ok(change(await patch(R.cheek), base.rc) < 2 && rough(await patch(L.cheek)) < rough(base.lc) * 0.75, `None for Person 2 leaves them as they are and Person 1 smoothed (right cheek ${f1(change(await patch(R.cheek), base.rc))} off the photo)`);
ok(/Person 2 is left as they are/.test(await note()), `and says so ("${await note()}")`);

// ---- one person with their own ----
await person(1);
await setNum('Slim face', 100);
ok(change(await patch(L.contour, 0.02), base.lj) > 4 && change(await patch(R.contour, 0.02), base.rj) < 2, `Slim face for Person 1 reshapes only their face (left ${f1(change(await patch(L.contour, 0.02), base.lj))}, right ${f1(change(await patch(R.contour, 0.02), base.rj))})`);
let p = await P();
let rp = p.clips.find((c) => c.id === photo.id).retouchPeople;
ok(rp?.['1']?.slim === 100 && rp?.['1']?.smooth === 100 && rp?.['2'] && Object.keys(rp['2']).length === 0, `Person 1's own settings start from everyone's (${JSON.stringify(rp)})`);
ok((await page.locator('.person-chip[data-person="1"] .person-own').count()) === 1, 'their picture is marked as having their own settings');
await person(null);
await setNum('Smooth skin', 30);
p = await P();
rp = p.clips.find((c) => c.id === photo.id).retouchPeople;
ok(p.clips.find((c) => c.id === photo.id).retouch.smooth === 30 && rp['1'].smooth === 100 && change(await patch(R.cheek), base.rc) < 2, "changing everyone's settings leaves people with their own as they are");

// ---- same as everyone ----
await person(2);
await page.click('[data-testid="same-as-everyone"]');
await wait(500);
ok(rough(await patch(R.cheek)) < rough(base.rc) * 0.95 && !(await P()).clips.find((c) => c.id === photo.id).retouchPeople?.['2'], `Same as everyone gives Person 2 everyone's settings again (right cheek ${f1(rough(base.rc))} → ${f1(rough(await patch(R.cheek)))})`);

// ---- a body for each person ----
await person(1);
await setNum('Wider shoulders', 100);
await page.waitForFunction(() => window.__clipora.faces.get().phase === 'working', null, { timeout: 8000 }).catch(() => {});
await facesIdle();
await wait(800);
const bs = await page.evaluate((m) => window.__clipora.bodyStats(m), photo.mediaId);
ok(bs.most === 2, `the body finder finds a body for each person (${bs.most} in the photo)`);
const lb = change(await rect(0.02, 0.5, 0.48, 0.8), base.lb);
const rb = change(await rect(0.52, 0.5, 0.98, 0.8), base.rb);
ok(lb > 1 && rb < lb * 0.2, `Wider shoulders for Person 1 widens only theirs (left body ${f1(lb)}, right body ${f1(rb)})`);

// ---- kept after a reload ----
await wait(1500);
await page.reload();
await page.waitForSelector('.ratio-pick, .editor', { timeout: 20000 });
if (await page.locator('.ratio-pick').count()) {
  await page.locator('.projects .project-card').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
}
await wait(2500);
await select(photo.id);
await wait(800);
rp = (await P()).clips.find((c) => c.id === photo.id).retouchPeople;
ok(rp?.['1']?.shoulders === 100 && (await page.locator('.person-chip').count()) === 3 && (await page.evaluate(() => window.__clipora.faces.get().phase)) === 'idle', 'after a reload the people and their settings are there without looking again');

// ---- a video: the numbers hold as they move ----
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), photo.id);
await page.keyboard.press('Delete');
await wait(300);
await (await importFile(pairMp4, 'video/mp4')).evaluate((b) => b.click());
await wait(800);
const vid = (await P()).clips.find((c) => c.kind === 'video');
const TS = [0.4, 1.5, 2.6];
const cheekAt = (t, side) => {
  const x0 = 128 - 22 * t;
  const ix = side === 'L' ? 0.205 : 1 - 0.205;
  return [(x0 + ix * 1024) / 1280, (72 + 0.2689 * 576) / 720];
};
/** A 14 x 14 block of single pixels round a point of the frame the export makes at t (1280 x 720). */
const block = async (t, pt) => {
  const pts = [];
  for (let y = -7; y < 7; y++) for (let x = -7; x < 7; x++) pts.push([pt[0] + x / 1279, pt[1] + y / 719]);
  const px = await page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 1280, 720), [t, pts]);
  return px.flatMap((c) => [...c, 255]);
};
const vbase = [];
for (const t of TS) vbase.push({ l: await block(t, cheekAt(t, 'L')), r: await block(t, cheekAt(t, 'R')) });
await select(vid.id);
const t0 = Date.now();
await page.click('[data-testid="find-people"]');
await page.waitForFunction(() => window.__clipora.faces.get().phase === 'idle', null, { timeout: 580000 });
console.log(`(looked through the 3-second video in ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
await wait(800);
ok((await page.locator('.person-chip').count()) === 3, 'Find people finds the two people in the video');
const ids = [];
for (const t of TS) ids.push(await page.evaluate(([m, t]) => {
  const ids = window.__clipora.peopleAt(m, t, true);
  return ids;
}, [vid.mediaId, t]));
ok(ids.every((x) => x.length === 2 && [...x].sort().join() === '1,2'), `the same two numbers all through (${ids.map((x) => x.join('+')).join(', ')})`);
await setNum('Smooth skin', 100);
await person(2);
await page.click('.retouch-looks[aria-label="Retouch looks"] button:has-text("None")');
await wait(500);
let good = true;
const parts = [];
for (let i = 0; i < TS.length; i++) {
  const l = await block(TS[i], cheekAt(TS[i], 'L'));
  const r = await block(TS[i], cheekAt(TS[i], 'R'));
  parts.push(`${TS[i]} s: left ${f1(rough(vbase[i].l))} → ${f1(rough(l))}, right ${f1(change(r, vbase[i].r))} off`);
  if (!(rough(l) < rough(vbase[i].l) * 0.8 && change(r, vbase[i].r) < 2)) good = false;
}
ok(good, `in the frames the export makes, Person 1 is smoothed and Person 2 left as they are as they move (${parts.join('; ')})`);

ok(errs.length === 0, `no errors (${errs.slice(0, 3).join(' | ')})`);
await browser.close();
