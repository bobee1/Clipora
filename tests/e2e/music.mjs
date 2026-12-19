// Step 61 check: the music library (Clipora's own tracks, composed and played in code), heard and measured.
import { createRequire } from 'module';
import fs from 'fs';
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
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(250); };
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const db = (x) => 20 * Math.log10(Math.max(1e-9, x));


await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(600);
await page.click('.asset-tab:has-text("Audio")');
const navs = await page.$$eval('.asset-nav button', (b) => b.map((x) => x.textContent.trim()));
ok(navs.join('|') === 'Your audio|Music|Sound effects|Visualizer', `the Audio panel has Your audio, Music, Sound effects and Visualizer (${navs.join(', ')})`);
await page.click('.asset-nav button:has-text("Music")');
const lib = page.locator('[data-testid=music-library]');
await lib.waitFor();
const rows = lib.locator('[data-music]');
ok((await rows.count()) === 14, `14 tracks (${await rows.count()})`);
const chips = await lib.locator('.chips .chip').allInnerTexts();
ok(chips.join('|') === 'All|Upbeat|Chill|Electronic|Cinematic|Calm|Hip hop', `mood chips: ${chips.join(', ')}`);
await lib.locator('.chip:has-text("Calm")').click();
ok((await rows.count()) === 2 && (await rows.first().innerText()).includes('Deep Focus'), 'Calm shows its two tracks');
await lib.locator('input[aria-label="Search music"]').fill('lofi study');
ok((await rows.count()) === 1 && (await rows.first().getAttribute('data-music')) === 'night-bus', 'searching "lofi study" finds Night Bus');
await lib.locator('input[aria-label="Search music"]').fill('zzz');
ok((await rows.count()) === 0 && /No tracks match/.test(await lib.innerText()), 'a search with no match says so');
await lib.locator('input[aria-label="Search music"]').fill('');
await lib.locator('.chip:has-text("All")').click();
await lib.screenshot({ path: out + 'music-library.png' });

// ---------- every track: made quickly, at a steady loudness, in stereo, with no broken samples ----------
const ids = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-music')));
const stats = [];
for (const id of ids) stats.push({ id, ...(await page.evaluate((id) => window.__clipora.musicStats(id), id)) });
const slow = stats.filter((s) => s.ms > 6000);
ok(slow.length === 0, `every track is made in under 6 s (slowest ${Math.max(...stats.map((s) => s.ms)).toFixed(0)} ms, ${stats.find((s) => s.ms === Math.max(...stats.map((x) => x.ms))).id})`);
ok(stats.every((s) => s.nan === 0), 'no broken samples');
ok(stats.every((s) => s.peak <= 0.8902 && s.peak > 0.3), `no track goes over -1 dB (loudest ${Math.max(...stats.map((s) => s.peak)).toFixed(3)})`);
const rmsDb = stats.map((s) => db(s.rms));
const med = [...rmsDb].sort((a, b) => a - b)[Math.floor(rmsDb.length / 2)];
ok(rmsDb.every((x) => x > -28 && x < -9), `loudness is in a usable range (${Math.min(...rmsDb).toFixed(1)} to ${Math.max(...rmsDb).toFixed(1)} dB)`);
const spread = Math.max(...rmsDb) - Math.min(...rmsDb);
console.log('  levels: ' + stats.map((s) => `${s.id} ${db(s.rms).toFixed(1)}`).join(', '));
ok(stats.every((s) => db(s.side) > db(s.rms) - 30), 'every track is in stereo');
ok(stats.every((s) => s.duration > 50 && s.duration < 120), `lengths ${Math.min(...stats.map((s) => s.duration)).toFixed(0)} to ${Math.max(...stats.map((s) => s.duration)).toFixed(0)} s`);
ok(spread < 3, `every track plays at about the same loudness (within ${spread.toFixed(1)} dB)`);
void med;

// ---------- hearing one ----------
await page.locator('[data-music="night-bus"] button[aria-label="Play Night Bus"]').click();
await page.waitForFunction(() => window.__clipora.musicState().playing === 'night-bus' && !window.__clipora.musicState().making.length);
ok(await page.locator('[data-music="night-bus"] button[aria-label="Stop Night Bus"]').isVisible(), 'Play turns into Stop');
const bar = page.locator('[data-music="night-bus"] .music-progress');
ok(await bar.isVisible(), 'a position bar shows under the playing track');
await wait(1500);
const p1 = Number(await bar.getAttribute('aria-valuenow'));
ok(p1 >= 1, `the bar moves as it plays (${p1} s)`);
const bb = await bar.boundingBox();
await page.mouse.click(bb.x + bb.width * 0.5, bb.y + bb.height / 2);
await wait(400);
const half = Number(await bar.getAttribute('aria-valuenow'));
const nbLen = stats.find((s) => s.id === 'night-bus').duration;
ok(Math.abs(half - nbLen / 2) < 4, `clicking the middle of the bar jumps to the middle (${half} s)`);
await page.locator('[data-music="paper-planes"] button[aria-label="Play Paper Planes"]').click();
await wait(300);
ok((await page.evaluate(() => window.__clipora.musicState().playing)) === 'paper-planes', 'playing another track stops the first');
await page.locator('[data-music="paper-planes"] button[aria-label="Stop Paper Planes"]').click();
await wait(200);
ok((await page.evaluate(() => window.__clipora.musicState().playing)) === null, 'Stop stops it');

