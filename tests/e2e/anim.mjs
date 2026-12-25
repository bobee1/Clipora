// Step 4 check: animations.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const sel = () => page.evaluate(() => window.__clipora.editor.get().selection);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(150); await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const center = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
async function dragBy(from, dx, dy, opts = {}) {
  if (opts.shift) await page.keyboard.down('Shift');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (dx * i) / 8, from.y + (dy * i) / 8);
  await page.mouse.up();
  if (opts.shift) await page.keyboard.up('Shift');
}

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const mainId = p.tracks.find(t => t.kind === 'main').id;
const ocean = p.clips.filter(c => c.trackId === mainId).sort((a, b) => a.start - b.start)[0];
const text = p.clips.find(c => c.kind === 'text');
const frame = await page.locator('.player-frame').boundingBox();
const zoom = await page.evaluate(() => window.__clipora.editor.get().zoom);
const setNum = async (label, v) => {
  const box = page.locator(`input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await page.waitForTimeout(100);
};
const blur = () => page.evaluate(() => document.activeElement && document.activeElement.blur());
const boxCenter = async () => center(await page.locator('.cv-box').boundingBox());
const playing = () => page.evaluate(() => window.__clipora.editor.get().playing);
/** Share of near-white pixels inside a screen rectangle of the preview. */
const whiteShare = (r) => page.evaluate(({ r, f }) => {
  const cv = document.querySelector('.player-frame canvas');
  const sx = cv.width / f.width, sy = cv.height / f.height;
  const x = Math.max(0, Math.round((r.x - f.x) * sx)), y = Math.max(0, Math.round((r.y - f.y) * sy));
  const w = Math.min(cv.width - x, Math.round(r.width * sx)), h = Math.min(cv.height - y, Math.round(r.height * sy));
  const d = cv.getContext('2d').getImageData(x, y, w, h).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) n++;
  return n / (d.length / 4);
}, { r, f: frame });

// video clip: Animation tab
await page.click(`[data-clip="${ocean.id}"]`, { position: { x: 30, y: 20 } });
await page.click('.insp-tab:has-text("Animation")');
const inTiles = await page.locator('.anim-tile').count();
ok(inTiles >= 14, `In shows None and the presets (${inTiles} tiles)`);
ok(await page.locator('.anim-tile[aria-label="In animation: Typewriter"]').count() === 0, 'text-only presets are not offered for video');

// The preview is short, and a slow machine can freeze past its end, so note that playback started.
await page.evaluate(() => {
  const ed = window.__clipora.editor;
  window.__sawPlay = false;
  const off = ed.subscribe(() => { if (ed.get().playing) { window.__sawPlay = true; off(); } });
});
await page.click('.anim-tile[aria-label="In animation: Slide left"]');
await page.waitForTimeout(150);
let c = await clip(ocean.id);
ok(c.anim?.in?.id === 'slide-left' && c.anim.in.duration === 0.5, 'picking Slide left sets a half-second in animation');
ok(await page.evaluate(() => window.__sawPlay), 'picking a preset plays it in the preview');
await page.waitForTimeout(1400);
ok(!(await playing()), 'the preview stops after the animation');

await setNum('Duration', 1.5);
c = await clip(ocean.id);
ok(c.anim.in.duration === 1.5, 'duration can be typed in');
const mark = await page.locator(`[data-clip="${ocean.id}"] .anim-mark.in`).boundingBox();
ok(mark && Math.abs(mark.width - 1.5 * zoom) < 3, 'the timeline clip shows how long the in animation runs');

// the box on the preview follows the animation
await blur();
await seek(0.05);
const early = await boxCenter();
await seek(2);
const settled = await boxCenter();
ok(early.x > settled.x + frame.width * 0.5, 'at the start the clip is off to the right, sliding in');

// dragging mid-animation moves the clip's own position, not the animated one
await seek(0.3);
const x0 = c.transform.x.value ?? 0;
const from = await boxCenter();
await dragBy({ x: from.x, y: from.y }, 50, 0);
c = await clip(ocean.id);
const x1 = c.transform.x.keys ? null : c.transform.x.value;
ok(x1 !== null && Math.abs(x1 - x0 - 50 / frame.width) < 0.01, `dragging during the animation moves the clip by the drag (${(x1 - x0).toFixed(3)})`);
await page.keyboard.press('Control+z');

// out
await page.click('.anim-kinds button:has-text("Out")');
await page.click('.anim-tile[aria-label="Out animation: Fade out"]');
await page.waitForTimeout(100);
c = await clip(ocean.id);
ok(c.anim?.out?.id === 'fade-out' && c.anim.in?.id === 'slide-left', 'in and out can both be set');
ok(await page.locator(`[data-clip="${ocean.id}"] .anim-mark.out`).count() === 1, 'the out animation shows on the timeline clip');

// combo replaces in and out; undo brings them back
await page.click('.anim-kinds button:has-text("Combo")');
await page.click('.anim-tile[aria-label="Combo animation: Rock"]');
await page.waitForTimeout(100);
c = await clip(ocean.id);
ok(c.anim?.combo?.id === 'rock' && !c.anim.in && !c.anim.out, 'a combo replaces in and out');
await page.evaluate(() => window.__clipora.app && null);
await blur();
await page.keyboard.press('Control+z');
await page.waitForTimeout(150);
c = await clip(ocean.id);
ok(!c.anim?.combo && c.anim?.in?.id === 'slide-left' && c.anim?.out?.id === 'fade-out', 'undo brings back in and out');

// text: In, Out and Loop
await page.click(`[data-clip="${text.id}"]`, { position: { x: 8, y: 20 } });
await page.click('.insp-tab:has-text("Animation")');
const kinds = await page.locator('.anim-kinds button').allTextContents();
ok(kinds.join(',') === 'In,Out,Loop', 'text has In, Out and Loop');
await page.click('.anim-tile[aria-label="In animation: Typewriter"]');
await page.waitForTimeout(100);
await setNum('Duration', 2);
await blur();
await page.evaluate(() => window.__clipora.app && null);
await seek(text.start + 2.4);
await page.waitForTimeout(200);
const tbox = await page.locator('.cv-box').boundingBox();
// the left half of the text box only: the right half overlaps the video's own white title
const leftHalf = { x: tbox.x, y: tbox.y, width: tbox.width * 0.45, height: tbox.height };
const full = await whiteShare(leftHalf);
await seek(text.start + 0.3);
await page.waitForTimeout(200);
const part = await whiteShare(leftHalf);
ok(full > 0 && part < full * 0.7, `typewriter shows fewer letters early on (${(part * 1e4).toFixed(1)} vs ${(full * 1e4).toFixed(1)})`);
await page.screenshot({ path: out + 'anim-1.png' });

await page.click('.anim-kinds button:has-text("Loop")');
await page.click('.anim-tile[aria-label="Loop animation: Pulse"]');
await page.waitForTimeout(1500);
await setNum('Cycle length', 2);
c = await clip(text.id);
ok(c.anim?.loop?.id === 'pulse' && c.anim.loop.duration === 2 && c.anim.in?.id === 'type-in', 'a loop goes with the in animation, with its own cycle length');
await blur();
await seek(text.start + 2.5);
const w1 = (await page.locator('.cv-box').boundingBox()).width;
await seek(text.start + 3.0 - 0.02);
const w2 = (await page.locator('.cv-box').boundingBox()).width;
ok(w1 > w2 * 1.05, `pulse grows the text and shrinks it again (${w1.toFixed(0)} vs ${w2.toFixed(0)} px)`);

// hover preview on a tile
await page.hover('.anim-tile[aria-label="Loop animation: Spin"]');
await page.waitForTimeout(300);
const tr = await page.evaluate(() => getComputedStyle(document.querySelector('.anim-tile[aria-label="Loop animation: Spin"] .anim-card')).transform);
ok(tr && tr !== 'none', 'hovering a tile shows the movement');

// None clears
await page.click('.anim-tile[aria-label="Loop animation: None"]');
c = await clip(text.id);
ok(!c.anim?.loop && c.anim?.in, 'None clears just that slot');
await page.screenshot({ path: out + 'anim-2.png' });

console.log('errors:', errs.length ? errs.join('\n') : 'none');
await browser.close();
