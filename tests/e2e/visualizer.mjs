// Step 80 check: the audio visualizer. A sound file plays a low tone, then a high tone, then silence. A Bars
// visualizer added from the Audio panel's Visualizer section covers the sound and, in the export, its left (low)
// bars stand tall during the low tone and its right (high) bars during the high tone, and it lies flat in the
// silence. The preview shows the same. Mirror, Ring, Wave and Dots draw their own shapes; colours, sensitivity, the
// number of bars, the sound it follows, Fit to the sound, the clip menu's Add visualizer, undo and a reload work.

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
// 0-1.5 s a low tone, 1.5-3 s a high tone, 3-4 s silence.
const tones = wav(4, (t) => (t < 1.5 ? 0.5 * Math.sin(2 * Math.PI * 110 * t) : t < 3 ? 0.5 * Math.sin(2 * Math.PI * 5000 * t) : 0));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(400); };
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const vis = async () => (await P()).clips.filter((c) => c.kind === 'visualizer').sort((a, b) => a.start - b.start);
const S = page.locator('[data-testid=vis-settings]');

const W = 480, H = 270;
/**
 * The export frame at t, in a band from y0 to y1 (fractions of the height): for each column, how many pixels are lit
 * (any channel over 70), and the lit pixels' average colour.
 */
const frame = (t, y0 = 0.66, y1 = 0.94) => page.evaluate(async ([t, W, H, y0, y1]) => {
  const a = Math.round(H * y0), b = Math.round(H * y1), pts = [];
  for (let y = a; y < b; y++) for (let x = 0; x < W; x++) pts.push([x / (W - 1), y / (H - 1)]);
  const px = await window.__clipora.stillPixels(t, pts, W, H);
  const cols = new Array(W).fill(0), core = new Array(W).fill(0), coreRows = Array.from({ length: W }, () => []), rowsOf = Array.from({ length: W }, () => []);
  let r = 0, g = 0, bl = 0, n = 0;
  px.forEach((p, i) => {
    if (Math.max(p[0], p[1], p[2]) > 170) { core[i % W]++; coreRows[i % W].push(Math.floor(i / W)); }
    if (Math.max(p[0], p[1], p[2]) > 70) {
      const x = i % W;
      cols[x]++; rowsOf[x].push(Math.floor(i / W));
      r += p[0]; g += p[1]; bl += p[2]; n++;
    }
  });
  return { cols, core, coreRows, rowsOf, lit: n, rgb: n ? [r / n, g / n, bl / n] : [0, 0, 0], rows: b - a };
}, [t, W, H, y0, y1]);
const most = (f, a, b) => Math.max(...f.cols.slice(Math.round(W * a), Math.round(W * b)));
/** Separate shapes across the strip, counting only their bright middles (a glow can join neighbours). */
const runs = (f) => { let k = 0; for (let x = 1; x < W; x++) if (f.core[x] > 0 && f.core[x - 1] === 0) k++; return k; };
/** Rows from the highest lit pixel to the lowest. */
const span = (f) => { const all = f.rowsOf.flat(); return all.length ? Math.max(...all) - Math.min(...all) : 0; };

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await page.click('.asset-tab:has-text("Audio")');
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles({ name: 'tones.wav', mimeType: 'audio/wav', buffer: tones });
const add = page.locator('button[aria-label="Add tones"]');
await add.waitFor({ state: 'attached', timeout: 30000 });
await idle();
await wait(400);
await add.evaluate((b) => b.click());
await wait(800);
const au = (await P()).clips.find((c) => c.kind === 'audio');
ok(!!au && au.start === 0, 'the tones are on the timeline from the start');

// 1. The Visualizer section and adding Bars.
await page.evaluate(() => window.__clipora.seek(0));
await page.click('.asset-nav button:has-text("Visualizer")');
const G = page.locator('[data-testid=vis-gallery]');
await G.waitFor({ timeout: 5000 });
ok((await G.locator('.vis-tile').count()) === 5, 'the Audio panel has five visualizer styles');
await G.locator('[data-vis=bars]').click();
await wait(600);
let vs = await vis();
ok(vs.length === 1 && vs[0].visualizer.style === 'bars', 'clicking Bars adds a visualizer');
const v0 = vs[0];
const tk = (await P()).tracks.find((t) => t.id === v0.trackId);
ok(tk?.kind === 'overlay' && v0.start === 0 && Math.abs(v0.duration - 4) < 0.01, `it sits on an overlay track over the sound (${v0.start}..${v0.duration})`);
ok((await page.evaluate(() => window.__clipora.editor.get().inspectorTab)) === 'visualizer' && (await S.count()) === 1, 'its settings open');
ok((await S.locator('[data-vis-style=bars]').getAttribute('aria-pressed')) === 'true', 'Bars is marked');

