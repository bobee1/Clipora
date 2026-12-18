// Step 57 check: auto edit — videos and pictures cut to a song's beats in a style.
import { createRequire } from 'module';
import fs from 'fs';
import { execFileSync } from 'child_process';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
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
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(300); };
const toast = () => page.locator('.toast').last().innerText().catch(() => '');

// A 20 s song at 120 beats a minute: a low thump every half second over a quiet hum.
const song = out + 'beat120.wav';
execFileSync('python3', ['-I', '-c', `
import sys, math, struct, wave
rate = 44100; n = rate * 20
w = wave.open(sys.argv[1], 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
buf = bytearray()
for i in range(n):
    t = i / rate
    s = 0.04 * math.sin(2 * math.pi * 330 * t)
    k = t % 0.5
    if k < 0.12: s += 0.85 * math.exp(-k * 30) * math.sin(2 * math.pi * (60 + 90 * math.exp(-k * 40)) * k)
    buf += struct.pack('<h', int(max(-1, min(1, s)) * 32000))
w.writeframes(bytes(buf)); w.close()
`, song]);

await page.goto(URL);
await page.click('text=Open a sample project');
await idle();
await wait(800);
await page.click('.asset-tab:has-text("Audio")');
await page.click('.asset-nav button:has-text("Your audio")').catch(() => {});
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles(song);
await idle();
await page.locator('button[aria-label="Add beat120"]').waitFor({ state: 'attached', timeout: 30000 });
const all = await assets();
const songId = all.find((a) => a.name === 'beat120').id;
const visual = all.filter((a) => (a.kind === 'video' || a.kind === 'image') && !a.derived && !a.placeholder);
ok(visual.length >= 2, `the sample project has videos and pictures to use (${visual.length})`);

await page.click('.asset-tab:has-text("Media")');
await page.click('.asset-nav button:has-text("Auto edit")');
const panel = page.locator('[data-testid=auto-edit]');
ok(await panel.isVisible(), 'the Media panel has an Auto edit tab');
ok(await panel.locator('.auto-tile').count() === visual.length, `every video and picture is offered (${await panel.locator('.auto-tile').count()})`);
ok(await panel.locator('.auto-tile[aria-pressed="true"]').count() === visual.length, 'all are picked to start, numbered in order');
ok((await panel.locator('.auto-style strong').allTextContents()).join() === 'Punchy,Smooth,Story,Flash', 'four styles: Punchy, Smooth, Story and Flash');
await panel.locator('select[aria-label="Song"]').selectOption(songId);
await wait(300);
ok(await panel.locator('.auto-style[aria-pressed="true"]').getAttribute('data-style') === 'smooth', 'Smooth is the style to start with');
const sum = await panel.locator('[data-testid=auto-summary]').innerText();
ok(/^\d+ shots, 0:20, cut to \d+ beats\.$/.test(sum) || /^\d+ shots, 20/.test(sum), `the summary tells the shots, the length and the beats (${sum})`);

// ---------- make it ----------
const before = await P();
const mainId = before.tracks.find((t) => t.kind === 'main').id;
const endOf = (p) => Math.max(0, ...p.clips.filter((c) => c.trackId === mainId).map((c) => c.start + c.duration));
const at = endOf(before);
await panel.locator('[data-testid=auto-make]').click();
await wait(600);
const after = await P();
const fresh = after.clips.filter((c) => !before.clips.some((b) => b.id === c.id));
const shots = fresh.filter((c) => c.trackId === mainId).sort((a, b) => a.start - b.start);
const music = fresh.find((c) => c.kind === 'audio');
ok(shots.length >= 8, `the edit is added: ${shots.length} shots on the main track`);
ok(Math.abs(shots[0].start - at) < 1e-6, `it starts where the main track ended (${shots[0].start.toFixed(3)} vs ${at.toFixed(3)})`);
ok(!!music && Math.abs(music.start - at) < 1e-6 && Math.abs(music.duration - 20) < 0.01, `the song is under it on an audio track, 20 s (${music?.duration})`);
const rel = shots.map((c) => c.start - at);
const offBeat = rel.slice(1).map((t) => Math.abs(t - Math.round(t)));
ok(Math.max(...offBeat) < 0.03, `with Smooth, every cut is on every second beat: a whole second apart here (worst ${Math.max(...offBeat).toFixed(3)} s off; ${rel.slice(0, 6).map((t) => t.toFixed(2)).join(', ')})`);
ok(Math.abs(shots[shots.length - 1].start + shots[shots.length - 1].duration - at - 20) < 0.02, 'the last shot ends with the song');
ok(shots.slice(0, -1).every((c) => c.transition?.id === 'mix') && !shots[shots.length - 1].transition, 'each cut gets a soft mix');
ok(shots.every((c) => c.anim?.combo?.id === 'ken-burns'), 'each shot zooms slowly');
ok(shots.filter((c) => c.kind === 'video').every((c) => c.muted), 'videos are muted so the song is heard');
ok((music?.beats?.length ?? 0) >= 30, `the song carries its beat marks for later edits (${music?.beats?.length})`);
const usedMedia = new Set(shots.map((c) => c.mediaId));
ok(usedMedia.size === visual.length, `every picked video and picture is used (${usedMedia.size})`);
const vids = shots.filter((c) => c.kind === 'video');
const byMedia = {};
for (const v of vids) (byMedia[v.mediaId] ??= []).push(v.inPoint);
ok(Object.values(byMedia).every((ins) => ins.every((x, i) => i === 0 || x > ins[i - 1])), 'a video used more than once shows a later part each time');
ok((await toast()).startsWith('Made a 20 s smooth edit with'), `it says what it made (${await toast()})`);
const px = await page.evaluate((t) => window.__clipora.stillPixels(t, [[0.5, 0.5], [0.3, 0.4]]), at + 3.5);
ok(px.some((c) => c[0] + c[1] + c[2] > 30), `the edit draws in an exported frame (${JSON.stringify(px)})`);
await undo();
ok((await P()).clips.length === before.clips.length, 'one undo takes the whole edit away');

