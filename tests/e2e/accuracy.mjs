// Speed and accuracy: export reads video in order and keeps every frame exact, sound stays in sync, cuts and the
// playhead land on whole frames, playback keeps pictures with the sound, and the preview is drawn as sharp as shown.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, 'fixtures', 'framecode.mp4');
const args = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args });
const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const onFrame = (t) => Math.abs(t * 30 - Math.round(t * 30)) < 1e-6;
// Frame numbers read from a file with ffmpeg, from the grey blocks.
const readCodes = (file) => {
  const raw = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', file, '-vf', 'scale=64:36:flags=area', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 26 });
  const n = raw.length / (64 * 36), v = (e) => (e * 219) / 255 + 16, codes = [];
  for (let i = 0; i < n; i++) {
    const o = i * 64 * 36 + 18 * 64;
    codes.push(Math.round((v(raw[o + 31]) - 20) / 8) * 15 + Math.round((v(raw[o + 10]) - 20) / 14));
  }
  return codes;
};
const beeps = (file) => {
  const pcm = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', file, '-ac', '1', '-ar', '48000', '-f', 's16le', '-'], { maxBuffer: 1 << 28 });
  const a = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2), on = [];
  for (let i = 1; i < a.length; i++) if (Math.abs(a[i]) > 3000 && (!on.length || i - on[on.length - 1] > 24000)) on.push(i);
  return on.map((i) => i / 48000);
};
const exportVideo = async (name) => {
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("1080p")');
  const t0 = Date.now();
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 600000 });
  const secs = (Date.now() - t0) / 1000;
  const b64 = await page.evaluate(async () => {
    const buf = new Uint8Array(await (await fetch(document.querySelector('.modal video').src)).arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  });
  await page.click('.modal button[aria-label="Close"]');
  const f = out + name;
  fs.writeFileSync(f, Buffer.from(b64, 'base64'));
  return { f, secs };
};

await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 30000 });
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles(FIX);
const add = page.locator('button[aria-label="Add framecode to the timeline"]');
await add.waitFor({ state: 'attached', timeout: 30000 });
await idle();
await page.hover('.media-card:has-text("framecode")');
await add.click();
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 1, null, { timeout: 10000 });
await wait(1500);

// ---------- export: every frame exact, read in order, sound in sync ----------
let r = await exportVideo('accuracy-full.mp4');
let codes = readCodes(r.f);
const wrong = codes.map((c, i) => (c === i ? null : `${i}:${c}`)).filter(Boolean);
ok(codes.length === 360, `export has 360 frames for 12 s at 30 fps (${codes.length})`);
ok(wrong.length === 0, `every exported frame is the right source frame (${wrong.length} wrong${wrong.length ? ': ' + wrong.slice(0, 5).join(' ') : ''})`);
const reading = await page.evaluate(() => window.__clipora.exportReading());
ok(reading.decoded === 360 && reading.seeked === 0, `export decodes the video in order instead of seeking (${reading.decoded} decoded, ${reading.seeked} seeked)`);
ok(r.secs < 12 * 8, `a 12 s 1080p video with keyframes 10 s apart exports in under 8 times its length (${r.secs.toFixed(1)} s)`);
console.log(`  export took ${r.secs.toFixed(1)} s`);
let on = beeps(r.f);
const off = on.map((t) => Math.abs(t - Math.round(t)) * 1000);
ok(on.length === 12 && Math.max(...off) < 5, `the sound's beeps fall on the whole seconds, with their white frames (${on.length} beeps, worst ${Math.max(...off).toFixed(1)} ms)`);
const flashes = codes.map((c, i) => [c, i]).filter(([c]) => c % 30 === 0).map(([, i]) => i / 30);
ok(flashes.length === 12 && flashes.every((t, i) => Math.abs(t - i) < 1e-6), 'the white frames come at the same whole seconds');

