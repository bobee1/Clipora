// Step 78 check: key words in captions. Pick key words marks the words that carry each line (a name, a number, the
// less common words) and colours them in the export and the preview; a line of small words gets none. A tap on a
// word of the selected line marks or unmarks it, the colour is the set's own and changes for every line, Clear and
// undo work, and the marks are kept after a reload.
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
const K = page.locator('[data-testid=keywords]');
const lines = async () => (await P()).clips.filter((c) => c.caption).sort((a, b) => a.start - b.start);
// Counts export pixels near a colour in the lower part of the frame, where captions sit.
const count = (t, rgb) => page.evaluate(async ([t, rgb]) => {
  const W = 640, H = 360, pts = [];
  for (let y = Math.round(H * 0.55); y < H; y += 2) for (let x = 0; x < W; x += 2) pts.push([x / (W - 1), y / (H - 1)]);
  const px = await window.__clipora.stillPixels(t, pts, W, H);
  return px.filter((p) => Math.abs(p[0] - rgb[0]) < 50 && Math.abs(p[1] - rgb[1]) < 50 && Math.abs(p[2] - rgb[2]) < 50).length;
}, [t, rgb]);
const CYAN = [0, 224, 255];

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(500);
const LINES = [['We flew to Paris last summer.', 0.5], ['It was so so good.', 3], ['Museum holds 3000 paintings.', 5]];
await page.evaluate((LINES) => {
  const words = [];
  for (const [text, t] of LINES) text.split(' ').forEach((w, i) => words.push({ w, t0: t + i * 0.2, t1: t + i * 0.2 + 0.18 }));
  window.__clipora.captionsFromWords(words, true);
}, LINES);
await wait(500);
let ls = await lines();
ok(ls.length === 3, 'three caption lines');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'captions' }), ls[0].id);
await K.waitFor({ timeout: 10000 });
ok((await K.locator('button[role=switch][aria-label="Colour key words"]').getAttribute('aria-checked')) === 'false', 'the Captions tab has Key words, off');
const t1 = ls[0].start + 0.3;
ok((await count(t1, [255, 212, 0])) === 0, 'no key word colour before any are picked');

// 1. Pick key words.
await K.locator('button:has-text("Pick key words")').click();
await wait(400);
ls = await lines();
ok(JSON.stringify(ls.map((c) => c.caption.keywords ?? [])) === JSON.stringify([['paris'], [], ['3000']]), `the name, the number and the less common words are picked (${JSON.stringify(ls.map((c) => c.caption.keywords ?? []))})`);
ok(ls.every((c) => c.text.keyColor === '#ffd400') && (await K.locator('button[role=switch]').getAttribute('aria-checked')) === 'true', 'and the key word colour is turned on for the set');
ok(/Marked 2 key words/.test(await page.locator('.toast').innerText()), 'it says how many');
const yellow = await count(t1, [255, 212, 0]);
ok(yellow > 20, `the export shows "Paris" in yellow (${yellow} pixels)`);
ok((await count(ls[1].start + 0.3, [255, 212, 0])) === 0, 'a line of small words has none');
await undo();
ok((await lines()).every((c) => !c.caption.keywords && !c.text.keyColor), 'one undo takes the picks back');
await K.locator('button:has-text("Pick key words")').click();
await wait(300);

// 2. Own colour, for every line.
await K.locator('input[type=color]').fill('#00e0ff');
await wait(400);
ls = await lines();
ok(ls.every((c) => c.text.keyColor === '#00e0ff'), 'the colour changes for every line of the set');
const cyan1 = await count(t1, CYAN);
ok(cyan1 > 20 && (await count(t1, [255, 212, 0])) < yellow * 0.2, `and the export draws the key word in it (${cyan1} pixels)`);

// 3. Tap words.
const chips = await K.locator('.kw-word').allInnerTexts();
ok(chips.join(' ') === 'We flew to Paris last summer', `the selected line's words are there to tap (${chips.join(' ')})`);
ok((await K.locator('.kw-word:text-is("Paris")').getAttribute('aria-pressed')) === 'true', 'Paris shows as marked');
await K.locator('.kw-word:text-is("summer")').click();
await wait(400);
ok(JSON.stringify((await lines())[0].caption.keywords) === '["paris","summer"]' && (await K.locator('.kw-word:text-is("summer")').getAttribute('aria-pressed')) === 'true', 'tapping summer marks it');
const cyan2 = await count(t1, CYAN);
ok(cyan2 > cyan1 * 1.4, `and it shows in the colour too (${cyan1} to ${cyan2} pixels)`);
await K.locator('.kw-word:text-is("Paris")').click();
await wait(400);
ok(JSON.stringify((await lines())[0].caption.keywords) === '["summer"]', 'tapping Paris again unmarks it');

// 4. The preview shows it.
await page.evaluate((t) => window.__clipora.seek(t), t1);
await wait(500);
const prev = await page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(0, Math.round(cv.height * 0.55), cv.width, Math.round(cv.height * 0.45)).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i + 1] > 170 && d[i + 2] > 200) n++;
  return n;
});
ok(prev > 20, `the preview shows the key word colour (${prev} pixels)`);

// 5. Clear, switch, reload.
await K.locator('button:has-text("Clear")').click();
await wait(300);
ok((await lines()).every((c) => !c.caption.keywords) && (await count(t1, CYAN)) < 5, 'Clear takes every mark off');
await undo();
ok(JSON.stringify((await lines())[0].caption.keywords) === '["summer"]', 'undo puts them back');
await K.locator('button[role=switch][aria-label="Colour key words"]').click();
await wait(300);
ok((await lines()).every((c) => !c.text.keyColor) && (await count(t1, CYAN)) < 5 && JSON.stringify((await lines())[0].caption.keywords) === '["summer"]', 'the switch turns the colour off and keeps the marks');
await K.locator('button[role=switch][aria-label="Colour key words"]').click();
await wait(300);
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(1200);
ls = await lines();
ok(JSON.stringify(ls[0].caption.keywords) === '["summer"]' && ls[2].caption.keywords?.length === 1 && ls.every((c) => c.text.keyColor === '#ffd400'), 'the marks and the colour are kept after a reload');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
