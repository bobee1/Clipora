// Step 82 check: sound level meters. A sound file plays a tone at half scale (-6 dB) for two seconds, a quiet tone
// (-20 dB) for one, then one second at full scale. While it plays the meters beside the preview read about -6 dB on
// both sides, then fall to about -20 dB while the line holds -6 for a moment, then the red too-loud mark lights and
// stays after the sound stops until it is clicked. Balance all the way left leaves the right meter low. A muted clip
// leaves them still. The button under the preview hides and shows them, and that is kept after a reload.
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
const tones = wav(4, (t) => {
  const s = Math.sin(2 * Math.PI * 330 * t);
  return t < 2 ? 0.5 * s : t < 3 ? 0.1 * s : s >= 0 ? 1 : -1;
});

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
/** The meters now: level and held point per side in dB (null for silence), and the too-loud marks. */
const read = () => page.evaluate(() => window.__clipora.meters().map((c) => ({ level: isFinite(c.level) ? c.level : null, hold: isFinite(c.hold) ? c.hold : null, clipped: c.clipped })));
const playhead = () => page.evaluate(() => window.__clipora.getPlayhead());
/** Plays from `from` and waits until the playhead passes `until`. */
const playTo = async (from, until) => {
  await page.evaluate((t) => window.__clipora.seek(t), from);
  await wait(150);
  if (!(await page.evaluate(() => window.__clipora.editor.get().playing))) await page.click('.play-btn');
  await page.waitForFunction((u) => window.__clipora.getPlayhead() >= u || !window.__clipora.editor.get().playing, until, { timeout: 15000 });
};
const pause = async () => { if (await page.evaluate(() => window.__clipora.editor.get().playing)) await page.click('.play-btn'); await wait(100); };
const near = (a, b, d) => a !== null && Math.abs(a - b) <= d;
const M = page.locator('[data-testid=meters]');
const setClip = (id, fn) => page.evaluate(([id, fn]) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  new Function('c', fn)(p.clips.find((c) => c.id === id));
  e.set({ project: p });
}, [id, fn]);

await page.goto(URL);
await page.evaluate(() => localStorage.removeItem('clipora.meters'));
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
ok(await M.isVisible(), 'the meters show beside the preview');
ok((await page.locator('button[aria-label="Sound level meters"]').getAttribute('aria-pressed')) === 'true', 'the meters button is on');
const mb = await M.boundingBox(), fb = await page.locator('.player-frame').boundingBox();
ok(mb && fb && mb.x >= fb.x + fb.width - 1 && mb.height > 100, 'they stand to the right of the picture');
let r = await read();
ok(r.every((c) => c.level === null && !c.clipped), 'they are still before anything plays');

await page.click('.asset-tab:has-text("Audio")');
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles({ name: 'levels.wav', mimeType: 'audio/wav', buffer: tones });
const add = page.locator('button[aria-label="Add levels"]');
await add.waitFor({ state: 'attached', timeout: 30000 });
await idle();
await wait(400);
await add.evaluate((b) => b.click());
await wait(800);
const au = (await P()).clips.find((c) => c.kind === 'audio');
ok(!!au, 'the tones are on the timeline');

// 1. Half scale.
await playTo(0, 1.2);
r = await read();
ok(near(r[0].level, -6, 1.5) && near(r[1].level, -6, 1.5), `a half-scale tone reads about -6 dB on both sides (${r.map((c) => c.level?.toFixed(1))})`);
ok(near(r[0].hold, -6, 1.5) && !r[0].clipped && !r[1].clipped, `the held point is there too, with no too-loud mark (${r[0].hold?.toFixed(1)})`);
const txt = await M.locator('.meter-readout').innerText();
ok(near(parseFloat(txt), -6, 1.5), `the number under the meters says so (${txt})`);
const cover = await M.locator('[data-channel=L] .meter-cover').evaluate((e) => e.style.transform);
const frac = 1 - parseFloat(/scaleY\(([^)]+)\)/.exec(cover)?.[1] ?? '1');
ok(frac > 0.8 && frac < 0.9, `the bar stands at the -6 dB height (${(frac * 100).toFixed(0)}% up)`);
const holdLine = await M.locator('[data-channel=L] .meter-hold').evaluate((e) => ({ z: e.dataset.zone, o: e.style.opacity }));
ok(holdLine.z === 'warm' && holdLine.o === '1', 'the held line shows, in yellow');

// 2. The quiet tone: the bar falls, the line holds a moment.
await page.waitForFunction(() => window.__clipora.getPlayhead() >= 2.75, null, { timeout: 15000 });
r = await read();
ok(near(r[0].level, -20, 2.5), `the quiet tone reads about -20 dB (${r[0].level?.toFixed(1)})`);
ok(r[0].hold !== null && r[0].hold > r[0].level + 5, `while the line stays higher for a moment (${r[0].hold?.toFixed(1)})`);

// 3. Full scale: the red mark.
await page.waitForFunction(() => window.__clipora.getPlayhead() >= 3.6, null, { timeout: 15000 });
r = await read();
ok(r[0].clipped && r[1].clipped && r[0].level > -0.5, `full scale lights the too-loud mark (${r[0].level?.toFixed(1)} dB; a square wave overshoots a little once resampled)`);
ok((await M.locator('.meter-lamp').getAttribute('aria-pressed')) === 'true', 'the red mark is on');
await page.waitForFunction(() => !window.__clipora.editor.get().playing, null, { timeout: 15000 }).catch(() => {});
await pause();
// The held point stays 1.5 s, then falls 20 dB a second from the top: about 5 s to reach the bottom.
await wait(6000);
r = await read();
ok(r.every((c) => c.level === null && c.hold === null), 'after the sound stops the meters fall back to nothing');
ok(r.every((c) => c.clipped) && (await M.locator('.meter-readout').innerText()) === '-∞', 'but the too-loud mark stays');
await M.locator('.meter-lamp').click();
await wait(200);
r = await read();
ok(r.every((c) => !c.clipped) && (await M.locator('.meter-lamp').getAttribute('aria-pressed')) === 'false', 'clicking it clears it');

// 4. Balance all the way left.
await setClip(au.id, 'c.pan = -1');
await playTo(0, 1.2);
r = await read();
await pause();
ok(near(r[0].level, -6, 1.5) && (r[1].level === null || r[1].level < -30), `balance left leaves the right meter low (${r.map((c) => c.level?.toFixed(1) ?? 'silent')})`);
await setClip(au.id, 'delete c.pan');

// 5. A muted clip.
await wait(2500);
await setClip(au.id, 'c.muted = true');
await playTo(0, 1.2);
r = await read();
await pause();
ok(r.every((c) => c.level === null), 'a muted clip leaves the meters still');
await setClip(au.id, 'delete c.muted');

// 6. Hiding them.
await page.click('button[aria-label="Sound level meters"]');
await wait(300);
ok((await M.count()) === 0, 'the button hides the meters');
const fb2 = await page.locator('.player-frame').boundingBox();
ok(fb2.width >= fb.width - 1, 'and the picture keeps its room');
const pid = (await P()).id;
await wait(1200);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await wait(800);
ok((await M.count()) === 0, 'hidden stays hidden after a reload');
await page.click('button[aria-label="Sound level meters"]');
await wait(300);
ok(await M.isVisible(), 'and the button shows them again');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