// ---------- other styles and settings ----------
await panel.locator('.auto-style[data-style="punchy"]').click();
await panel.locator('[aria-label="Length"] button:has-text("15 s")').click();
await panel.locator('[data-testid=auto-make]').click();
await wait(600);
let p2 = await P();
let s2 = p2.clips.filter((c) => !before.clips.some((b) => b.id === c.id) && c.trackId === mainId).sort((a, b) => a.start - b.start);
const gaps = s2.slice(1).map((c, i) => c.start - s2[i].start);
ok(s2.length >= 25 && gaps.every((g) => Math.abs(g - 0.5) < 0.03), `Punchy cuts on every beat over 15 s (${s2.length} shots, gaps ${Math.min(...gaps).toFixed(2)} to ${Math.max(...gaps).toFixed(2)})`);
ok(s2.every((c) => !c.transition) && s2[0].anim?.in?.id === 'zoom-in', 'with quick zooms and no transitions');
await undo();
await panel.locator('.auto-style[data-style="story"]').click();
await panel.locator('[aria-label="Cut every"] button:has-text("2 beats")').click();
await panel.locator('[data-testid=auto-make]').click();
await wait(600);
p2 = await P();
s2 = p2.clips.filter((c) => !before.clips.some((b) => b.id === c.id) && c.trackId === mainId).sort((a, b) => a.start - b.start);
ok(s2.length >= 12 && s2.slice(1).every((c, i) => Math.abs(c.start - s2[i].start - 1) < 0.03), `Cut every 2 beats overrides the style's 4 (${s2.length} shots)`);
ok(s2.slice(0, -1).every((c) => /^push-/.test(c.transition?.id ?? '')), 'Story pushes between shots');
await undo();

// ---------- no song ----------
await panel.locator('select[aria-label="Song"]').selectOption('');
await wait(200);
ok(await panel.locator('[aria-label="Length"] button:has-text("Whole song")').isDisabled(), 'without a song, Whole song is off');
ok(await panel.locator('[aria-label="Cut every"] button:has-text("1 beat")').isDisabled(), 'and so are the beat choices');
await panel.locator('[aria-label="Length"] button:has-text("15 s")').click();
await panel.locator('[data-testid=auto-make]').click();
await wait(600);
p2 = await P();
const f3 = p2.clips.filter((c) => !before.clips.some((b) => b.id === c.id));
s2 = f3.filter((c) => c.trackId === mainId);
ok(s2.length === 5 && s2.every((c) => Math.abs(c.duration - 3) < 1e-6), `Story with no song makes 3 s shots at a steady pace (${s2.map((c) => c.duration).join(', ')})`);
ok(!f3.some((c) => c.kind === 'audio') && s2.filter((c) => c.kind === 'video').every((c) => !c.muted), 'no song is added and videos keep their sound');
await undo();

// ---------- nothing picked ----------
await panel.locator('.auto-all button:has-text("None")').click();
ok((await panel.locator('[data-testid=auto-summary]').innerText()) === 'Pick at least one video or picture.', 'with nothing picked it asks for media');
ok(await panel.locator('[data-testid=auto-make]').isDisabled(), 'and Make the edit is off');
await panel.locator('.auto-tile').nth(1).click();
ok(await panel.locator('.auto-tile[aria-pressed="true"] .auto-num').innerText() === '1', 'picking one numbers it 1');

ok(errs.length === 0, 'no errors: ' + errs.slice(0, 3).join(' | '));
await browser.close();
