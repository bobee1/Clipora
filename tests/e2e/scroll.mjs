// Step 83 check: scrolling text. Rolling credits added from the Text panel come in below the frame, are in the
// middle half way through the clip and leave above it, in the export and the preview. Set speed moves them at the
// speed chosen, and Make the clip fit gives the clip the length of one pass. A news ticker runs right to left over a
// red strip that crosses the whole frame; the strip can be turned off. Down and Right run the other way, Off puts
// the text back in its place, and undo and a reload keep it right.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';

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
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const W = 320, H = 180;
/** White text in an export frame: how many pixels, and their middle as shares of the frame (x, y). Also red strip pixels. */
const shot = (t) => page.evaluate(async ([t, W, H]) => {
  const pts = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) pts.push([x / (W - 1), y / (H - 1)]);
  const px = await window.__clipora.stillPixels(t, pts, W, H);
  let n = 0, sx = 0, sy = 0, red = 0, redRows = new Set();
  px.forEach((p, i) => {
    if (Math.min(p[0], p[1], p[2]) > 170) { n++; sx += i % W; sy += Math.floor(i / W); }
    if (p[0] > 150 && p[1] < 90 && p[2] < 110) { red++; redRows.add(Math.floor(i / W)); }
  });
  return { n, x: n ? sx / n / (W - 1) : null, y: n ? sy / n / (H - 1) : null, red, redRows: [...redRows].sort((a, b) => a - b) };
}, [t, W, H]);
const S = page.locator('[data-testid=scroll]');
const dir = async (d) => { await S.locator(d ? `[data-scroll=${d}]` : '.retouch-look:has-text("Off")').click(); await wait(400); };

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await page.click('.asset-tab:has-text("Text")');
const presets = page.locator('[data-testid=scroll-presets]');
await presets.waitFor({ timeout: 5000 });
ok((await presets.locator('button').count()) === 2, 'the Text panel offers Rolling credits and News ticker');

// 1. Credits.
await presets.locator('button:has-text("Rolling credits")').click();
await wait(600);
const cr = (await P()).clips.find((c) => c.kind === 'text');
ok(cr?.text.scroll?.dir === 'up' && cr.duration === 10 && cr.text.content.includes('Directed by'), 'Rolling credits adds ten seconds of credits that move up');
ok((await page.evaluate(() => window.__clipora.editor.get().inspectorTab)) === 'anim' && (await S.locator('[data-scroll=up]').getAttribute('aria-pressed')) === 'true', 'its Animation tab shows Scroll, with Up on');
const a0 = await shot(0.03), a1 = await shot(2.5), a2 = await shot(5), a3 = await shot(9.97);
ok(a0.n < 40 && a3.n < 40, `at the start and the end the credits are off the frame (${a0.n} and ${a3.n} white pixels)`);
ok(a2.n > 300 && Math.abs(a2.y - 0.5) < 0.08 && Math.abs(a2.x - 0.5) < 0.05, `half way they are in the middle (${a2.y?.toFixed(2)})`);
ok(a1.n > 150 && a1.y > 0.62, `a quarter of the way they are coming up from the bottom (${a1.y?.toFixed(2)})`);
const a4 = await shot(7.5);
ok(a4.y < 0.38, `three quarters of the way they are going out at the top (${a4.y?.toFixed(2)})`);
await page.evaluate(() => window.__clipora.seek(5));
await wait(700);
const pv = await page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let n = 0, sy = 0;
  for (let i = 0; i < d.length; i += 4) if (Math.min(d[i], d[i + 1], d[i + 2]) > 170) { n++; sy += Math.floor(i / 4 / cv.width); }
  return n ? sy / n / cv.height : null;
});
ok(pv !== null && Math.abs(pv - 0.5) < 0.08, `the preview shows them in the middle too (${pv?.toFixed(2)})`);

