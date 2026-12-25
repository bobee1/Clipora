// Step 125 check: the features of steps 117 to 124 used together, as someone would. Two cameras recorded the same
// English speech (Camera 2 started 1.5 s later); they become one multi-camera clip lined up by sound, cut to
// Camera 2 at 4 s. A photo of two people follows, with everyone smoothed except Person 2, left as they are. The
// multi-camera clip is dubbed into Japanese with captions (the models are stand-ins: what they would write and say).
// With the connection cut, the project is exported; then it is saved as a project file and opened in a fresh browser.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(fileURLToPath(import.meta.url));
const SPEECH = path.join(here, 'fixtures', 'captions', 'speech.wav');
const PERSON = path.join(here, 'fixtures', 'person.png');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'together3-'));
const cam = (name, color, from, len) => {
  const f = path.join(dir, name + '.mp4');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=320x180:r=30:d=${len}`, '-ss', String(from), '-t', String(len), '-i', SPEECH,
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-shortest', f]);
  return { name: name + '.mp4', mimeType: 'video/mp4', buffer: fs.readFileSync(f) };
};
const pair = path.join(dir, 'pair.png');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', PERSON, '-i', PERSON, '-filter_complex', '[1]hflip[b];[0][b]hstack,pad=1024:576:0:32:black', pair]);
const files = [cam('cam1', 'red', 0, 10), cam('cam2', 'green', 1.5, 8.5), { name: 'pair.png', mimeType: 'image/png', buffer: fs.readFileSync(pair) }];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const errs = [];
let expectNet = false;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
async function fresh() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource|net::ERR/.test(m.text()) && !(expectNet && /fetch|network|Failed|load/i.test(m.text())) && errs.push('console: ' + m.text()));
  return { ctx, page };
}
let { ctx, page } = await fresh();
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(300); };
const toast = () => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
const mcParts = async () => (await P()).clips.filter((c) => c.multicam).sort((a, b) => a.start - b.start);
/** The colour at a point of the frame at t, as the export draws it. */
const still = (t, pts) => page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 320, 180), [t, pts]);
const camAt = async (t) => {
  const [c] = await still(t, [[0.5, 0.5]]);
  return c[0] > 150 && c[1] < 90 ? 1 : c[1] > 90 && c[0] < 90 ? 2 : 0;
};

await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 30000 });
await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 60000 }).catch(() => {});
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await page.click('.asset-tab:has-text("Media")');
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles(files);
for (const n of ['cam1', 'cam2', 'pair']) await page.locator(`button[aria-label="Add ${n} to the timeline"]`).waitFor({ state: 'attached', timeout: 30000 });
await idle();
await wait(800);
for (const n of ['cam1', 'cam2']) {
  await seek(100);
  await page.locator(`button[aria-label="Add ${n} to the timeline"]`).evaluate((b) => b.click());
  await wait(500);
}

// ---------- multi-camera (step 119) ----------
const vids = (await P()).clips.filter((c) => c.kind === 'video').sort((a, b) => a.start - b.start);
await page.click(`[data-clip="${vids[0].id}"]`, { position: { x: 20, y: 14 } });
await page.click(`[data-clip="${vids[1].id}"]`, { position: { x: 20, y: 14 }, modifiers: ['Shift'] });
await wait(300);
await page.click('[data-testid="make-multicam"]');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.some((c) => c.multicam), null, { timeout: 30000 });
await wait(500);
const m = (await mcParts())[0].multicam;
ok(Math.abs(m.angles[1].offset - m.angles[0].offset - 1.5) < 0.03, `the two cameras are lined up by their speech (Camera 2 ${(m.angles[1].offset - m.angles[0].offset).toFixed(2)} s after Camera 1; 1.5)`);
await seek(4);
await page.click('[data-testid="mc-cam-2"]');
await wait(500);
ok((await camAt(2)) === 1 && (await camAt(6)) === 2, 'Camera 1 shows until 4 s, then Camera 2');

// ---------- a photo of two people, Person 2 left as they are (step 120) ----------
await seek(100);
await page.locator('button[aria-label="Add pair to the timeline"]').evaluate((b) => b.click());
await wait(700);
const photo = (await P()).clips.find((c) => c.kind === 'image');
ok(!!photo && photo.start >= 9.9, `the photo follows the cameras on the main track (at ${photo?.start.toFixed(2)} s)`);
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'retouch' }), photo.id);
await wait(300);
const tP = photo.start + 1;
const grid = (cx, cy) => { const g = []; for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) g.push([cx + x * 0.004, cy + y * 0.007]); return g; };
const L = grid(0.205, 0.2689);
const R = grid(1 - 0.205, 0.2689);
const before = { l: await still(tP, L), r: await still(tP, R) };
await page.click('[data-testid="find-people"]');
await page.waitForFunction(() => window.__clipora.faces.get().phase === 'idle', null, { timeout: 240000 }).catch(() => {});
await wait(800);
ok((await page.locator('.person-chip').count()) === 3, 'Find people finds both people');
const box = page.locator('.insp-body input[aria-label="Smooth skin value"]');
await box.click();
await box.fill('100');
await box.press('Enter');
await wait(400);
await page.click('.person-chip[data-person="2"]');
await wait(300);
await page.click('.retouch-looks[aria-label="Retouch looks"] button:has-text("None")');
await wait(800);
const diff = (a, b) => a.reduce((s, p, i) => s + Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]) + Math.abs(p[2] - b[i][2]), 0) / a.length / 3;
const after = { l: await still(tP, L), r: await still(tP, R) };
// (Firefox's drawing leaves Person 2 a little more changed, about 0.6, than Chromium's 0.0)
ok(diff(after.l, before.l) > 1 && diff(after.r, before.r) < 0.8, `Person 1 is smoothed and Person 2 left as they are (change ${diff(after.l, before.l).toFixed(2)} and ${diff(after.r, before.r).toFixed(2)})`);

// ---------- dub the multi-camera clip into Japanese (steps 117, 121, 123) ----------
const JA = ['だから、私のアメリカの仲間たちは、あなたの国があなたのために何ができるかを尋ねないでください。', 'あなたの国のために何ができるかを尋ねてください。'];
await page.evaluate((JA) => {
  window.__calls = { translate: [], speak: [] };
  const d = window.__clipora.dubber;
  d.listen = async (audio, lang, task, on) => { on('listen', 1); return [['And', 0.4], ['so', 0.6], ['my', 0.8], ['fellow', 1.0], ['Americans.', 1.3], ['Ask', 5.2], ['what', 5.5], ['you', 5.8], ['can', 6.0], ['do.', 6.3]].map(([w, t]) => ({ w, t0: t, t1: t + 0.25 })); };
  d.translate = async (model, texts) => { window.__calls.translate.push({ model, texts }); return texts.map((_, i) => JA[i % JA.length]); };
  d.speak = async (text, voice, on, lang) => {
    window.__calls.speak.push({ text, lang });
    const rate = 24000, n = Math.round(rate * 2.4), a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / rate);
    return { audio: a, rate };
  };
}, JA);
const first = (await mcParts())[0];
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), first.id);
await wait(300);
await page.click('.insp-tab:has-text("Audio")');
await page.waitForSelector('[data-testid="dub"]');
await page.selectOption('select[aria-label="Language spoken in the clip"]', 'en');
await page.selectOption('select[aria-label="Language to dub into"]', 'ja');
await page.click('[data-testid="dub-go"]');
await page.waitForFunction(() => window.__clipora.dubJob.get().phase === 'idle', null, { timeout: 60000 });
await wait(500);
const calls = await page.evaluate(() => window.__calls);
let p = await P();
const lines = p.clips.filter((c) => c.dubOf);
const caps = p.clips.filter((c) => c.caption).sort((a, b) => a.start - b.start);
ok(calls.translate[0]?.model === 'Xenova/m2m100_418M' && calls.speak.length === 2 && calls.speak.every((s) => s.lang === 'ja'), `the multi-camera clip's speech goes into Japanese and is spoken (${calls.speak.length} lines)`);
ok(lines.length === 2 && lines.every((c) => c.name.startsWith('Japanese:')) && caps.length >= 3 && caps.every((c) => c.caption.lang === 'ja' && [...c.caption ? c.text.content : ''].length <= 26), `two Japanese lines with Japanese captions in short pieces (${caps.map((c) => [...c.text.content].length).join(', ')} characters)`);
ok(caps.map((c) => c.text.content).join('') === JA.join(''), 'the captions hold all the Japanese words, in order');

// ---------- export with no connection (step 122) ----------
await ctx.setOffline(true);
await wait(500);
ok((await page.locator('[data-testid="offline-pill"]').count()) === 1, 'the connection is cut and the Offline mark shows');
await page.evaluate(() => document.activeElement?.blur());
await page.click('.topbar button:has-text("Export")');
await page.waitForSelector('.modal .export-grid');
await page.waitForFunction(() => document.querySelectorAll('.modal .seg[aria-label="Codec"] button').length === 4, null, { timeout: 15000 }).catch(() => {});
await wait(1000);
await page.click('.modal .seg[aria-label="Codec"] button:text-is("H.264")').catch(() => {});
await page.click('.modal .seg[aria-label="Resolution"] button:text-is("480p")').catch(() => {});
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.export-files li', { timeout: 400000 }).catch(() => {});
await wait(500);
const back = await page.evaluate(async (tP) => {
  const v = document.querySelector('.modal video');
  const b = await (await fetch(v.src)).blob();
  const r = window.__clipora.debug.readMedia;
  const a = await r(b, 2), c = await r(b, 6), d = await r(b, tP);
  const mean = (g) => [0, 1, 2].map((k) => g.reduce((s, x) => s + x[k], 0) / g.length);
  return { frames: a.frames, secs: a.secs, at2: mean(a.grid), at6: mean(c.grid), photo: d.mean, audio: !!a.audio };
}, tP).catch((e) => ({ error: String(e) }));
const dur = Math.max(...p.clips.map((c) => c.start + c.duration));
ok(!back.error && Math.abs(back.frames - Math.round(dur * 30)) <= 2, `with no connection the whole project exports (${back.error ?? `${back.frames} frames for ${dur.toFixed(2)} s`})`);
ok(!back.error && back.at2[0] > 150 && back.at2[1] < 90 && back.at6[1] > 90 && back.at6[0] < 90, `the export shows Camera 1 at 2 s and Camera 2 at 6 s (${back.at2?.map(Math.round)}, ${back.at6?.map(Math.round)})`);
ok(!back.error && back.audio && back.photo > 20, 'it has sound and the photo at the end');
await page.click('.modal button[aria-label="Close"]').catch(() => {});
await ctx.setOffline(false);
await wait(500);

// ---------- save, open in a fresh browser ----------
await wait(1500);
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button[aria-label="Save project file"]')]);
const file = path.join(dir, 'together3.clipora');
await dl.saveAs(file);
await idle();
const saved = await P();
await ctx.close();
({ ctx, page } = await fresh());
await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 30000 });
const [fc2] = await Promise.all([page.waitForEvent('filechooser'), page.click('.side-card:has-text("Open a project file")')]);
await fc2.setFiles(file);
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 60000 });
await idle();
await wait(1500);
p = await P();
const same = (f) => JSON.stringify(f(saved)) === JSON.stringify(f(p));
ok(same((x) => x.clips.filter((c) => c.multicam).map((c) => [c.multicam.angle, c.start, c.duration])), `the multi-camera parts come back as they were (${p.clips.filter((c) => c.multicam).length} parts)`);
ok(same((x) => x.clips.find((c) => c.kind === 'image')?.retouchPeople) && p.clips.find((c) => c.kind === 'image')?.retouchPeople?.['2'], 'Person 2 is still left as they are');
ok(p.clips.filter((c) => c.dubOf).length === 2 && same((x) => x.clips.filter((c) => c.caption).map((c) => c.text.content)), 'the Japanese lines and captions come back');
ok((await camAt(2)) === 1 && (await camAt(6)) === 2, 'and the cut between the cameras is where it was');
ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
