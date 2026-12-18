// Step 52 check: Extract audio — take the sound out of a video file or a project video, as its own audio file.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, 'fixtures', 'framecode.mp4');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const assets = () => page.evaluate(() => window.__clipora.media().map((m) => m.asset));
const toast = () => page.locator('.toast').last().innerText().catch(() => '');
const ffprobe = (f) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f]).toString());
const beeps = (file) => {
  const pcm = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', file, '-ac', '1', '-ar', '48000', '-f', 's16le', '-'], { maxBuffer: 1 << 28 });
  const a = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2), on = [];
  for (let i = 1; i < a.length; i++) if (Math.abs(a[i]) > 3000 && (!on.length || i - on[on.length - 1] > 24000)) on.push(i);
  return on.map((i) => i / 48000);
};
const save = async (id, name) => {
  const b64 = await page.evaluate(async (id) => {
    const buf = new Uint8Array(await (await fetch(window.__clipora.mediaUrl(id))).arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  }, id);
  const f = out + name;
  fs.writeFileSync(f, Buffer.from(b64, 'base64'));
  return f;
};
const pickVideo = async (files) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid="extract-audio"] button:has-text("From a video file")')]);
  await chooser.setFiles(files);
  await wait(300);
  await idle();
  await wait(300);
};

await page.goto(URL);
await page.click('text=Open a sample project');
await idle();
await wait(800);
const before = await assets();
const videos = before.filter((a) => a.kind === 'video' && a.hasAudio);
ok(videos.length >= 1, `the sample project has a video with sound (${videos.length})`);

await page.click('.asset-tab:has-text("Audio")');
await page.click('.asset-nav button:has-text("Your audio")');
const box = page.locator('[data-testid="extract-audio"]');
ok(await box.isVisible(), 'Your audio has an Extract audio box');
ok(await box.locator('button:has-text("From a video file")').isVisible(), 'with a button to pick a video file');
ok(await box.locator('.extract-row').count() === videos.length, `and each project video with sound to take it from (${await box.locator('.extract-row').count()})`);

// ---------- from a file on the device ----------
await pickVideo(FIX);
let now = await assets();
const made = now.find((a) => a.name === 'framecode (sound)');
ok(!!made && made.kind === 'audio', 'picking framecode.mp4 adds "framecode (sound)" as audio');
ok(!now.some((a) => a.kind === 'video' && a.name === 'framecode'), 'the video itself is not added');
ok((await toast()).includes('Sound saved as framecode (sound)'), `it says so ("${await toast()}")`);
ok(Math.abs(made.duration - 12) < 0.06, `it is as long as the video (${made.duration.toFixed(3)} s)`);
ok(await page.locator('.audio-row:has-text("framecode (sound)")').isVisible(), 'it shows in Your audio');
const f = await save(made.id, 'extracted.m4a');
const info = ffprobe(f);
const src = ffprobe(FIX);
const srcA = src.streams.find((s) => s.codec_type === 'audio');
ok(info.streams.length === 1 && info.streams[0].codec_type === 'audio', 'the file holds sound only');
ok(info.streams[0].codec_name === srcA.codec_name && info.streams[0].sample_rate === srcA.sample_rate, `the sound is copied as it was, not re-encoded (${info.streams[0].codec_name}, ${info.streams[0].sample_rate} Hz)`);
const bSrc = beeps(FIX), bOut = beeps(f);
const off = bSrc.map((t, i) => Math.abs(t - (bOut[i] ?? -9)));
ok(bOut.length === bSrc.length && Math.max(...off) < 0.002, `every beep is where it was (${bOut.length} beeps, worst ${(Math.max(...off) * 1000).toFixed(2)} ms)`);

// It works like any audio: add it to the timeline.
await page.click('button[aria-label="Add framecode (sound)"]');
await wait(300);
let p = await P();
const clip = p.clips.find((c) => c.mediaId === made.id);
const track = p.tracks.find((t) => t.id === clip?.trackId);
ok(!!clip && track?.kind === 'audio', 'it goes on an audio track like any music');
ok(Math.abs(clip.duration - made.duration) < 0.05, 'at its full length');

// ---------- from a video in the project ----------
const v = videos[0];
const row = box.locator('.extract-row', { hasText: v.name }).first();
await row.locator('button').click();
await idle();
await wait(400);
now = await assets();
const fromV = now.find((a) => a.kind === 'audio' && a.fromVideo === v.id);
ok(!!fromV && fromV.name === `${v.name} (sound)`, `Extract on "${v.name}" adds "${fromV?.name}"`);
ok(Math.abs(fromV.duration - v.duration) < 0.06, `as long as its video (${fromV.duration.toFixed(2)} s against ${v.duration.toFixed(2)} s)`);
ok((await row.locator('button').innerText()) === 'Extracted' && (await row.locator('button').isDisabled()), 'the button then says Extracted');
ok(await page.locator(`.audio-row:has-text("${v.name} (sound)")`).innerText().then((t) => t.includes('from a video')), 'the audio says it came from a video');
const vf = await save(fromV.id, 'fromproject.m4a');
ok(ffprobe(vf).streams.every((s) => s.codec_type === 'audio'), 'and holds sound only');

// Removing it lets it be extracted again; doing so twice in a row doesn't make two.
await page.click(`button[aria-label="Remove ${fromV.name} from the project"]`);
await wait(300);
ok(!(await assets()).some((a) => a.id === fromV.id), 'it can be removed from the project');
ok((await row.locator('button').innerText()) === 'Extract' && !(await row.locator('button').isDisabled()), 'and then Extract is offered again');
await row.locator('button').click();
await idle();
await wait(300);
await page.evaluate((id) => window.__clipora.extractFromMedia(id), v.id);
await wait(300);
ok((await assets()).filter((a) => a.fromVideo === v.id).length === 1, 'asking twice keeps one copy');

// ---------- files with nothing to take ----------
const tmp = fs.mkdtempSync('/tmp/extract-');
const silent = path.join(tmp, 'silent.mp4');
execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:d=1:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', silent]);
const n0 = (await assets()).length;
await pickVideo(silent);
ok((await toast()).includes('silent.mp4 has no sound'), `a video with no sound says so ("${await toast()}")`);
ok((await assets()).length === n0, 'and adds nothing');
const txt = path.join(tmp, 'notes.txt');
fs.writeFileSync(txt, 'hello');
await pickVideo(txt);
ok((await toast()).includes("isn't a video"), `a file that isn't a video says so ("${await toast()}")`);

// ---------- kept after a reload ----------
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await wait(1000);
now = await assets();
ok(now.some((a) => a.name === 'framecode (sound)') && now.some((a) => a.fromVideo === v.id), 'both sounds are still there after a reload');
await page.click('.asset-tab:has-text("Audio")');
await page.click('.asset-nav button:has-text("Your audio")');
ok((await box.locator('.extract-row', { hasText: v.name }).first().locator('button').innerText()) === 'Extracted', 'and the video still shows Extracted');
await page.screenshot({ path: out + 'extract.png' });

fs.rmSync(tmp, { recursive: true, force: true });
ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
