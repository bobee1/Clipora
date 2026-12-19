// Step 79 check: word-by-word captions. With Pop, Rise, Fade or Appear on, a caption shows its words as they are
// spoken: part way through the line only the words spoken so far are drawn, and after the last one the whole line is
// back exactly as without it. Pop starts a word small and overshoots, Rise brings it up from below, Fade brings it
// in faint. One word at a time shows only the word being spoken, in the middle. Captions with no word times spread
// their words over the line. Undo and a reload keep it right; the preview shows it too.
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
const A = page.locator('[data-testid=word-anim]');
const lines = async () => (await P()).clips.filter((c) => c.caption).sort((a, b) => a.start - b.start);
/** The caption band of an export frame: how many pixels are lit (any channel over 120) and how many are bright white, with the lit area's box. */
const ink = (t) => page.evaluate(async (t) => {
  const W = 1280, H = 720, x0 = 0, y0 = Math.round(H * 0.72), h = Math.round(H * 0.24), pts = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) pts.push([(x0 + x) / (W - 1), (y0 + y) / (H - 1)]);
  const px = await window.__clipora.stillPixels(t, pts, W, H);
  let lit = 0, white = 0, minX = 1e9, maxX = -1, sy = 0;
  px.forEach((p, i) => {
    if (Math.max(p[0], p[1], p[2]) > 120) {
      lit++;
      const x = i % W, y = Math.floor(i / W);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); sy += y;
    }
    if (p[0] > 235 && p[1] > 235 && p[2] > 235) white++;
  });
  return { lit, white, minX, maxX, w: maxX - minX, cy: lit ? sy / lit : 0, cx: (minX + maxX) / 2 };
}, t);
const style = async (id) => { await A.locator(id ? `[data-anim="${id}"]` : '.retouch-look:has-text("Off")').click(); await wait(300); };

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(500);
// One line, three words: Hello at 1.0 s, wonderful at 1.6 s, world at 2.4 s.
await page.evaluate(() => {
  window.__clipora.captionsFromWords([{ w: 'Hello', t0: 1, t1: 1.4 }, { w: 'wonderful', t0: 1.6, t1: 2.2 }, { w: 'world.', t0: 2.4, t1: 2.9 }], true);
});
await wait(500);
let ls = await lines();
ok(ls.length === 1 && ls[0].text.content === 'Hello wonderful world.', `one caption line (${ls[0]?.text.content})`);
const c0 = ls[0];
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'captions' }), c0.id);
await A.waitFor({ timeout: 10000 });
ok((await A.locator('.retouch-look:has-text("Off")').getAttribute('aria-pressed')) === 'true', 'the Captions tab has Word by word, off');
const full = await ink(1.3);
ok(full.lit > 500, `without it, the whole line shows from the start (${full.lit} lit pixels)`);

// 1. Appear: only the words spoken so far.
await style('appear');
ls = await lines();
ok(JSON.stringify(ls[0].text.wordAnim) === '{"style":"appear"}', 'Appear is set on the caption set');
const one = await ink(1.3), two = await ink(2.0), all = await ink(2.75);
ok(one.lit > 50 && one.lit < full.lit * 0.4, `after the first word only "Hello" shows (${one.lit} of ${full.lit})`);
ok(two.lit > one.lit * 2 && two.lit < full.lit * 0.9, `after the second, "Hello wonderful" (${two.lit})`);
ok(Math.abs(all.lit - full.lit) <= 3 && Math.abs(all.minX - full.minX) <= 1, `after the last word the line is just as without it (${all.lit} and ${full.lit})`);
ok(Math.abs(one.minX - full.minX) <= 1, 'the first word sits where it does in the whole line');

// 2. Pop: small at first, a little larger, then at rest.
await style('pop');
const popStart = await ink(1.6 + 0.01), popMid = await ink(1.6 + 0.1), popRest = await ink(2.0);
const grow = popMid.w - popRest.w;
ok(popStart.lit < popRest.lit - 50, `a popping word starts small and faint (${popStart.lit} lit, ${popRest.lit} at rest)`);
ok(grow >= 2, `then grows past its size before it settles (${popMid.w} px wide against ${popRest.w})`);

// 3. Rise: from below.
await style('rise');
const riseStart = await ink(1.6 + 0.04), riseRest = await ink(2.0);
ok(riseStart.cy > riseRest.cy + 0.5, `a rising word comes up from below (middle at ${riseStart.cy.toFixed(1)} then ${riseRest.cy.toFixed(1)})`);

// 4. Fade: faint first.
await style('fade');
const fadeStart = await ink(1.6 + 0.04), fadeRest = await ink(2.0);
ok(fadeStart.white < fadeRest.white - 30, `a fading word starts faint (${fadeStart.white} white pixels, then ${fadeRest.white})`);

// 5. One word at a time.
await A.locator('button[role=switch][aria-label="One word at a time"]').click();
await wait(300);
ls = await lines();
ok(ls[0].text.wordAnim.one === true && ls[0].text.wordAnim.style === 'fade', 'One word at a time keeps the style');
await style('appear');
const w2 = await ink(2.0), w3 = await ink(2.6);
ok(w2.lit > 50 && w2.lit < two.lit * 0.85 && Math.abs(w2.cx - 640) < 12, `during "wonderful" only that word shows, in the middle (${w2.lit} lit, middle at ${w2.cx.toFixed(0)})`);
ok(w3.w < w2.w && Math.abs(w3.cx - 640) < 12, `then "world." takes its place (${w3.w} px against ${w2.w})`);
ok((await ink(0.9)).lit < 5, 'and nothing shows before the first word');
await page.evaluate(() => window.__clipora.seek(2.0));
await wait(500);
const prev = await page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(0, Math.round(cv.height * 0.72), cv.width, Math.round(cv.height * 0.24)).data;
  let minX = 1e9, maxX = -1;
  for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) > 120) { const x = (i / 4) % cv.width; minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
  return { w: maxX - minX, cw: cv.width };
});
ok(prev.w > 0 && prev.w / prev.cw < (full.w / 1280) * 0.8, `the preview shows one word too (${prev.w} of ${prev.cw} px)`);
await undo();
ok((await lines())[0].text.wordAnim.style === 'fade' && (await lines())[0].text.wordAnim.one === true, 'undo takes back one change');

// 6. No word times: spread over the line.
await style('appear');
await A.locator('button[role=switch][aria-label="One word at a time"]').click();
await wait(300);
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  const c = p.clips.find((x) => x.id === id);
  delete c.caption.words;
  c.caption.source = 'file';
  e.set({ project: p });
}, c0.id);
await wait(400);
ok(/no word times/.test(await A.innerText()), 'captions with no word times say their words are spread over each line');
const early = await ink(c0.start + 0.05), late = await ink(c0.start + c0.duration - 0.05);
ok(early.lit > 20 && early.lit < late.lit * 0.5 && Math.abs(late.lit - full.lit) <= 3, `their words still come in one by one (${early.lit} early, ${late.lit} at the end)`);

// 7. Off, reload.
await style('pop');
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(1200);
ok((await lines())[0].text.wordAnim?.style === 'pop', 'the style is kept after a reload');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'captions' }), c0.id);
await A.waitFor({ timeout: 10000 });
await style(null);
ok(!(await lines())[0].text.wordAnim && Math.abs((await ink(c0.start + 0.05)).lit - full.lit) <= 3, 'Off shows the whole line again');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
