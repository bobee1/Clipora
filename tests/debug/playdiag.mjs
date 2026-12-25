import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('../e2e/engine.cjs');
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
const st = () => page.evaluate(() => ({ ph: window.__clipora.getPlayhead(), playing: window.__clipora.editor.get().playing, busy: window.__clipora.app.get().busy, clips: window.__clipora.editor.get().project.clips.map((c) => c.kind + ' ' + c.start + '+' + c.duration).join(';') }));
console.log('before: ' + JSON.stringify(await st()));
await page.click('.play-btn');
for (let i = 0; i < 8; i++) { await wait(400); console.log('t' + i + ': ' + JSON.stringify(await st())); }
await page.click('.play-btn');
// the sample: music and video
await browser.close();
