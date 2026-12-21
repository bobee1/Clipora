// Step 108 check: velocity edit. A video clip rushes and slows in time with beats (a steady tempo or the music),
// keeping its place and length; the export shows the right source frame for every timeline frame.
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
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const src = (id, t) => page.evaluate(([id, t]) => window.__clipora.debug.sourceTime(id, t), [id, t]);
/** Source seconds per timeline second around t. */
const rate = async (id, t, h = 0.01) => ((await src(id, t + h)) - (await src(id, t - h))) / (2 * h);
const peak = async (id, a, b) => { let m = 0; for (let t = a; t < b; t += 0.01) m = Math.max(m, await rate(id, t)); return m; };
const info = () => page.textContent('[data-testid="velocity-info"]');
const V = async (id) => (await P()).clips.find((c) => c.id === id);
const readCodes = (file) => {
  const raw = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', file, '-vf', 'scale=64:36:flags=area', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 26 });
  const n = raw.length / (64 * 36), v = (e) => (e * 219) / 255 + 16, codes = [];
  for (let i = 0; i < n; i++) {
    const o = i * 64 * 36 + 18 * 64;
    codes.push(Math.round((v(raw[o + 31]) - 20) / 8) * 15 + Math.round((v(raw[o + 10]) - 20) / 14));
  }
  return codes;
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
await wait(800);
// A 5-second clip, so the fast parts have source to show.
await page.evaluate(() => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  p.clips[0].duration = 5;
  e.set({ project: p, selection: [p.clips[0].id] });
});
await wait(300);
const id = (await P()).clips[0].id;
await page.click('.insp-tab:has-text("Speed")');
await page.waitForSelector('.speed-modes');
const modes = await page.$$eval('.speed-modes button', (bs) => bs.map((b) => b.textContent.trim()));
ok(modes.join(',') === 'Normal,Curve,Velocity', `a video clip's Speed tab has Velocity (${modes.join(', ')})`);
await page.click('.speed-modes button:has-text("Velocity")');
await page.waitForSelector('[data-testid="velocity"]');
ok((await page.locator('[aria-label^="Velocity: "]').count()) === 3, 'it offers three styles');
ok((await page.inputValue('select[aria-label="Beats to follow"]')) === 'tempo', 'with no music it follows a steady tempo');
ok((await page.inputValue('input[aria-label="Beats a minute"]')) === '120', 'at 120 beats a minute');
ok(/^9 beats in this clip/.test(await info()), `it counts the beats in the clip (${await info()})`);

// ---- slow on the beat ----
await page.click('[aria-label="Velocity: Slow on the beat"]');
await wait(300);
let c = await V(id);
ok(c.speedCurve?.id === 'velocity' && c.velocity?.style === 'hit' && c.velocity.source === null && c.velocity.bpm === 120, 'Slow on the beat puts a velocity edit on the clip');
ok(c.start === 0 && Math.abs(c.duration - 5) < 1e-9, `the clip keeps its place and length (${c.start}, ${c.duration} s)`);
ok((await page.getAttribute('[aria-label="Velocity: Slow on the beat"]', 'aria-selected')) === 'true' && (await page.locator('.speed-modes button:has-text("Velocity") .anim-dot').count()) === 1, 'the style and the tab show it is on');
const slowAt = [];
for (const b of [1, 1.5, 2, 3.5]) slowAt.push(await rate(id, b + 0.02));
ok(slowAt.every((r) => r < 0.6), `it slows on the beats (${slowAt.map((r) => r.toFixed(2)).join(', ')}x)`);
const fast1 = await peak(id, 1.05, 1.5);
ok(fast1 > 2.5, `and rushes between them (up to ${fast1.toFixed(2)}x)`);
const shown = (await src(id, 5)) - c.inPoint;
ok(shown > 5 && shown <= 12 + 1e-3, `the clip shows more of its video, within what there is (${shown.toFixed(2)} s of 12)`);
ok(/Velocity/.test(await page.textContent(`[data-clip="${id}"] .clip-speed`)), 'the clip on the timeline is marked Velocity');
await page.screenshot({ path: out + 'v1-velocity.png' });

// ---- the export follows the curve frame by frame ----
await page.evaluate(() => document.activeElement?.blur());
await page.click('button:has-text("Export")');
await page.click('.modal .seg[aria-label="Resolution"] button:has-text("720p")');
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.modal video.export-preview', { timeout: 400000 });
const b64 = await page.evaluate(async () => {
  const buf = new Uint8Array(await (await fetch(document.querySelector('.modal video').src)).arrayBuffer());
  let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
});
await page.click('.modal button[aria-label="Close"]');
const file = out + 'v-velocity.mp4';
fs.writeFileSync(file, Buffer.from(b64, 'base64'));
const codes = readCodes(file);
const want = [];
for (let i = 0; i < codes.length; i++) want.push(Math.floor((await src(id, i / 30)) * 30 + 1e-6));
const off = codes.map((k, i) => Math.abs(k - want[i]));
const bad = off.filter((d) => d > 1).length;
ok(codes.length === 150, `the export has 150 frames for 5 s (${codes.length})`);
ok(bad === 0, `every exported frame is the source frame the curve asks for, within one (${bad} off; worst ${Math.max(...off)})`);
const steps = codes.slice(1).map((k, i) => k - codes[i]);
ok(Math.max(...steps) >= 3 && steps.filter((s) => s === 0).length >= 6, `it skips frames in the rush and repeats them in the slow parts (largest jump ${Math.max(...steps)}, ${steps.filter((s) => s === 0).length} repeats)`);

