// Step 84 check: styling part of a text. In "Big sale today", the word "sale" is chosen and made red: the export
// shows red letters between white ones. Making it twice the size makes those letters taller and the text wider;
// bold, italic and underline change only that word. Editing the text keeps the style on "sale". Shift-tap chooses a
// run of words, Back to the text's style takes it all off, and undo, the preview and a reload work.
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
const text = async () => (await P()).clips.find((c) => c.kind === 'text');
const W = 480, H = 270;
/** White and red letters in the export frame at 1 s: how many, their columns and rows. */
const shot = () => page.evaluate(async ([W, H]) => {
  const pts = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) pts.push([x / (W - 1), y / (H - 1)]);
  const px = await window.__clipora.stillPixels(1, pts, W, H);
  const g = () => ({ n: 0, x0: 1e9, x1: -1, y0: 1e9, y1: -1 });
  const white = g(), red = g(), any = g();
  const add = (o, x, y) => { o.n++; o.x0 = Math.min(o.x0, x); o.x1 = Math.max(o.x1, x); o.y0 = Math.min(o.y0, y); o.y1 = Math.max(o.y1, y); };
  px.forEach((p, i) => {
    const x = i % W, y = Math.floor(i / W);
    if (Math.max(p[0], p[1], p[2]) > 120) add(any, x, y);
    if (Math.min(p[0], p[1], p[2]) > 200) add(white, x, y);
    if (p[0] > 180 && p[1] < 80 && p[2] < 80) add(red, x, y);
  });
  return { white, red, any };
}, [W, H]);
const S = page.locator('[data-testid=part-style]');
const word = (i) => S.locator(`[data-word="${i}"]`);
const setColour = (v) => S.locator('input[type=color][aria-label="Word colour"]').evaluate((el, v) => {
  el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}, v);
const setNum = async (label, v) => {
  const box = S.locator(`input[aria-label="${label} value"]`);
  await box.click(); await box.fill(String(v)); await box.press('Enter');
  await wait(400);
};

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await page.click('.asset-tab:has-text("Text")');
await page.click('.asset-content .btn.primary:has-text("Add text")');
await wait(500);
const ta = page.locator('textarea[aria-label="Text"]');
await ta.click();
await ta.fill('Big sale today');
await blur();
await wait(400);
let t = await text();
ok(t?.text.content === 'Big sale today', 'a text says Big sale today');
await S.waitFor({ timeout: 5000 });
ok((await S.locator('.kw-word').count()) === 3, 'its Text tab lists its three words to choose');
const plain = await shot();
ok(plain.white.n > 200 && plain.red.n === 0, `before: all white (${plain.white.n} white pixels)`);

// 1. Colour one word.
await word(1).click();
await wait(200);
ok((await word(1).getAttribute('aria-pressed')) === 'true', 'tapping "sale" chooses it');
await setColour('#ff0000');
await wait(400);
t = await text();
ok(JSON.stringify(t.text.spans) === JSON.stringify([{ start: 4, end: 8, color: '#ff0000' }]), `"sale" gets its own colour (${JSON.stringify(t.text.spans)})`);
const red = await shot();
ok(red.red.n > 80 && red.white.n > 100, `the export shows red letters and white ones (${red.red.n} red, ${red.white.n} white)`);
const mid = (o) => (o.x0 + o.x1) / 2;
ok(red.red.x0 > plain.white.x0 + 10 && red.red.x1 < plain.white.x1 - 10 && Math.abs(mid(red.red) - mid(plain.white)) < 40, `the red word sits between the white ones (${red.red.x0}..${red.red.x1} inside ${plain.white.x0}..${plain.white.x1})`);
ok(Math.abs(red.any.x1 - red.any.x0 - (plain.any.x1 - plain.any.x0)) <= 2, 'colour alone leaves the text the same size');

// 2. Size.
await setNum('Word size', 200);
t = await text();
const big = await shot();
ok(t.text.spans[0].scale === 2, 'Word size 200% is kept on the word');
ok(big.red.y1 - big.red.y0 > (red.red.y1 - red.red.y0) * 1.8, `the word is about twice as tall (${big.red.y1 - big.red.y0} rows against ${red.red.y1 - red.red.y0})`);
ok(big.any.x1 - big.any.x0 > (plain.any.x1 - plain.any.x0) * 1.15, `the text grows wider (${big.any.x1 - big.any.x0} against ${plain.any.x1 - plain.any.x0})`);
const whiteRows = big.white.y1 - big.white.y0;
ok(Math.abs(whiteRows - (plain.white.y1 - plain.white.y0)) <= 3, 'the other words keep their size');
const box = await page.evaluate(() => window.__clipora.editor.get().selection.length);
ok(box === 1, 'the text stays chosen');
await undo();
ok(!(await text()).text.spans[0].scale, 'undo takes the size back');