// 2. Low tone, high tone, silence.
const low = await frame(0.75), high = await frame(2.25), quiet = await frame(3.7);
ok(most(low, 0.12, 0.38) > low.rows * 0.6 && most(low, 0.62, 0.9) < low.rows * 0.2, `during the low tone the left bars stand tall (${most(low, 0.12, 0.38)} of ${low.rows}) and the right stay low (${most(low, 0.62, 0.9)})`);
ok(most(high, 0.62, 0.9) > high.rows * 0.5 && most(high, 0.12, 0.38) < high.rows * 0.2, `during the high tone the right bars stand tall (${most(high, 0.62, 0.9)}) and the left stay low (${most(high, 0.12, 0.38)})`);
ok(quiet.lit > 0 && most(quiet, 0.1, 0.9) < quiet.rows * 0.15, `in the silence it lies flat (${most(quiet, 0.1, 0.9)} px at most)`);
ok(runs(low) >= 28, `it is drawn as separate bars (${runs(low)})`);
const again = await frame(0.75);
ok(JSON.stringify(again.cols) === JSON.stringify(low.cols), 'the same moment draws the same picture');
const blank = await frame(0.75, 0.05, 0.4);
ok(blank.lit === 0, 'nothing is drawn above the strip');

// 3. The preview shows it too.
await page.evaluate(() => window.__clipora.seek(0.75));
await wait(700);
const prev = await page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const y0 = Math.round(cv.height * 0.66), h = Math.round(cv.height * 0.28);
  const d = cv.getContext('2d').getImageData(0, y0, cv.width, h).data;
  const cols = new Array(cv.width).fill(0);
  for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) > 70) cols[(i / 4) % cv.width]++;
  const m = (a, b) => Math.max(...cols.slice(Math.round(cv.width * a), Math.round(cv.width * b)));
  return { left: m(0.12, 0.38), right: m(0.62, 0.9), h };
});
ok(prev.left > prev.h * 0.6 && prev.right < prev.h * 0.2, `the preview shows the same bars (${prev.left} and ${prev.right} of ${prev.h})`);