// ---- settings ----
await page.click('.insp-tab:has-text("Speed")').catch(() => {});
await page.waitForSelector('[data-testid="velocity"]');
await page.click('[data-testid="velocity"] .seg button:has-text("Every 2nd")');
await wait(300);
c = await V(id);
ok(c.velocity.every === 2 && /^5 beats in this clip/.test(await info()), `Every 2nd uses half the beats (${await info()})`);
ok((await rate(id, 1.02)) > 1.2 && (await rate(id, 1.52)) < 0.6, `the beats in between are no longer slowed (${(await rate(id, 1.02)).toFixed(2)}x at 1 s, ${(await rate(id, 1.52)).toFixed(2)}x at 1.5 s)`);
await page.click('[aria-label="Velocity: Burst on the beat"]');
await wait(300);
c = await V(id);
ok(c.velocity.style === 'burst' && (await rate(id, 1.5)) > 3 && (await rate(id, 2.0)) < 0.6, `Burst on the beat rushes on the beats (${(await rate(id, 1.5)).toFixed(2)}x) and is slow between (${(await rate(id, 2.0)).toFixed(2)}x)`);
await page.click('[aria-label="Velocity: Build to the beat"]');
await wait(300);
ok((await V(id)).velocity.style === 'build' && (await rate(id, 1.4)) > (await rate(id, 0.7)) * 2, `Build to the beat speeds up into each beat (${(await rate(id, 0.7)).toFixed(2)}x to ${(await rate(id, 1.4)).toFixed(2)}x)`);
const strength = page.locator('input[aria-label="Strength"]');
await strength.focus();
for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
await wait(300);
ok((await V(id)).velocity.strength === 100, 'the strength can be raised to 100');
await page.fill('input[aria-label="Beats a minute"]', '60');
await wait(300);
c = await V(id);
ok(c.velocity.bpm === 60 && /^2 beats in this clip/.test(await info()), `a slower tempo means fewer beats (${await info()})`);

// ---- remove and undo ----
await page.click('[data-testid="velocity-remove"]');
await wait(300);
c = await V(id);
ok(!c.speedCurve && !c.velocity && c.speed === 1 && Math.abs(c.duration - 5) < 1e-9, 'Remove velocity goes back to normal speed with the same length');
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.press('Control+z');
await wait(300);
ok((await V(id)).velocity?.style === 'build', 'undo brings it back');
await page.keyboard.press('Control+Shift+z');
await wait(300);
ok(!(await V(id)).velocity, 'redo takes it off again');

// ---- following the music ----
await page.click('.asset-tab:has-text("Audio")');
await page.click('.asset-nav button:has-text("Music")');
await page.evaluate(() => window.__clipora.seek(0));
await page.locator('[data-music="sunday-drive"] button[aria-label="Add Sunday Drive"]').click();
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 2, null, { timeout: 30000 });
await idle();
await wait(800);
const song = (await P()).clips.find((x) => x.kind === 'audio');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), id);
await wait(300);
await page.click('.insp-tab:has-text("Speed")');
await page.click('.speed-modes button:has-text("Velocity")');
await page.waitForSelector('[data-testid="velocity"]');
await page.selectOption('select[aria-label="Beats to follow"]', song.id);
await page.click('[data-testid="velocity"] .seg button:has-text("Every beat")');
await wait(300);
const n = Number((await info()).match(/^(\d+) beats/)?.[1] ?? 0);
ok(n >= 8 && n <= 10, `the music's beats are found (${await info()})`);
await page.click('[aria-label="Velocity: Slow on the beat"]');
await wait(300);
c = await V(id);
ok(c.velocity.source === song.id && c.velocity.style === 'hit', 'the velocity edit follows the music');
// The song runs at 112 beats a minute: it is slow at the beat times it found, wherever they fall.
const slows = [];
for (let t = 0.3; t < 4.8; t += 0.02) if ((await rate(id, t)) < 0.35) slows.push(t);
const groups = slows.filter((t, i) => i === 0 || t - slows[i - 1] > 0.1);
const gaps = groups.slice(1).map((t, i) => t - groups[i]);
const mean = gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length);
ok(groups.length >= 7 && Math.abs(mean - 60 / 112) < 0.04, `it slows once a beat at the music's tempo (${groups.length} slow spots, ${mean.toFixed(3)} s apart; 112 beats a minute is 0.536 s)`);
// An audio clip has no Velocity tab.
await page.evaluate((sid) => window.__clipora.editor.set({ selection: [sid] }), song.id);
await wait(300);
await page.click('.insp-tab:has-text("Speed")');
await wait(200);
ok((await page.locator('.speed-modes button:has-text("Velocity")').count()) === 0, 'a sound clip has no Velocity tab');
// The velocity edit is kept with the project.
await wait(1500);
await page.reload();
await page.waitForSelector('.ratio-pick, .editor', { timeout: 20000 });
if (await page.locator('.ratio-pick').count()) {
  await page.locator('.projects .project-card').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
  await wait(600);
}
ok((await V(id))?.velocity?.source === song.id, 'the velocity edit is still there after a reload');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