// 3. Bold, italic, underline.
const before = (await shot()).red;
// New text starts bold, so Bold takes the weight off this word alone; a second press puts it back.
const baseBold = (await text()).text.bold;
await S.locator('[data-part=bold]').click();
await wait(400);
const light = (await shot());
ok((await text()).text.spans[0].bold === !baseBold && (baseBold ? light.red.n < before.n * 0.92 : light.red.n > before.n * 1.08), `Bold changes the weight of that word (${light.red.n} red pixels against ${before.n})`);
ok(Math.abs(light.white.n - red.white.n) < red.white.n * 0.05, `and leaves the other words as they were (${light.white.n} white against ${red.white.n})`);
await S.locator('[data-part=bold]').click();
await wait(400);
const bold = (await shot()).red;
ok((await text()).text.spans[0].bold === baseBold && Math.abs(bold.n - before.n) < before.n * 0.05, 'a second press puts it back');
await S.locator('[data-part=underline]').click();
await wait(400);
const ul = (await shot()).red;
ok((await text()).text.spans[0].underline === true && ul.y1 > bold.y1 + 1, `Underline draws a red line under the word (lowest red row ${ul.y1} against ${bold.y1})`);
await S.locator('[data-part=italic]').click();
await wait(400);
ok((await text()).text.spans[0].italic === true, 'Italic is set');
ok((await S.locator('[data-part=bold]').getAttribute('aria-pressed')) === String(!!baseBold) && (await S.locator('[data-part=italic]').getAttribute('aria-pressed')) === 'true', 'the buttons show the chosen word\'s style');

// 4. The preview.
await page.evaluate(() => window.__clipora.seek(1));
await wait(600);
const pr = await page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let r = 0, w = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] > 180 && d[i + 1] < 80 && d[i + 2] < 80) r++;
    if (Math.min(d[i], d[i + 1], d[i + 2]) > 200) w++;
  }
  return { r, w };
});
ok(pr.r > 50 && pr.w > 50, `the preview shows the red word among white ones (${pr.r} red, ${pr.w} white)`);

// 5. Editing keeps the style on the word.
await ta.click();
await ta.press('Home');
await page.keyboard.type('A ');
await page.keyboard.press('Home');
await page.keyboard.press('Shift+ArrowRight');
await page.keyboard.type('a');
await blur();
await wait(400);
t = await text();
ok(t.text.content === 'a Big sale today' && t.text.spans[0].start === 6 && t.text.spans[0].end === 10, `typing before it moves the style with "sale" (${t.text.content}: ${t.text.spans[0].start}..${t.text.spans[0].end})`);
ok((await S.locator('.kw-word.on').count()) === 0, 'a changed text starts the choice again');

// 6. Shift-tap a run, then clear.
await word(0).click();
await word(3).click({ modifiers: ['Shift'] });
await wait(200);
ok((await S.locator('.kw-word.on').count()) === 4, 'Shift-tap chooses every word between');
await setColour('#00ff00');
await wait(400);
t = await text();
ok(t.text.spans.every((x) => x.color === '#00ff00') && t.text.spans[0].start === 0 && t.text.spans[t.text.spans.length - 1].end === 16, `the whole run takes the colour, spaces included (${JSON.stringify(t.text.spans.map((x) => [x.start, x.end]))})`);
await S.locator('button:has-text("Back to the text\'s style")').click();
await wait(400);
t = await text();
ok(!t.text.spans, 'Back to the text\'s style takes every part\'s style off');
const back = await shot();
ok(back.red.n === 0 && Math.abs(back.any.x1 - back.any.x0 - (plain.any.x1 - plain.any.x0)) < 30, 'and the export is plain again');
await undo();
ok((await text()).text.spans?.length > 0, 'undo puts it back');

// 7. Reload.
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await wait(800);
t = await text();
ok(t?.text.spans?.length > 0 && t.text.spans.every((x) => x.color === '#00ff00'), 'a reload keeps the styled words');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