// 4. Sensitivity and the number of bars.
const setNum = async (label, v) => {
  const box = S.locator(`input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await wait(400);
};
await setNum('Sensitivity', 25);
const soft = await frame(0.75);
ok((await vis())[0].visualizer.sensitivity === 0.25 && most(soft, 0.12, 0.38) < most(low, 0.12, 0.38) - 3, `lower sensitivity gives shorter bars (${most(soft, 0.12, 0.38)} against ${most(low, 0.12, 0.38)})`);
await undo();
ok((await vis())[0].visualizer.sensitivity === 1, 'undo puts the sensitivity back');
await setNum('Bars', 8);
const few = await frame(0.75);
ok(runs(few) === 8, `eight bars draw eight columns (${runs(few)})`);
await undo();

// 5. The other styles.
await S.locator('[data-vis-style=mirror]').click();
await wait(400);
const mir = await frame(0.75);
const tallest = mir.cols.indexOf(Math.max(...mir.cols));
const rs = mir.rowsOf[tallest];
const mid = (Math.min(...rs) + Math.max(...rs)) / 2;
ok(Math.abs(mid - (0.8 - 0.66) * H) < 4, `Mirror bars grow from the middle of the strip (middle at row ${mid.toFixed(1)})`);
await S.locator('[data-vis-style=dots]').click();
await wait(400);
const dots = await frame(0.75);
const dcol = dots.coreRows[dots.core.indexOf(Math.max(...dots.core))];
let gaps = 0;
for (let i = 1; i < dcol.length; i++) if (dcol[i] - dcol[i - 1] > 1) gaps++;
ok(gaps >= 3, `Dots light separate dots up a column (${gaps} gaps)`);
await S.locator('[data-vis-style=wave]').click();
await wait(400);
const wave = await frame(0.75);
const litCols = wave.cols.filter((c) => c > 0).length;
ok(litCols > W * 0.7 && litCols < W * 0.9, `Wave draws a line across the strip (${litCols} columns)`);
ok(span(wave) > low.rows * 0.5, `and it swings with the sound (${span(wave)} px high)`);
ok((await S.locator('input[aria-label="Bars value"]').count()) === 0, 'Wave has no Bars slider');
await S.locator('[data-vis-style=ring]').click();
await wait(400);
let rv = (await vis())[0];
ok(rv.visualizer.style === 'ring' && rv.transform.y.value === 0, 'Ring moves to the middle of the frame');
const ring = await frame(0.75, 0.2, 0.8);
const cx = ring.cols.slice(Math.round(W * 0.45), Math.round(W * 0.55));
ok(ring.lit > 500 && Math.max(...ring.cols.slice(0, Math.round(W * 0.2))) === 0 && Math.max(...cx) > 0, `Ring draws around the middle (${ring.lit} lit)`);
await S.locator('[data-vis-style=bars]').click();
await wait(400);
rv = (await vis())[0];
ok(rv.visualizer.style === 'bars' && rv.transform.y.value === 0.3, 'back to Bars, it moves down to the strip again');

// 6. Colours and glow.
await S.locator('.vis-swatch').nth(2).click();
await wait(400);
const pink = await frame(0.75);
ok((await vis())[0].visualizer.color === '#ff4d8d' && pink.rgb[0] > pink.rgb[2] + 40, `a colour pair colours the bars (${pink.rgb.map((x) => x.toFixed(0))})`);
const glowOn = pink.lit;
await S.locator('button[role=switch][aria-label=Glow]').click();
await wait(400);
const flat = await frame(0.75);
ok(!(await vis())[0].visualizer.glow && flat.lit < glowOn, `turning Glow off draws less around the bars (${flat.lit} against ${glowOn})`);

// 7. The sound it follows.
const sel = S.locator('select[aria-label="Sound it follows"]');
ok((await sel.locator('option').count()) === 2, 'Follows lists All sound and the tones');
await sel.selectOption(au.id);
await wait(400);
ok((await vis())[0].visualizer.source === au.id, 'it can follow the tones alone');
const followed = await frame(0.75);
ok(JSON.stringify(followed.cols) === JSON.stringify(flat.cols), 'following the only sound looks the same');
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  p.clips.find((c) => c.id === id).muted = true;
  e.set({ project: p });
}, au.id);
await wait(400);
const mutedF = await frame(0.75);
ok(most(mutedF, 0.1, 0.9) < mutedF.rows * 0.15, 'a muted sound leaves it flat');
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  delete p.clips.find((c) => c.id === id).muted;
  e.set({ project: p });
}, au.id);
await wait(300);

// 8. Fit to the sound.
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  const c = p.clips.find((c) => c.id === id);
  c.start = 1; c.duration = 1;
  e.set({ project: p });
}, v0.id);
await wait(300);
await S.locator('button:has-text("Fit to the sound")').click();
await wait(400);
rv = (await vis())[0];
ok(rv.start === 0 && Math.abs(rv.duration - 4) < 0.01, `Fit to the sound lines it up with the tones (${rv.start}..${rv.duration})`);

// 9. The clip menu.
await page.click(`[data-clip="${au.id}"]`, { button: 'right', position: { x: 40, y: 18 } });
await wait(200);
await page.locator('[role=menuitem]:has-text("Add visualizer")').click();
await wait(500);
vs = await vis();
ok(vs.length === 2, 'the clip menu adds a second visualizer');
const v2 = vs.find((x) => x.id !== v0.id);
ok(v2?.visualizer.source === au.id && v2.start === au.start && Math.abs(v2.duration - au.duration) < 0.01, 'it follows that clip and covers it');
await undo();
ok((await vis()).length === 1, 'undo takes it away');

// 10. Reload.
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await wait(1200);
rv = (await vis())[0];
ok(rv?.visualizer.color === '#ff4d8d' && rv.visualizer.source === au.id && !rv.visualizer.glow, 'a reload keeps its settings');
const after = await frame(0.75);
ok(most(after, 0.12, 0.38) > after.rows * 0.6, 'and it still moves with the sound');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
