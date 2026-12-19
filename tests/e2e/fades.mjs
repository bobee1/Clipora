// Step 76 check: fade handles. A selected clip with sound has a handle at each top corner of its waveform. Dragging
// the left one inwards fades the sound in over that time, with a tip naming it, rounded to a frame; the right one
// fades it out; the two never add up to more than the clip; a dashed ramp shows each fade; double-click takes a fade
// off; arrow keys move a handle by a tenth of a second; one undo puts each drag back; the Audio tab shows the same
// fades; a locked track's handles stay put.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });

function wav(secs, fn, sr = 44100) {
  const n = Math.round(sr * secs);
  const w = Buffer.alloc(44 + n * 2);
  w.write('RIFF', 0); w.writeUInt32LE(36 + n * 2, 4); w.write('WAVE', 8); w.write('fmt ', 12);
  w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22); w.writeUInt32LE(sr, 24); w.writeUInt32LE(sr * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34);
  w.write('data', 36); w.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.max(-1, Math.min(1, fn(i / sr))) * 32767), 44 + i * 2);
  return w;
}
const tone = wav(4, (t) => 0.4 * Math.sin(2 * Math.PI * 440 * t));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(300); };
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const rms = (id, a, b) => page.evaluate(async ([id, a, b]) => {
  const buf = await window.__clipora.mix(0, 4, [id]);
  if (!buf) return -1;
  const d = buf.getChannelData(0).subarray(Math.round(a * buf.sampleRate), Math.round(b * buf.sampleRate));
  let s = 0;
  for (let i = 0; i < d.length; i++) s += d[i] * d[i];
  return Math.sqrt(s / Math.max(1, d.length));
}, [id, a, b]);
// The same scale as volumeToLine in the core package.
const TOP = 20 * Math.log10(5);
const lineOf = (v) => (v <= 0 ? 0 : Math.max(0, Math.min(1, (20 * Math.log10(v) + 40) / (TOP + 40))));

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await page.click('.asset-tab:has-text("Audio")');
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: tone });
const add = page.locator('button[aria-label="Add tone"]');
await add.waitFor({ state: 'attached', timeout: 30000 });
await idle();
await wait(400);
await add.evaluate((b) => b.click());
await wait(800);
const au = (await P()).clips.find((c) => c.kind === 'audio');
ok(!!au && au.fadeIn === 0 && au.fadeOut === 0, 'a tone with no fades is on the timeline');
const C = page.locator(`[data-clip="${au.id}"]`);
const fin = C.locator('[data-testid=fade-in]'), fout = C.locator('[data-testid=fade-out]');
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await wait(200);
ok((await fin.evaluate((e) => getComputedStyle(e).opacity)) === '0', 'the handles stay hidden until the clip is picked');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), au.id);
await wait(300);
ok((await fin.evaluate((e) => getComputedStyle(e).opacity)) === '1' && (await fout.evaluate((e) => getComputedStyle(e).opacity)) === '1', 'picked, a handle shows at each top corner');
const cb = await C.boundingBox();
let hb = await fin.boundingBox();
ok(hb.x - cb.x > 5 && hb.x - cb.x < 16, `the fade-in handle sits in the left corner, just inside the trim handle (${(hb.x - cb.x).toFixed(1)} px)`);
const pps = cb.width / au.duration;
const fps = (await P()).fps;
const loud = await rms(au.id, 2, 3);
// 1. Fade in by dragging.
let x0 = hb.x + hb.width / 2, y0 = hb.y + hb.height / 2;
await page.mouse.move(x0, y0);
await page.mouse.down();
await page.mouse.move(x0 + 0.5 * pps, y0, { steps: 4 });
await page.mouse.move(x0 + 1.0 * pps, y0, { steps: 4 });
const tip = await C.locator('[data-testid=vol-tip]').innerText().catch(() => '');
await page.mouse.up();
await wait(300);
let c = await clip(au.id);
ok(Math.abs(c.fadeIn - 1) <= 1.5 / fps && Math.abs(c.fadeIn * fps - Math.round(c.fadeIn * fps)) < 1e-6, `dragging the left handle in fades in over about a second, on a frame (${c.fadeIn.toFixed(3)} s)`);
ok(/^Fade in (0\.9|1\.0|1\.1) s$/.test(tip), `a tip names it while dragging (${tip})`);
const start = await rms(au.id, 0, 0.25);
ok(start < loud * 0.3, `the sound starts quiet and rises (${start.toFixed(3)} at the start, ${loud.toFixed(3)} later)`);
ok((await C.locator('.fade-curve').count()) === 1, 'a dashed ramp shows the fade');
await undo();
ok((await clip(au.id)).fadeIn === 0, 'one undo takes it off');
// 2. Fade out.
hb = await fout.boundingBox();
x0 = hb.x + hb.width / 2;
await page.mouse.move(x0, y0);
await page.mouse.down();
await page.mouse.move(x0 - 1.5 * pps, y0, { steps: 6 });
await page.mouse.up();
await wait(300);
c = await clip(au.id);
ok(Math.abs(c.fadeOut - 1.5) <= 1.5 / fps, `dragging the right handle in fades out (${c.fadeOut.toFixed(3)} s)`);
const end = await rms(au.id, 3.8, 4);
ok(end < loud * 0.25, `the sound dies away at the end (${end.toFixed(3)})`);
await page.click('.insp-tab:has-text("Audio")').catch(() => {});
await wait(200);
const outBox = page.locator('input[aria-label="Fade out value"]');
ok((await outBox.count()) === 1 && Math.abs(Number(await outBox.inputValue()) - c.fadeOut) < 0.051, `the Audio tab shows the same fade out (${await outBox.inputValue().catch(() => '?')})`);
// 3. The two never add up to more than the clip.
hb = await fin.boundingBox();
x0 = hb.x + hb.width / 2;
await page.mouse.move(x0, y0);
await page.mouse.down();
await page.mouse.move(x0 + 6 * pps, y0, { steps: 6 });
await page.mouse.up();
await wait(300);
c = await clip(au.id);
ok(Math.abs(c.fadeIn + c.fadeOut - c.duration) < 1e-6, `dragged past the other fade, the fade in stops where the fade out starts (${c.fadeIn.toFixed(2)} + ${c.fadeOut.toFixed(2)})`);
// 4. Double-click takes a fade off; arrow keys nudge. (The two handles meet now; the fade-out one is on top.)
hb = await fout.boundingBox();
await page.mouse.dblclick(hb.x + hb.width / 2, hb.y + hb.height / 2);
await wait(300);
c = await clip(au.id);
ok(c.fadeOut === 0 && c.fadeIn > 2, 'double-clicking a handle takes its fade off');
hb = await fin.boundingBox();
await page.mouse.dblclick(hb.x + hb.width / 2, hb.y + hb.height / 2);
await wait(300);
ok((await clip(au.id)).fadeIn === 0, 'and the other one');
await fin.focus();
await page.keyboard.press('ArrowRight');
await page.keyboard.press('ArrowRight');
await wait(200);
ok(Math.abs((await clip(au.id)).fadeIn - 0.2) < 1e-6, 'ArrowRight moves the fade-in handle by a tenth of a second');
await page.keyboard.press('ArrowLeft');
await wait(200);
ok(Math.abs((await clip(au.id)).fadeIn - 0.1) < 1e-6 && (await fin.getAttribute('aria-valuetext')) === 'Fade in 0.1 s', 'ArrowLeft back, and it says so');
await fout.focus();
await page.keyboard.press('ArrowLeft');
await wait(200);
ok(Math.abs((await clip(au.id)).fadeOut - 0.1) < 1e-6, 'on the fade-out handle, ArrowLeft lengthens the fade');
await page.keyboard.press('ArrowRight');
await wait(200);
ok((await clip(au.id)).fadeOut === 0, 'and ArrowRight shortens it');
await blur();
// 5. A locked track.
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  const c = p.clips.find((x) => x.id === id);
  c.fadeIn = 0;
  p.tracks.find((t) => t.id === c.trackId).locked = true;
  e.set({ project: p, selection: [id] });
}, au.id);
await wait(300);
hb = await fin.boundingBox();
await page.mouse.move(hb.x + 4, hb.y + 4);
await page.mouse.down();
await page.mouse.move(hb.x + 4 + pps, hb.y + 4, { steps: 4 });
await page.mouse.up();
await wait(200);
ok((await clip(au.id)).fadeIn === 0, 'on a locked track the handles stay put');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