// 2. Set speed and Make the clip fit.
await S.locator('.seg button:has-text("Set speed")').click();
await wait(400);
let c = await clip(cr.id);
ok(c.text.scroll.fit === false && c.text.scroll.speed === 0.15, 'Set speed starts at 15% of the frame each second');
const b2 = await shot(9.97);
ok(b2.n > 100 && a3.n < 40, `at that speed they are still on the frame when the clip ends (${b2.n} white pixels, against ${a3.n} when fitted)`);
const slow2 = await shot(2);
const box = S.locator('input[aria-label="Speed value"]');
await box.click(); await box.fill('40'); await box.press('Enter');
await wait(400);
c = await clip(cr.id);
const b3 = await shot(2);
ok(c.text.scroll.speed === 0.4 && b3.n > slow2.n * 1.5, `40% moves faster: more of the credits are in at 2 s (${b3.n} against ${slow2.n} white pixels)`);
await S.locator('button:has-text("Make the clip fit")').click();
await wait(400);
c = await clip(cr.id);
ok(c.duration > 3 && c.duration < 10, `Make the clip fit sets the length of one pass (${c.duration} s)`);
const b4 = await shot(c.duration / 2), b5 = await shot(c.duration - 0.03);
ok(Math.abs(b4.y - 0.5) < 0.08 && b5.n < 40, `then half way is the middle and the end is clear (${b4.y?.toFixed(2)}, ${b5.n})`);
await undo();
ok((await clip(cr.id)).duration === 10, 'undo puts the length back');
await S.locator('.seg button:has-text("Fit the clip")').click();
await wait(300);
ok(!(await clip(cr.id)).text.scroll.fit && (await clip(cr.id)).text.scroll.fit === undefined, 'Fit the clip again');

// 3. Down, then Off.
await dir('down');
const d1 = await shot(2.5);
ok(d1.y < 0.38, `Down comes in from the top (${d1.y?.toFixed(2)} a quarter of the way)`);
await dir(null);
const o1 = await shot(0.5);
ok(!(await clip(cr.id)).text.scroll && Math.abs(o1.y - 0.5) < 0.08, `Off puts the credits back in the middle (${o1.y?.toFixed(2)})`);
await undo();
ok((await clip(cr.id)).text.scroll?.dir === 'down', 'undo brings Down back');

// 4. A ticker after the credits.
// The playhead goes to the end of the credits, where the ticker is added.
await page.evaluate(() => window.__clipora.seek(10));
await wait(200);
await page.click('.asset-tab:has-text("Text")');
await presets.locator('button:has-text("News ticker")').click();
await wait(600);
const tk = (await P()).clips.find((x) => x.kind === 'text' && x.id !== cr.id);
ok(tk?.text.scroll?.dir === 'left' && !!tk.text.scroll.band && tk.start === 10 && tk.duration === 8, 'News ticker adds eight seconds that run left on a strip');
const t1 = await shot(12), t2 = await shot(15);
ok(t1.n > 50 && t2.n > 50 && t1.x > t2.x + 0.15, `it runs right to left (${t1.x?.toFixed(2)} then ${t2.x?.toFixed(2)})`);
ok(t1.y > 0.8, `low in the frame (${t1.y?.toFixed(2)})`);
const t0 = await shot(10.03);
ok(t0.n < 20 && t0.red > W * 4, `before the text comes in, the strip already crosses the frame (${t0.red} red pixels)`);
const rows = t0.redRows;
ok(rows.length > 4 && rows[0] / (H - 1) > 0.75, `the strip sits low, behind the line (rows ${rows[0]} to ${rows[rows.length - 1]})`);
const fullRow = await page.evaluate(async ([y, W]) => (await window.__clipora.stillPixels(10.03, Array.from({ length: W }, (_, x) => [x / (W - 1), y]), W, 180)).filter((p) => p[0] > 150 && p[1] < 90).length, [rows[Math.floor(rows.length / 2)] / (H - 1), W]);
ok(fullRow >= W - 2, `from the left edge to the right (${fullRow} of ${W})`);
await page.locator('button[role=switch][aria-label="Strip behind"]').click();
await wait(400);
ok((await shot(12)).red === 0 && !(await clip(tk.id)).text.scroll.band, 'turning the strip off takes it away');
await undo();
await dir('right');
const r1 = await shot(12), r2 = await shot(15);
ok(r1.x < r2.x - 0.15, `Right runs left to right (${r1.x?.toFixed(2)} then ${r2.x?.toFixed(2)})`);

// 5. Reload.
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await wait(1000);
ok((await clip(tk.id))?.text.scroll?.dir === 'right' && (await clip(cr.id))?.text.scroll?.dir === 'down', 'a reload keeps both');
ok((await shot(12)).red > W * 4, 'and the strip is still there');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
