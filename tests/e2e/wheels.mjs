// Step 51 check: colour wheels (lift, gamma, gain, offset) in the Adjust tab.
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
page.on('console', m => { if (m.type() === 'error' || /falls back/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(350); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await page.waitForTimeout(250); };
const redo = async () => { await blur(); await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(250); };
const deselect = () => page.evaluate(() => window.__clipora.editor.set({ selection: [], transitionSel: null }));
const rgbAt = (fx, fy, size = 0.03) => page.evaluate(({ fx, fy, size }) => {
  const cv = document.querySelector('.player-frame canvas');
  const s = Math.max(2, Math.floor(cv.height * size));
  const d = cv.getContext('2d').getImageData(Math.floor(cv.width * fx - s / 2), Math.floor(cv.height * fy - s / 2), s, s).data;
  const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; }
  return o.map(v => v / (d.length / 4));
}, { fx, fy, size });
const fmt = (c) => c.map(v => v.toFixed(0)).join(',');
const diff = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const mainId = p.tracks.find(t => t.kind === 'main').id;
const [c1] = p.clips.filter(c => c.trackId === mainId).sort((a, b) => a.start - b.start);
const text = p.clips.find(c => c.kind === 'text');

// Top half: flat greys at 64, 128 and 192. Bottom half: red, green, blue patches.
const png = await page.evaluate(() => {
  const W = 640, H = 360;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  [64, 128, 192].forEach((v, i) => { g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(i * W / 3, 0, W / 3 + 1, H / 2); });
  ['rgb(210,40,40)', 'rgb(50,180,70)', 'rgb(40,70,210)'].forEach((col, i) => { g.fillStyle = col; g.fillRect(i * W / 3, H / 2, W / 3 + 1, H / 2); });
  return c.toDataURL('image/png');
});
const spots = { g64: [1 / 6, 0.25], g128: [0.5, 0.25], g192: [5 / 6, 0.25], red: [1 / 6, 0.75], green: [0.5, 0.75], blue: [5 / 6, 0.75] };
const sample = async () => { const o = {}; for (const [k, [x, y]] of Object.entries(spots)) o[k] = await rgbAt(x, y); return o; };

const T = 1.5;
await page.click('.asset-tab:has-text("Media")').catch(() => {});
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await chooser.setFiles({ name: 'tones.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
const addBtn = page.locator('button[aria-label="Add tones to the timeline"]');
await addBtn.waitFor({ state: 'attached', timeout: 20000 });
const tb = await page.locator(`[data-clip="${text.id}"]`).boundingBox();
const sb = await page.locator('.tl-scroll').boundingBox();
const px = (tb.width / text.duration);
await addBtn.locator('..').dragTo(page.locator('.tl-scroll'), { targetPosition: { x: tb.x - sb.x + (T - text.start) * px + 2, y: tb.y - sb.y + tb.height / 2 } });
await page.waitForTimeout(400);
p = await P();
const img = p.clips.find(c => c.kind === 'image');
ok(!!img && img.trackId !== mainId, 'the tones picture sits on an overlay track');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), img.id);
const TT = img.start + 0.5;
await seek(TT);
const base = await sample();
ok(Math.abs(base.g128[0] - 128) < 3 && Math.abs(base.g64[0] - 64) < 3, `the preview shows the greys (${fmt(base.g64)} ${fmt(base.g128)} ${fmt(base.g192)})`);

await page.click('.insp-tab:has-text("Adjust")');
await page.waitForTimeout(200);
const sec = page.locator('[data-testid="wheels-section"]');
ok(await sec.count() === 1, 'the Adjust tab has a Colour wheels section');
const heads = await sec.evaluate((el) => [...el.parentElement.querySelectorAll(':scope > .grade-section > h4')].map((h) => h.textContent));
ok(heads.indexOf('Colour wheels') === heads.indexOf('Curves') + 1, `it comes right after Curves (${heads.join(', ')})`);
const names = await sec.locator('.wheel-head strong').allTextContents();
ok(names.join() === 'Lift,Gamma,Gain,Offset', `four wheels: ${names.join(', ')}`);
ok(await sec.locator('.wheel-puck').count() === 4 && await sec.locator('input[aria-label$="brightness"]').count() === 4, 'each has a colour point and a brightness slider');
ok((await sec.locator('button:has-text("Reset all wheels")').isDisabled()), 'Reset all wheels starts off');
await sec.scrollIntoViewIfNeeded();

const disc = (id) => sec.locator(`[data-wheel="${id}"] .wheel-disc`);
const puck = (id) => sec.locator(`[data-wheel="${id}"] .wheel-puck`);
// drag a wheel's point to angle a (degrees, 0 = red, 120 = green, 240 = blue) at strength r, in small steps
const dragTo = async (id, a, r) => {
  await disc(id).scrollIntoViewIfNeeded();
  const b = await disc(id).boundingBox();
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) {
    const k = (r * i) / 6;
    await page.mouse.move(cx + Math.cos((a * Math.PI) / 180) * k * b.width / 2, cy - Math.sin((a * Math.PI) / 180) * k * b.height / 2);
    await page.waitForTimeout(30);
  }
  await page.mouse.up();
  await page.waitForTimeout(250);
};

