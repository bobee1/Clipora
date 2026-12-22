// Step 119 check: multi-camera editing. Three "cameras" recorded one made-up scene (bursts of noise and tones) from
// different moments: Camera 1 (red) from 2 s to 18 s, Camera 2 (green, quieter) from 0 s to 14 s, Camera 3 (blue)
// from 7.3 s to 19.3 s. Each picture has a white bar that sits at the same place for the same moment of the scene, in
// every camera (moving 80 pixels a second, about 3 a frame), so a frame shows both which camera is on and whether it is in step. Selected together they become one
// multi-camera clip lined up by sound; picking a camera cuts at the playhead (by clicking, by number key and while
// playing), the sound runs on unbroken from Camera 1 or follows the camera showing, and the export shows the right
// camera in step. A recording with another sound lines up by its start. Kept after a reload; turns back into
// ordinary clips with the sound kept as it was heard.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';

const SR = 48000;
const W = 320;
const SPAN = 30;
/** The white bar moves this many pixels a second, round and round, so one frame moves it about 3 pixels. */
const SPEED = 80;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'multicam-'));
/** A made-up scene: noise bursts and tones at uneven times. */
function scene(seconds, seed) {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  const out = new Float32Array(Math.round(seconds * SR));
  let t = 0.1;
  while (t < seconds) {
    const len = 0.05 + rnd() * 0.3;
    const amp = 0.15 + rnd() * 0.5;
    const tone = rnd() < 0.5 ? 200 + rnd() * 800 : 0;
    const a = Math.round(t * SR);
    const b = Math.min(out.length, Math.round((t + len) * SR));
    for (let i = a; i < b; i++) out[i] = amp * (tone ? Math.sin((2 * Math.PI * tone * i) / SR) : rnd() * 2 - 1);
    t += len + 0.05 + rnd() * 0.6;
  }
  return out;
}
function wav(samples, file) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2);
  fs.writeFileSync(file, b);
}
const master = scene(SPAN, 7);
wav(master, path.join(dir, 'scene.wav'));
wav(scene(12, 99), path.join(dir, 'other.wav'));
/** A camera: its colour, where in the scene it starts, how long and how loud. */
const make = (name, color, from, len, level, sound = 'scene.wav') => {
  const f = path.join(dir, name + '.mp4');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=${W}x180:r=30:d=${len}`, '-f', 'lavfi', '-i', `color=c=white:s=6x180:r=30:d=${len}`,
    '-ss', String(sound === 'scene.wav' ? from : 0), '-t', String(len), '-i', path.join(dir, sound),
    '-filter_complex', `[0][1]overlay=x='mod((t+${from})*${SPEED},${W - 6})':y=0[v];[2]volume=${level}[a]`, '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', f]);
  return { name: name + '.mp4', mimeType: 'video/mp4', buffer: fs.readFileSync(f) };
};
const files = [make('cam1', 'red', 2, 16, 1), make('cam2', 'green', 0, 14, 0.4), make('cam3', 'blue', 7.3, 12, 0.8)];
const extra = [make('cam4', 'purple', 3, 8, 1), make('other', 'yellow', 0, 10, 1, 'other.wav')];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const f2 = (x) => Number(x).toFixed(2);
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(250); };
const parts = async () => (await P()).clips.filter((c) => c.multicam).sort((a, b) => a.start - b.start).map((c) => ({ id: c.id, k: c.multicam.angle, start: c.start, end: c.start + c.duration, in: c.inPoint, media: c.mediaId }));
const toast = () => page.locator('.toast').last().innerText().catch(() => '');
/** Colour (r, g, b) in the middle-bottom of the frame at t, and where the white bar is, as the export makes frames. */
const frame = async (t) => {
  const pts = [];
  for (let x = 0; x < W; x++) pts.push([x / (W - 1), 0.5]);
  const row = await page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 320, 180), [t, pts]);
  const white = row.map((p, i) => (p[0] > 200 && p[1] > 200 && p[2] > 200 ? i : -1)).filter((i) => i >= 0);
  const bg = row.filter((p, i) => !white.includes(i) && Math.abs(i - (white[0] ?? -99)) > 4)[0] ?? [0, 0, 0];
  const cam = bg[0] > 150 && bg[1] < 90 && bg[2] < 90 ? 1 : bg[1] > 90 && bg[0] < 90 && bg[2] < 90 ? 2 : bg[2] > 150 && bg[0] < 90 && bg[1] < 90 ? 3 : 0;
  return { cam, bar: white.length ? (white[0] + white[white.length - 1]) / 2 : -1 };
};
/** Where the bar's middle is at scene time g, on the frame grid. */
const barAt = (g) => Math.floor(((Math.round(g * 30) / 30) * SPEED) % (W - 6)) + 2.5;
/** The scene's loudness rises, 100 a second, from timeline (scene) time a to b. */
const onsets = (x) => {
  const win = SR / 100, n = Math.floor(x.length / win), e = [];
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * win; j < (i + 1) * win; j++) s += x[j] * x[j]; e.push(Math.log10(1e-7 + s / win)); }
  return e.map((v, i) => Math.max(0, v - (e[i - 1] ?? v)));
};
const corr = (a, b, lag) => { let s = 0, sa = 0, sb = 0; for (let i = 0; i < a.length; i++) { const y = b[i + lag] ?? 0; s += a[i] * y; sa += a[i] * a[i]; sb += y * y; } return s / Math.sqrt(sa * sb || 1); };
/** How the project mix from a to b compares with the scene there: how well it lines up (best within ±30 ms) and how loud. */
const mixVsScene = async (a, b) => {
  const got = await page.evaluate(async ([a, b]) => { const buf = await window.__clipora.mix(a, b); return Array.from(buf.getChannelData(0)); }, [a, b]);
  const ref = master.subarray(Math.round(a * SR), Math.round(b * SR));
  const oa = onsets(ref), ob = onsets(Float32Array.from(got));
  let best = -1;
  for (let L = -3; L <= 3; L++) best = Math.max(best, corr(oa, ob, L));
  const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
  return { match: best, level: rms(got) / rms(ref) };
};

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await page.click('.asset-tab:has-text("Media")');
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles([...files, ...extra]);
for (const n of ['cam1', 'cam2', 'cam3', 'cam4', 'other']) await page.locator(`button[aria-label="Add ${n} to the timeline"]`).waitFor({ state: 'attached', timeout: 30000 });
await idle();
await wait(800);
for (const n of ['cam1', 'cam2', 'cam3']) {
  await seek(100);
  await page.locator(`button[aria-label="Add ${n} to the timeline"]`).evaluate((b) => b.click());
  await wait(500);
}
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.filter((c) => c.kind === 'video').length === 3, null, { timeout: 5000 });
const vids = (await P()).clips.filter((c) => c.kind === 'video').sort((a, b) => a.start - b.start);
ok(vids.map((c) => c.name).join() === 'cam1,cam2,cam3', 'three camera recordings on the main track');

// ---- select them and make the multi-camera clip ----
await page.click(`[data-clip="${vids[0].id}"]`, { position: { x: 20, y: 14 } });
for (const c of vids.slice(1)) await page.click(`[data-clip="${c.id}"]`, { position: { x: 20, y: 14 }, modifiers: ['Shift'] });
await wait(300);
ok((await page.locator('[data-testid="make-multicam"]').isEnabled()), 'with the three selected, the Selection tab offers Make multi-camera clip');
await page.click('[data-testid="make-multicam"]');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.some((c) => c.multicam), null, { timeout: 30000 });
await wait(500);
let p = await P();
const m = p.clips.find((c) => c.multicam).multicam;
const offs = m.angles.map((a) => a.offset);
ok(Math.abs(offs[0] - 2) < 0.02 && Math.abs(offs[1]) < 0.02 && Math.abs(offs[2] - 7.3) < 0.02, `lined up by sound: Camera 1 at ${f2(offs[0])} s, Camera 2 at ${f2(offs[1])} s, Camera 3 at ${f2(offs[2])} s (2, 0 and 7.3)`);
ok(/lined up by their sound/.test(await toast()), `it says so ("${await toast()}")`);
let ps = await parts();
ok(ps.length === 3 && ps.map((x) => x.k).join() === '1,0,2' && Math.abs(ps[0].start) < 0.01 && Math.abs(ps[1].start - 2) < 0.03 && Math.abs(ps[2].start - 18) < 0.03 && Math.abs(ps[2].end - 19.3) < 0.03,
  `it starts with Camera 2 until Camera 1 begins, then Camera 1, then Camera 3 after Camera 1 ends (${ps.map((x) => `${x.k + 1}: ${f2(x.start)}-${f2(x.end)}`).join(', ')})`);
ok(p.clips.filter((c) => c.kind === 'video').every((c) => c.multicam), 'the three clips were replaced by it');
ok((await page.locator('.insp-tab[aria-selected="true"]').innerText()) === 'Cameras' && (await page.locator('.mc-tile').count()) === 3, 'the Cameras tab opens with a picture for each camera');
ok((await page.locator(`[data-clip="${ps[1].id}"] .clip-cam`).innerText()) === '1', 'the timeline marks each part with its camera number');

// ---- in step in the preview and the export ----
let fr = await frame(5);
ok(fr.cam === 1 && Math.abs(fr.bar - barAt(5)) < 3.1, `at 5 s Camera 1 shows, in step (bar at ${fr.bar}, scene says ${f2(barAt(5))})`);
fr = await frame(1);
ok(fr.cam === 2 && Math.abs(fr.bar - barAt(1)) < 3.1, `at 1 s Camera 2 shows, in step (bar at ${fr.bar}, scene says ${f2(barAt(1))})`);
await seek(8);
await wait(1200);
const tileTimes = await page.evaluate(() => [...document.querySelectorAll('.mc-tile video')].map((v) => v.currentTime));
ok(Math.abs(tileTimes[0] - 6) < 0.1 && Math.abs(tileTimes[1] - 8) < 0.1 && Math.abs(tileTimes[2] - 0.7) < 0.1, `each camera's picture is at the same moment (${tileTimes.map(f2).join(', ')} s into their files; 6, 8 and 0.7)`);

// ---- cut by clicking a camera ----
await page.click('[data-testid="mc-cam-3"]');
await wait(400);
ps = await parts();
const c3 = ps.find((x) => x.k === 2 && Math.abs(x.start - 8) < 0.04);
ok(!!c3 && Math.abs(c3.in - 0.7) < 0.04 && Math.abs(c3.end - 18) < 0.04, `clicking Camera 3 cuts at the playhead and shows it from there to the next cut (${c3 ? `${f2(c3.start)}-${f2(c3.end)} from ${f2(c3.in)} s into its file` : 'no part'})`);
fr = await frame(9);
ok(fr.cam === 3 && Math.abs(fr.bar - barAt(9)) < 3.1, `at 9 s Camera 3 shows, in step (bar at ${fr.bar}, scene says ${f2(barAt(9))})`);
ok((await page.locator('[data-testid="mc-cam-3"]').getAttribute('aria-pressed')) === 'true', 'its picture is marked as the one showing');

// ---- cut by number key ----
await seek(12);
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.press('2');
await wait(400);
ps = await parts();
const c2 = ps.find((x) => x.k === 1 && Math.abs(x.start - 12) < 0.04);
const after = ps.find((x) => c2 && Math.abs(x.start - c2.end) < 0.01);
ok(!!c2 && Math.abs(c2.end - 14) < 0.04 && after?.k === 2, `pressing 2 cuts to Camera 2 at the playhead; where it ends Camera 3 carries on (${ps.map((x) => `${x.k + 1}: ${f2(x.start)}-${f2(x.end)}`).join(', ')})`);
fr = await frame(13);
ok(fr.cam === 2 && Math.abs(fr.bar - barAt(13)) < 3.1, `at 13 s Camera 2 shows, in step (bar at ${fr.bar}, scene says ${f2(barAt(13))})`);

// ---- a camera with no picture there ----
await seek(1);
await page.click('[data-testid="mc-cam-3"]');
await wait(400);
ok(/Camera 3 has no picture here/.test(await toast()), `Camera 3 can't be picked where it has no picture ("${await toast()}")`);
ok((await page.locator('[data-testid="mc-cam-3"]').getAttribute('class')).includes('empty'), 'and its picture says so');

// ---- the sound: Camera 1's all the way through, or the camera showing ----
let s = await mixVsScene(6, 16);
ok(s.match > 0.85 && Math.abs(s.level - 1) < 0.2, `across the cuts the sound is Camera 1's, unbroken (matches the scene ${f2(s.match)}, level ${f2(s.level)})`);
await page.selectOption('select[aria-label="Sound from"]', '-1');
await wait(300);
s = await mixVsScene(12.1, 13.9);
const s3 = await mixVsScene(9, 11.9);
ok(s.match > 0.85 && Math.abs(s.level - 0.4) < 0.1 && Math.abs(s3.level - 0.8) < 0.15, `with The camera showing, each part plays its own camera's sound, in step (Camera 2 part: ${f2(s.match)} at level ${f2(s.level)}; Camera 3 part: level ${f2(s3.level)})`);
await page.selectOption('select[aria-label="Sound from"]', '0');
await wait(300);

// ---- cut while playing ----
await seek(3);
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.press('Space');
await page.waitForFunction(() => window.__clipora.editor.get().playing, null, { timeout: 5000 });
await wait(1200);
await page.keyboard.press('2');
await wait(600);
const still = await page.evaluate(() => window.__clipora.editor.get().playing);
await page.keyboard.press('Space');
await wait(300);
ps = await parts();
const live = ps.find((x) => x.k === 1 && x.start > 3.5 && x.start < 6.5);
ok(!!live && still, `pressing 2 while playing cuts where the playhead is and playback goes on (cut at ${live ? f2(live.start) : '-'} s, pressed about 1.2 s after starting at 3 s; still playing: ${still}; ${ps.map((x) => `${x.k + 1}: ${f2(x.start)}-${f2(x.end)}`).join(', ')})`);
// A frame of the export is on the frame grid: the first one after the cut.
const tf = live ? Math.ceil((live.start + 0.3) * 30) / 30 : 0;
fr = live ? await frame(tf) : { cam: 0, bar: -1 };
ok(fr.cam === 2 && Math.abs(fr.bar - barAt(tf)) < 3.1, `the part shows Camera 2 in step (bar at ${fr.bar}, scene says ${f2(barAt(tf))})`);

// ---- change a whole part ----
await seek(16);
await page.click('.seg[aria-label="Picking a camera"] button:has-text("Changes this part")');
const before16 = (await parts()).find((x) => x.start <= 16 && x.end > 16);
await page.click('[data-testid="mc-cam-1"]');
await wait(400);
const after16 = (await parts()).find((x) => x.start <= 16 && x.end > 16);
ok(after16?.k === 0 && Math.abs(after16.start - before16.start) < 0.01 && Math.abs(after16.end - before16.end) < 0.01, `Changes this part shows Camera 1 for the whole part, ${before16 ? f2(before16.start) : '-'} to ${before16 ? f2(before16.end) : '-'} s, without a new cut`);
await page.click('.seg[aria-label="Picking a camera"] button:has-text("Cuts at the playhead")');

// ---- undo ----
const n0 = (await parts()).length;
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.press('Control+z');
await wait(300);
ok((await parts()).find((x) => x.start <= 16 && x.end > 16)?.k === before16?.k && (await parts()).length === n0, 'undo puts the camera back');

// ---- export ----
await page.evaluate(() => document.activeElement?.blur());
await page.click('button:has-text("Export")');
await page.waitForSelector('.modal .export-grid');
await page.waitForFunction(() => document.querySelectorAll('.modal .seg[aria-label="Codec"] button').length === 4, null, { timeout: 15000 });
await wait(1000);
await page.click('.modal .seg[aria-label="Codec"] button:text-is("H.264")');
await page.click('.modal .seg[aria-label="Resolution"] button:text-is("480p")');
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.export-files li', { timeout: 400000 });
await wait(500);
const T = [1, 9, 13];
const back = await page.evaluate(async (T) => {
  const v = document.querySelector('.modal video.export-preview, .modal video');
  const b = await (await fetch(v.src)).blob();
  const out = [];
  for (const t of T) out.push(await window.__clipora.debug.readMedia(b, t));
  return out;
}, T).catch((e) => ({ error: String(e) }));
await page.click('.modal button[aria-label="Close"]');
const camOf = (g) => {
  // The grid's middle row, left of the bar: the camera's colour.
  const row = g.slice(32 * 9, 32 * 10);
  const c = row.filter((p) => !(p[0] > 200 && p[1] > 200 && p[2] > 200))[0] ?? [0, 0, 0];
  return c[0] > 150 && c[1] < 90 && c[2] < 90 ? 1 : c[1] > 90 && c[0] < 90 && c[2] < 90 ? 2 : c[2] > 150 && c[0] < 90 && c[1] < 90 ? 3 : 0;
};
const want = [2, 3, 2];
ok(!back.error && back.every((r, i) => r.grid && camOf(r.grid) === want[i]), `the exported video shows Camera 2 at 1 s, Camera 3 at 9 s and Camera 2 at 13 s (${back.error ?? back.map((r) => (r.grid ? camOf(r.grid) : '?')).join(', ')})`);

// ---- a recording with another sound lines up by its start ----
for (const n of ['cam4', 'other']) {
  await seek(100);
  await page.locator(`button[aria-label="Add ${n} to the timeline"]`).evaluate((b) => b.click());
  await wait(500);
}
p = await P();
const c4 = p.clips.find((c) => c.name === 'cam4'), co = p.clips.find((c) => c.name === 'other');
await page.click(`[data-clip="${c4.id}"]`, { position: { x: 20, y: 14 } });
await page.click(`[data-clip="${co.id}"]`, { position: { x: 20, y: 14 }, modifiers: ['Shift'] });
await wait(300);
await page.click('[data-testid="make-multicam"]');
await page.waitForFunction(() => new Set(window.__clipora.editor.get().project.clips.filter((c) => c.multicam).map((c) => c.multicam.group)).size === 2, null, { timeout: 30000 });
await wait(300);
const msg = await toast();
const m2 = (await P()).clips.find((c) => c.multicam?.name === 'Multi-camera 2')?.multicam;
ok(!!m2 && m2.angles.every((a) => a.offset === 0) && /Camera 2 didn't match Camera 1's sound/.test(msg), `a camera with another sound starts with Camera 1 and the message says so ("${msg}")`);
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.press('Control+z');
await wait(300);
ok(new Set((await P()).clips.filter((c) => c.multicam).map((c) => c.multicam.group)).size === 1, 'undo takes it back');
const g1 = (await P()).clips.find((c) => c.multicam).multicam.group;

// ---- kept after a reload ----
await wait(1500);
await page.reload();
await page.waitForSelector('.ratio-pick, .editor', { timeout: 20000 });
if (await page.locator('.ratio-pick').count()) {
  await page.locator('.projects .project-card').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
}
await wait(2500);
await idle();
ps = await parts();
ok(ps.length >= 6 && ps.every((x) => x.media), `the multi-camera clip is kept after a reload (${ps.length} parts)`);
s = await mixVsScene(6, 16);
ok(s.match > 0.85 && Math.abs(s.level - 1) < 0.2, `and its sound is still Camera 1's all the way (matches ${f2(s.match)}, level ${f2(s.level)})`);

// ---- turn into ordinary clips ----
await page.click(`[data-clip="${ps[2].id}"]`, { position: { x: 20, y: 14 } });
await wait(300);
await page.click('.insp-tab:has-text("Cameras")');
await page.click('[data-testid="mc-break"]');
await wait(500);
p = await P();
ok(!p.clips.some((c) => c.multicam?.group === g1), 'Turn into ordinary clips leaves ordinary clips');
s = await mixVsScene(6, 16);
ok(s.match > 0.85 && Math.abs(s.level - 1) < 0.2 && p.clips.some((c) => c.kind === 'audio' && c.name === 'Camera 1 (audio)'), `the sound is heard as before, Camera 1's on an audio track under the other cameras (matches ${f2(s.match)}, level ${f2(s.level)})`);
fr = await frame(9);
ok(fr.cam === 3 && Math.abs(fr.bar - barAt(9)) < 3.1, 'and the pictures are as they were');

ok(errs.length === 0, `no errors (${errs.slice(0, 3).join(' | ')})`);
await browser.close();