// ---------- the playhead and cuts land on whole frames ----------
const zoom = await page.evaluate(() => window.__clipora.editor.get().zoom);
const sc = await page.locator('.tl-scroll').boundingBox();
const left = await page.evaluate(() => document.querySelector('.tl-scroll').scrollLeft);
await page.mouse.click(sc.x + 4.017 * zoom - left + 0.37, sc.y + 10);
let ph = await page.evaluate(() => window.__clipora.getPlayhead());
ok(onFrame(ph) && Math.abs(ph - 4.017) < 0.04, `a ruler click puts the playhead on a whole frame (${ph.toFixed(5)} s, frame ${(ph * 30).toFixed(3)})`);
let p = await P();
const id = p.clips[0].id;
const cb = await page.locator(`[data-clip="${id}"]`).boundingBox();
await page.mouse.click(cb.x + 2.513 * zoom + 0.41, cb.y + cb.height / 2);
ph = await page.evaluate(() => window.__clipora.getPlayhead());
ok(onFrame(ph), `clicking a clip moves the playhead to a whole frame (${(ph * 30).toFixed(3)})`);
await page.keyboard.press('Control+b');
p = await P();
ok(p.clips.length === 2 && p.clips.every((c) => onFrame(c.start) && onFrame(c.duration) && onFrame(c.inPoint)), `the cut splits on a whole frame (${p.clips.map((c) => (c.start * 30).toFixed(3) + '+' + (c.duration * 30).toFixed(3)).join(', ')})`);
const cutAt = Math.round(ph * 30);
// play a moment, then pause: the playhead rests on the frame showing
await page.evaluate(() => { window.__clipora.seek(6.0); window.__clipora.player.play(); });
await wait(730);
await page.evaluate(() => window.__clipora.player.pause());
ph = await page.evaluate(() => window.__clipora.getPlayhead());
ok(onFrame(ph) && ph > 6.2, `pausing leaves the playhead on a whole frame (${(ph * 30).toFixed(3)})`);
// trim the end of the second clip by dragging its handle an odd distance
p = await P();
const right = p.clips.find((c) => c.start > 0.01);
const rb = await page.locator(`[data-clip="${right.id}"]`).boundingBox();
await page.mouse.move(rb.x + rb.width - 2, rb.y + rb.height / 2);
await page.mouse.down();
await page.mouse.move(rb.x + rb.width - 2 - zoom * 0.7, rb.y + rb.height / 2, { steps: 4 });
await page.mouse.move(rb.x + rb.width - 2 - zoom * 1.4713, rb.y + rb.height / 2, { steps: 4 });
await page.mouse.up();
p = await P();
const r2 = p.clips.find((c) => c.id === right.id);
ok(r2.duration < right.duration - 1 && onFrame(r2.duration) && onFrame(r2.start), `trimming ends on a whole frame (${(r2.duration * 30).toFixed(3)} frames)`);
// move the second clip onto an overlay track by an odd distance: its start stays on a frame
// delete the first part: the export starts on the cut frame and runs to the trimmed end
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), p.clips.find((c) => c.id !== right.id).id);
await page.keyboard.press('Delete');
await wait(400);
p = await P();
ok(p.clips.length === 1 && p.clips[0].start === 0, 'the first part is gone and the rest moves to the start');
const keep = p.clips[0];
await page.evaluate(() => window.__clipora.seek(0));
r = await exportVideo('accuracy-cut.mp4');
codes = readCodes(r.f);
const want = Math.round(keep.duration * 30);
const bad = codes.map((c, i) => (c === cutAt + i ? null : `${i}:${c}`)).filter(Boolean);
ok(codes.length === want && bad.length === 0, `after the cut and trim, the export runs from frame ${cutAt} with no frame lost or repeated (${codes.length}/${want} frames, ${bad.length} wrong${bad.length ? ': ' + bad.slice(0, 4).join(' ') : ''})`);
on = beeps(r.f);
const firstBeep = Math.ceil(cutAt / 30) - cutAt / 30;
ok(on.length > 0 && Math.abs(on[0] - firstBeep) < 0.005, `the sound moves with the cut (first beep at ${on[0]?.toFixed(3)} s, wanted ${firstBeep.toFixed(3)} s)`);