// ---------- adding one ----------
await page.evaluate(() => window.__clipora.seek(2));
await wait(200);
const before = (await P()).clips.length;
await page.locator('[data-music="neon-run"] button[aria-label="Add Neon Run"]').click();
await page.waitForFunction((n) => window.__clipora.editor.get().project.clips.length > n, before, { timeout: 30000 });
let p = await P();
const nc = p.clips.find((c) => c.name === 'Neon Run');
const spb = 60 / 126;
ok(!!nc && nc.kind === 'audio' && Math.abs(nc.start - 2) < 0.01, 'Add puts it on an audio track at the playhead');
ok(p.tracks.find((t) => t.id === nc.trackId)?.kind === 'audio', 'on an audio track, not the main track');
ok(Math.abs(nc.duration - (128 * spb + 2)) < 0.05, `its length is the whole track (${nc.duration.toFixed(2)} s)`);
ok(nc.beats?.length === 128 && Math.abs(nc.beats[1] - spb) < 1e-4 && Math.abs(nc.beats[127] - 127 * spb) < 1e-3, `its 128 beats are marked exactly (${nc.beats?.length})`);
ok((await page.evaluate(() => window.__clipora.editor.get().selection))[0] === nc.id, 'and it is selected');
const yours = await page.evaluate(() => window.__clipora.app && document.querySelector('.asset-nav button')?.textContent);
void yours;

// Measured in the mix: the beats are where the kicks are, and the intro is quieter than the body.
const m = await page.evaluate(async ({ id, spb }) => {
  const buf = await window.__clipora.mix(2, 2 + 40, [id]);
  const sr = buf.sampleRate;
  const d = buf.getChannelData(0);
  // Low band (kick) energy with a simple one-pole low-pass.
  const lp = new Float32Array(d.length);
  let y = 0;
  const a = Math.exp((-2 * Math.PI * 150) / sr);
  for (let i = 0; i < d.length; i++) lp[i] = y = (1 - a) * d[i] + a * y;
  const e = (t, w = 0.06) => {
    let s = 0;
    const i0 = Math.round(t * sr), n = Math.round(w * sr);
    for (let i = i0; i < i0 + n && i < lp.length; i++) s += lp[i] * lp[i];
    return s;
  };
  let on = 0, off = 0;
  for (let b = 16 + 4; b < 16 + 28; b++) {
    on += e(b * spb);
    off += e((b + 0.5) * spb);
  }
  const rms = (t0, t1) => {
    let s = 0;
    for (let i = Math.round(t0 * sr); i < Math.round(t1 * sr); i++) s += d[i] * d[i];
    return Math.sqrt(s / ((t1 - t0) * sr));
  };
  return { on, off, intro: rms(0.2, 16 * spb - 0.2), body: rms(16 * spb + 0.2, 48 * spb) };
}, { id: nc.id, spb });
ok(m.on > m.off * 4, `the kick lands on the marked beats (${(m.on / m.off).toFixed(1)}x more low end on the beat than between)`);
ok(db(m.body) - db(m.intro) > 3, `the intro builds into the body (${(db(m.body) - db(m.intro)).toFixed(1)} dB louder)`);

// Adding the same track again reuses its file.
const media0 = await page.evaluate(() => window.__clipora.media().length);
await page.evaluate(() => window.__clipora.seek(70));
await page.locator('[data-music="neon-run"]').dblclick();
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.filter((c) => c.name === 'Neon Run').length === 2, null, { timeout: 30000 });
ok((await page.evaluate(() => window.__clipora.media().length)) === media0, 'double-clicking adds it again, using the same file');
await undo();
ok((await P()).clips.filter((c) => c.name === 'Neon Run').length === 1, 'undo takes the second one away');
ok(!/Neon Run/.test(await page.locator('.asset-nav button:has-text("Your audio")').innerText()), 'library tracks stay out of Your audio');
await page.click('.asset-nav button:has-text("Your audio")');
ok(!(await page.locator('.asset-content').innerText()).includes('Neon Run'), 'and are not listed there');

ok(errs.length === 0, 'no errors: ' + errs.slice(0, 3).join(' | '));
await browser.close();