// Gain toward blue: the light grey turns blue far more than the dark grey.
await dragTo('gain', 240, 0.6);
let w = (await clip(img.id)).wheels;
ok(w?.gain && Math.abs(Math.hypot(w.gain.x, w.gain.y) - 0.6) < 0.05 && Math.abs(Math.atan2(w.gain.y, w.gain.x) * 180 / Math.PI + 120) < 4, `dragging the Gain point toward blue stores it (${w?.gain?.x.toFixed(2)}, ${w?.gain?.y.toFixed(2)})`);
// (a pointer at whole pixels, as Firefox's and WebKit's test tools give, can land a percent either side)
ok(/^toward blue, (59|60|61)%$/.test(await puck('gain').getAttribute('aria-valuetext')), `the point says where it leans ("${await puck('gain').getAttribute('aria-valuetext')}")`);
await seek(TT);
let now = await sample();
const tint = (c) => c[2] - c[0];
ok(tint(now.g192) > 25, `the highlights turn blue (${fmt(now.g192)})`);
ok(tint(now.g64) < tint(now.g192) / 2, `the shadows much less (${fmt(now.g64)})`);
const avg = (c) => (c[0] + c[1] + c[2]) / 3;
ok(Math.abs(avg(now.g128) - avg(base.g128)) < 8, `a colour push alone keeps the brightness about the same (${avg(base.g128).toFixed(0)} to ${avg(now.g128).toFixed(0)})`);
await page.screenshot({ path: out + 'w1-gain.png' });

// One drag is one undo step.
await dragTo('lift', 0, 0.8);
w = (await clip(img.id)).wheels;
ok(w?.lift && w.lift.x > 0.7, 'dragging Lift toward red stores it');
await seek(TT);
now = await sample();
ok(now.g64[0] - now.g64[2] > 20, `the shadows turn red (${fmt(now.g64)})`);
await undo();
w = (await clip(img.id)).wheels;
ok(!w?.lift && w?.gain, 'one undo takes back the whole Lift drag and keeps Gain');

// Keyboard: arrows nudge the point, Delete clears it.
await puck('gamma').focus();
for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowUp');
await page.waitForTimeout(200);
w = (await clip(img.id)).wheels;
ok(w?.gamma && Math.abs(w.gamma.y - 0.1) < 0.005 && Math.abs(w.gamma.x) < 0.005, `arrow keys nudge the point (y ${w?.gamma?.y.toFixed(2)})`);
await page.keyboard.press('Delete');
await page.waitForTimeout(200);
ok(!(await clip(img.id)).wheels?.gamma, 'Delete clears it');

// Brightness: Offset brightness lifts the whole picture.
const off = sec.locator('input[aria-label="Offset brightness value"]');
await off.fill('25');
await off.press('Enter');
await page.waitForTimeout(250);
ok(Math.abs((await clip(img.id)).wheels.offset.l - 0.25) < 1e-6, 'typing 25 in Offset brightness stores it');
const beforeOff = now;
await seek(TT);
now = await sample();
ok(avg(now.g64) - avg(beforeOff.g64) > 15 && avg(now.g192) > avg(beforeOff.g192), `the whole picture gets brighter (${avg(beforeOff.g64).toFixed(0)} to ${avg(now.g64).toFixed(0)})`);

// Double-click clears the colour but keeps that wheel's brightness.
await dragTo('offset', 120, 0.5);
ok((await clip(img.id)).wheels.offset.x < -0.2, 'Offset leans green');
await disc('offset').dblclick({ position: { x: 5, y: 60 } });
await page.waitForTimeout(250);
w = (await clip(img.id)).wheels;
ok(w.offset && w.offset.x === 0 && w.offset.y === 0 && Math.abs(w.offset.l - 0.25) < 1e-6, 'double-clicking clears the colour and keeps the brightness');

// Per-wheel and all-wheel reset.
await sec.locator('button[aria-label="Reset offset"]').click();
await page.waitForTimeout(200);
w = (await clip(img.id)).wheels;
ok(!w.offset && w.gain, 'the wheel reset clears only that wheel');
ok(await sec.locator('[data-wheel="gain"]').evaluate((el) => el.classList.contains('edited')), 'a changed wheel is marked');
await sec.locator('button:has-text("Reset all wheels")').click();
await page.waitForTimeout(200);
ok(!(await clip(img.id)).wheels, 'Reset all wheels clears them');
await seek(TT);
now = await sample();
ok(diff(now.g192, base.g192) < 4 && diff(now.g64, base.g64) < 4, `the picture is back as it was (${fmt(now.g192)})`);
await dragTo('gain', 60, 0.5);
const plainReset = page.locator('.insp-body button').filter({ hasText: /^Reset$/ });
await plainReset.click();
await page.waitForTimeout(200);
ok(!(await clip(img.id)).wheels, 'the Adjust Reset button clears the wheels too');

// Wheels save with the project and survive a reload.
await dragTo('gain', 240, 0.4);
ok(!!(await clip(img.id)).wheels?.gain, 'a new Gain colour is set');
const pid = (await P()).id;
await page.waitForTimeout(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(1500);
const back = (await P()).clips.find((c) => c.id === img.id);
ok(!!back?.wheels?.gain, 'the wheels are kept after a reload');

// An adjustment layer has the wheels too and they colour what is below it.
await deselect();
await seek(TT);
const base2 = await sample();
await page.click('.asset-tab:has-text("Adjust")');
await page.click('button:has-text("Add adjustment layer")');
await page.waitForTimeout(300);
await page.click('.insp-tab:has-text("Adjust")').catch(() => {});
await page.waitForTimeout(200);
ok(await page.locator('[data-testid="wheels-section"]').count() === 1, 'an adjustment layer has Colour wheels too');
await page.locator('[data-testid="wheels-section"]').scrollIntoViewIfNeeded();
await dragTo('offset', 0, 0.8);
await seek(TT);
now = await sample();
ok(now.g128[0] - base2.g128[0] > 10 && now.g128[2] < base2.g128[2], `the layer's Offset tints everything below red (${fmt(base2.g128)} to ${fmt(now.g128)})`);

ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