// ---------- playback keeps pictures with the sound ----------
await page.keyboard.press('Control+z'); // undo the delete
await page.keyboard.press('Control+z'); // undo the trim
await page.keyboard.press('Control+z'); // undo the cut
await wait(500);
p = await P();
ok(p.clips.length === 1 && Math.abs(p.clips[0].duration - 12) < 1e-6, 'undo brings back the whole clip');
await page.evaluate(() => {
  window.__code = () => {
    const c = document.querySelector('.player-frame canvas'), x = c.getContext('2d', { willReadFrequently: true }), y = Math.round(c.height / 2);
    const px = (xx) => x.getImageData(Math.round((xx * c.width) / 64), y, 1, 1).data[1], v = (e) => (e * 219) / 255 + 16;
    return Math.round((v(px(31)) - 20) / 8) * 15 + Math.round((v(px(10)) - 20) / 14);
  };
});
await page.evaluate(() => window.__clipora.seek(1.0));
await wait(800);
const samples = await page.evaluate(async () => {
  const s = []; window.__clipora.player.play();
  const t0 = performance.now();
  while (performance.now() - t0 < 4000) { await new Promise((r) => requestAnimationFrame(r)); s.push([window.__clipora.getPlayhead(), window.__code()]); }
  window.__clipora.player.pause();
  return s;
});
const offs = samples.slice(15).map(([t, c]) => c - Math.floor(t * 30));
const avg = offs.reduce((a, b) => a + Math.abs(b), 0) / offs.length;
// Firefox draws a playing video's next frame, the one due at the screen's next refresh. On GitHub's test machine,
// which draws about 22 times a second, that is most of a frame ahead (tests/debug/playstart.mjs), so there it may be
// up to a frame and a half ahead on average.
const syncLimit = (process.env.BROWSER || 'chromium') === 'firefox' ? 1.5 : 1;
ok(avg < syncLimit, `while playing, the picture is within ${syncLimit === 1 ? 'a frame' : 'a frame and a half'} of the sound clock on average (${avg.toFixed(2)} frames, range ${Math.min(...offs)} to ${Math.max(...offs)})`);
ok(Math.max(...offs.map(Math.abs)) <= 4, 'and never more than 4 frames away');
// a jump while still keeps the right frame
for (const t of [7.2, 3.03, 11.5]) {
  const c = await page.evaluate(async (t) => {
    window.__clipora.seek(t);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    while (window.__clipora.player.pending) await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return window.__code();
  }, t);
  ok(c === Math.floor(t * 30 + 1e-6), `the preview shows frame ${Math.floor(t * 30 + 1e-6)} at ${t} s (${c})`);
}
// while the video is still seeking, the last picture stays up instead of a black flash
const during = await page.evaluate(async () => {
  window.__clipora.seek(9.0);
  const seen = [];
  for (let i = 0; i < 90; i++) { await new Promise((r) => requestAnimationFrame(r)); seen.push(window.__code()); if (i > 3 && !window.__clipora.player.pending) break; }
  return seen;
});
ok(during.every((c) => c === 345 || c === 270), `while a jump loads, the preview keeps the last picture, then shows the new one (${[...new Set(during)].join(', ')})`);

// ---------- the preview is drawn as sharp as it is shown ----------
const small = await page.evaluate(() => document.querySelector('.player-frame canvas').width);
ok(small === 960, `in a small player on a normal screen, the preview draws at half size (${small} wide)`);
await page.click('button[aria-label="Full screen preview"]');
await wait(800);
const big = await page.evaluate(() => [document.querySelector('.player-frame canvas').width, !!document.fullscreenElement]);
ok(big[0] > small, `full screen draws the preview sharper (${big[0]} wide)`);
await page.keyboard.press('Escape');
await wait(500);
const ctx2 = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 2 });
const page2 = await ctx2.newPage();
await page2.goto(URL);
await page2.waitForSelector('.ratio-pick', { timeout: 30000 });
await page2.locator('.ratio-pick').first().click();
await page2.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await page2.waitForTimeout(800);
const [hi, dpr] = await page2.evaluate(() => [document.querySelector('.player-frame canvas').width, window.devicePixelRatio]);
// (Firefox's test tool, in a window on a stand-in screen, may leave the screen at one pixel per point)
ok(dpr < 2 ? hi <= 960 : hi > 960 && hi <= 1920, `on a high-density screen the preview draws at the screen's pixels (${hi} wide at ${dpr} pixels per point)`);
await ctx2.close();

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
