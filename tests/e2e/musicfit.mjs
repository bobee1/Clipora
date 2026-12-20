// Step 91 check: fitting a song to a length. A library track (Sunday Drive, 112 bpm, 70.6 s) under a 40-second photo
// is fitted to the video: it becomes two clips that end at 40 s, joined at a bar line with whole bars taken out, so
// it keeps its start and its own ending, and it is heard without a gap at the join. Typing 90 s plays bars twice
// instead. A file of drum hits at 120 bpm is fitted on the beats heard in it; a plain tone with no beat just ends
// early with a fade. A clip played at another speed, and a song with something right after it, are refused with a
// reason. Undo and the clip menu work.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';

function wav(secs, fn, sr = 44100) {
  const n = Math.round(sr * secs);
  const w = Buffer.alloc(44 + n * 2);
  w.write('RIFF', 0); w.writeUInt32LE(36 + n * 2, 4); w.write('WAVE', 8); w.write('fmt ', 12);
  w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22); w.writeUInt32LE(sr, 24); w.writeUInt32LE(sr * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34);
  w.write('data', 36); w.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.max(-1, Math.min(1, fn(i / sr))) * 32767), 44 + i * 2);
  return w;
}
// Drum hits every half second starting at 0.25 s (a low thump that dies away), over a quiet hum.
const drums = wav(30, (t) => {
  const k = Math.floor((t - 0.25) / 0.5);
  const dt = t - 0.25 - k * 0.5;
  const hit = k >= 0 && dt < 0.12 ? Math.sin(2 * Math.PI * 70 * dt) * Math.exp(-dt * 30) * 0.8 : 0;
  return hit + 0.05 * Math.sin(2 * Math.PI * 330 * t);
});
const tone = wav(10, (t) => 0.3 * Math.sin(2 * Math.PI * 440 * t));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const undo = async () => { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z'); await wait(500); };
const toastText = async () => (await page.locator('.toast').last().innerText().catch(() => '')).trim();
const select = async (id) => { await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), id); await wait(200); const t = page.locator('.insp-tab:has-text("Audio")'); if (await t.count()) await t.first().click(); await wait(200); };
const byName = async (name) => (await P()).clips.filter((c) => c.name === name).sort((a, b) => a.start - b.start);
const S = page.locator('[data-testid=fit-section]');
const edit = (fn, arg) => page.evaluate(([src, arg]) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  new Function('p', 'arg', src)(p, arg);
  e.set({ project: p });
}, [fn, arg]);
const rms = (from, to) => page.evaluate(async ([from, to]) => {
  const b = await window.__clipora.mix(from, to);
  const d = b.getChannelData(0);
  let s = 0;
  for (let i = 0; i < d.length; i++) s += d[i] * d[i];
  return Math.sqrt(s / d.length);
}, [from, to]);

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
// A 40-second colour clip on the main track stands in for the video.
await page.evaluate(() => window.__clipora.seek(0));
await page.click('.asset-tab:has-text("Media")');
await page.click('.asset-nav button:has-text("Solid color")');
await page.locator('.color-chip').first().click();
await wait(400);
const main = (await P()).clips.find((c) => c.kind === 'color');
await edit("const c = p.clips.find((x) => x.kind === 'color'); c.duration = 40; c.start = 0;");
await wait(300);
ok(!!main && (await P()).clips.find((c) => c.kind === 'color').duration === 40, 'a 40-second clip is on the main track');

// 1. A library track, fitted to the video.
await page.click('.asset-tab:has-text("Audio")');
await page.click('.asset-nav button:has-text("Music")');
await page.evaluate(() => window.__clipora.seek(0));
const n0 = (await P()).clips.length;
await page.locator('[data-music="sunday-drive"] button[aria-label="Add Sunday Drive"]').click();
await page.waitForFunction((n) => window.__clipora.editor.get().project.clips.length > n, n0, { timeout: 30000 });
await idle();
let [song] = await byName('Sunday Drive');
const BAR = (4 * 60) / 112;
await select(song.id);
ok((await S.count()) === 1 && (await S.locator('[data-testid=fit-hint]').innerText()).includes('runs 70.6 s'), `the Audio tab has Fit to length (${await S.locator('[data-testid=fit-hint]').innerText().catch(() => '')})`);
ok((await S.locator('button.fit-video').innerText()).includes('40.0 s'), 'its button offers the video length, 40.0 s');
const loud = await rms(10, 30);
await S.locator('button.fit-video').click();
await wait(600);
let parts = await byName('Sunday Drive');
ok(parts.length === 2, `the song becomes two clips (${parts.length})`);
const [x, y] = parts;
const end = y.start + y.duration;
ok(Math.abs(end - 40) < 1e-6 && Math.abs(y.start - (x.start + x.duration)) < 1e-6, `side by side, ending at 40 s (${end.toFixed(3)})`);
const cutBars = (y.inPoint - (x.inPoint + x.duration)) / BAR;
ok(x.inPoint === 0 && Math.abs(cutBars - Math.round(cutBars)) < 1e-6 && Math.round(cutBars) === 14, `whole bars come out of the middle: ${cutBars.toFixed(3)} bars`);
ok(Math.abs((x.duration / BAR) - Math.round(x.duration / BAR)) < 1e-6 && x.duration > 70.6 * 0.12, `the join is on a bar line, after the opening (${(x.duration / BAR).toFixed(2)} bars in)`);
ok(y.fadeOut >= 1.9 && x.fadeOut === 0.03 && y.fadeIn === 0.03, `short fades at the join, and the last half bar fades out (${y.fadeOut} s)`);
ok((await toastText()).startsWith('Fitted to 40.0 s: took out 14 bars from the middle'), `a note says what happened (${await toastText()})`);
const j = x.start + x.duration;
const atJoin = await rms(j - 0.25, j + 0.25);
ok(atJoin > loud * 0.4, `the song is heard right through the join (${(atJoin / loud).toFixed(2)} of its usual level)`);
ok((await rms(40.05, 41)) < 1e-4, 'and nothing plays after 40 s');
await undo();
parts = await byName('Sunday Drive');
ok(parts.length === 1 && Math.abs(parts[0].duration - 70.57) < 0.05, 'undo puts the whole song back');

// 2. Longer: a typed length plays bars twice.
await select(song.id);
await S.locator('input[aria-label="Length to fit to, in seconds"]').fill('90');
await S.locator('button:has-text("Fit"):not(.fit-video)').click();
await wait(600);
parts = await byName('Sunday Drive');
const back = parts.length === 2 ? (parts[0].inPoint + parts[0].duration - parts[1].inPoint) / BAR : NaN;
ok(parts.length === 2 && Math.abs(parts[1].start + parts[1].duration - 90) < 1e-6 && Math.round(back) === 10 && Math.abs(back - Math.round(back)) < 1e-6, `90 s plays 10 bars of the middle twice (${back.toFixed?.(3)})`);
ok((await toastText()).includes('played 10 bars of the middle twice'), 'and says so');
await undo();

// 3. Something right after the song: no room to make it longer.
await edit("const s = p.clips.find((c) => c.name === 'Sunday Drive'); const o = structuredClone(s); o.id = 'blocker'; o.name = 'Next'; o.start = s.start + s.duration + 1; o.duration = 3; p.clips.push(o);");
await select(song.id);
await S.locator('input[aria-label="Length to fit to, in seconds"]').fill('90');
await S.locator('button:has-text("Fit"):not(.fit-video)').click();
await wait(400);
ok((await byName('Sunday Drive')).length === 1 && (await toastText()).includes('Move it, or the song, to make room'), 'a clip right after it on its track is not run over');
await edit("p.clips = p.clips.filter((c) => c.id !== 'blocker');");

// 4. Another speed.
await edit("const s = p.clips.find((c) => c.name === 'Sunday Drive'); s.speed = 1.5; s.duration = 47;");
await select(song.id);
ok((await S.locator('[data-testid=fit-hint]').innerText()).includes('Set the speed back to 1x') && (await S.locator('button.fit-video').isDisabled()), 'a clip played at another speed asks for 1x first');
await edit("const s = p.clips.find((c) => c.name === 'Sunday Drive'); s.speed = 1; s.duration = 70.57;");

// 5. The clip menu.
await page.click(`[data-clip="${song.id}"]`, { button: 'right', position: { x: 30, y: 12 } });
await wait(200);
await page.click('[role=menuitem]:has-text("Fit to the video")');
await wait(600);
ok((await byName('Sunday Drive')).length === 2, 'the clip menu has Fit to the video');
await undo();

// 6. Beats heard in a file of drum hits; no beat in a plain tone.
await page.click('.asset-nav button:has-text("Your audio")');
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles([{ name: 'drums.wav', mimeType: 'audio/wav', buffer: drums }, { name: 'tone.wav', mimeType: 'audio/wav', buffer: tone }]);
for (const n of ['drums', 'tone']) await page.locator(`button[aria-label="Add ${n}"]`).waitFor({ state: 'attached', timeout: 20000 });
await idle();
await page.evaluate(() => window.__clipora.seek(0));
await page.locator('button[aria-label="Add drums"]').click();
await wait(500);
const [dr] = await byName('drums');
await select(dr.id);
await S.locator('input[aria-label="Length to fit to, in seconds"]').fill('20');
await S.locator('button:has-text("Fit"):not(.fit-video)').click();
await wait(800);
const dp = await byName('drums');
const joinAt = dp[0].inPoint + dp[0].duration;
const bars = (dp.length === 2 ? dp[1].inPoint - joinAt : NaN) / 2;
ok(dp.length === 2 && Math.abs(dp[1].start + dp[1].duration - 20) < 1e-6, `the drum file fits to 20 s in two parts (${dp.length})`);
ok(Math.abs(((joinAt - 0.25) / 0.5) - Math.round((joinAt - 0.25) / 0.5)) < 0.06 && Math.abs(bars - Math.round(bars)) < 0.03 && Math.round(bars) === 5, `the join sits on a heard beat and whole 2-second bars come out (${joinAt.toFixed(3)} s, ${bars.toFixed(3)} bars)`);
await page.locator('button[aria-label="Add tone"]').click();
await wait(500);
const [tn] = await byName('tone');
await select(tn.id);
await S.locator('input[aria-label="Length to fit to, in seconds"]').fill('4');
await S.locator('button:has-text("Fit"):not(.fit-video)').click();
await wait(500);
const tp = await byName('tone');
ok(tp.length === 1 && Math.abs(tp[0].duration - 4) < 1e-6 && tp[0].fadeOut > 0.2 && (await toastText()).includes('No steady beat was heard'), `a sound with no beat just ends early with a fade (${tp[0].duration} s, ${await toastText()})`);

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
