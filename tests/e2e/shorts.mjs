// Step 63 check: long video to shorts. Finds the liveliest moments of a long video and makes reframed shorts of them.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(250); };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(500); };
// Every 6th pixel of the preview, as [r, g, b].
const grab = () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const o = [];
  for (let y = 3; y < cv.height - 3; y += 6) for (let x = 3; x < cv.width - 3; x += 6) { const i = (y * cv.width + x) * 4; o.push([d[i], d[i + 1], d[i + 2]]); }
  return o;
});
const meanOf = (px) => px.reduce((s, p) => s + (p[0] + p[1] + p[2]) / 3, 0) / px.length;
const waitAdded = (name, n) => page.waitForFunction(({ name, n }) => window.__clipora.editor.get().project.clips.filter((c) => c.name === name).length >= n, { name, n }, { timeout: 120000 });


const S = () => page.evaluate(() => window.__clipora.shortsState());
const waitDone = (ms = 300000) => page.waitForFunction(() => window.__clipora.shortsState().phase !== 'working', null, { timeout: ms });
const inHot = (pieces, hot) => {
  let tot = 0, hit = 0;
  for (const p of pieces) {
    tot += p.to - p.from;
    for (const [a, b] of hot) hit += Math.max(0, Math.min(b, p.to) - Math.max(a, p.from));
  }
  return tot ? hit / tot : 0;
};

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(600);
const startId = (await P()).id;
await page.click('.asset-tab:has-text("Media")');
const navs = await page.$$eval('.asset-nav button', (b) => b.map((x) => x.textContent.trim()));
ok(navs.join('|') === 'Your files|Library|Solid color|Record|Auto edit|Shorts', `the Media panel has a Shorts section (${navs.join(', ')})`);
await page.click('.asset-nav button:has-text("Shorts")');
const panel = page.locator('[data-testid=shorts]');
await panel.waitFor();
ok(await page.locator('[data-testid=shorts-empty]').isVisible(), 'with only short clips it asks for a video of at least 20 seconds');
ok(await page.locator('[data-testid=shorts-make]').isDisabled(), 'and the button waits for one');

// ---------- a 90 s video: quiet and still, with two loud moving parts ----------
const HOT = [[30, 40], [64, 72]];
const t0 = Date.now();
const vid = await page.evaluate(({ HOT }) => window.__clipora.makeLongVideo(90, HOT, [20, 45, 60, 80]), { HOT });
ok(!!vid, `made a 90 s test video in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
await page.waitForFunction((id) => window.__clipora.mediaAsset(id)?.duration > 89, vid, { timeout: 60000 });
await page.waitForFunction((id) => document.querySelector(`[data-testid=shorts] [data-media="${id}"]`), vid, { timeout: 20000 });
ok((await panel.locator('[data-media]').count()) === 1, 'the long video shows; the 5 s sample clips do not');
ok((await panel.locator('[aria-label="Short length"] button').allInnerTexts()).join('|') === '15 s|30 s|60 s', 'lengths 15, 30 and 60 s');
ok((await panel.locator('[aria-label="Short shape"] button').allInnerTexts()).join('|') === '9:16|1:1|4:5|Keep wide', 'shapes 9:16, 1:1, 4:5 or keep wide');
await panel.locator('[aria-label="Short length"] button:has-text("15 s")').click();
await panel.locator('[aria-label="How many shorts"] button:has-text("1")').click();
ok(await panel.locator('input[type=checkbox]').isChecked(), 'follow the subject is on for a vertical short');
await panel.screenshot({ path: out + 'shorts-panel.png' });

let t1 = Date.now();
await page.click('[data-testid=shorts-make]');
await page.waitForSelector('[data-testid=shorts-busy]', { timeout: 10000 });
ok(/Looking through the video/.test(await page.locator('[data-testid=shorts-busy]').innerText()), 'it shows its progress while it looks');
await waitDone();
const first = ((Date.now() - t1) / 1000).toFixed(1);
let st = await S();
ok(st.results.length === 1 && !st.why, `made 1 short in ${first} s ${st.why || ''}`);
const r1 = st.results[0];
ok(r1.plan.length >= 12 && r1.plan.length <= 15.01, `the short is ${r1.plan.length.toFixed(2)} s for a 15 s ask`);
const hit1 = inHot(r1.plan.pieces, HOT);
ok(hit1 >= 0.8, `${Math.round(hit1 * 100)}% of it comes from the loud, moving parts (${r1.plan.pieces.map((p) => p.from + '-' + p.to).join(', ')})`);
ok(r1.plan.pieces.every((p, i, a) => p.to > p.from && (i === 0 || p.from >= a[i - 1].to)), 'its moments are in order and do not overlap');
ok(!!r1.projectId, 'it was saved as a new project');
ok((await P()).id === startId, 'the open project stays open while it works');
await panel.locator('[data-testid=shorts-results]').screenshot({ path: out + 'shorts-results.png' });

// ---------- two 30 s shorts; the look through the video is kept, so it is quicker ----------
await panel.locator('[aria-label="Short length"] button:has-text("30 s")').click();
await panel.locator('[aria-label="How many shorts"] button:has-text("2")').click();
t1 = Date.now();
await page.click('[data-testid=shorts-make]');
await waitDone();
const second = ((Date.now() - t1) / 1000).toFixed(1);
st = await S();
ok(st.results.length >= 1 && st.results.length <= 2, `asked for 2 x 30 s, got ${st.results.length} in ${second} s (the look is kept)`);
const all = st.results.flatMap((r) => r.plan.pieces);
const overlap = all.some((a, i) => all.some((b, j) => i < j && a.from < b.to && b.from < a.to));
ok(!overlap, 'no moment is used in two shorts');
ok(inHot(st.results[0].plan.pieces, HOT) >= 0.55, `the first 30 s short leans on the lively parts (${Math.round(inHot(st.results[0].plan.pieces, HOT) * 100)}%)`);
ok(st.results.every((r) => r.plan.length <= 30.01 && r.plan.length >= 18), `lengths ${st.results.map((r) => r.plan.length.toFixed(1)).join(', ')} s`);
ok((await panel.locator('.short-card').count()) === st.results.length, 'each short has a card with Open and Add here');

// ---------- open one ----------
const plan = st.results[0].plan;
await panel.locator('.short-card').first().locator('button:has-text("Open")').click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id !== id && !window.__clipora.app.get().busy, startId, { timeout: 60000 });
await wait(800);
let p = await P();
ok(p.ratio === '9:16' && p.width < p.height, `the short opens as a ${p.ratio} project (${p.width}x${p.height})`);
const main = p.clips.filter((c) => p.tracks.find((t) => t.id === c.trackId)?.kind === 'main').sort((a, b) => a.start - b.start);
ok(main.length === plan.pieces.length, `${main.length} clips, one per moment`);
ok(main.every((c, i) => Math.abs(c.inPoint - plan.pieces[i].from) < 0.01 && Math.abs(c.duration - (plan.pieces[i].to - plan.pieces[i].from)) < 0.01), 'each clip starts where its moment starts in the long video');
ok(main.every((c, i) => i === 0 || Math.abs(c.start - (main[i - 1].start + main[i - 1].duration)) < 0.01), 'they play one after another with no gaps');
const scaled = main.every((c) => c.reframe && c.transform.scale.value > 1.5);
ok(scaled, `each clip is reframed to fill the tall frame (scale ${main.map((c) => c.transform.scale.value.toFixed(2)).join(', ')})`);
await seek(main[0].start + 1);
const px = await grab();
const bars = px.filter((q) => q[0] + q[1] + q[2] < 12).length / px.length;
ok(bars < 0.05, `the preview fills the frame with no black bars (${(bars * 100).toFixed(1)}% black)`);
await page.locator('.player-frame').screenshot({ path: out + 'shorts-open.png' });

// ---------- add a short at the end of this project, then undo ----------
await page.click('.asset-tab:has-text("Media")');
await page.click('.asset-nav button:has-text("Shorts")');
const before = (await P()).clips.length;
const end = (await page.evaluate(() => { const p = window.__clipora.editor.get().project; return Math.max(...p.clips.map((c) => c.start + c.duration)); }));
await page.locator('.short-card').last().locator('button:has-text("Add here")').click();
await wait(300);
p = await P();
const added = p.clips.length - before;
const lastPlan = (await S()).results.at(-1).plan;
ok(added === lastPlan.pieces.length, `Add here puts its ${added} moments on this timeline`);
ok(p.clips.filter((c) => c.start >= end - 0.01).length === added, 'at the end, after what was there');
await undo();
ok((await P()).clips.length === before, 'one undo takes them all off');

// ---------- keep wide, and Stop ----------
await page.locator('[aria-label="Short length"] button:has-text("15 s")').click();
await page.locator('[aria-label="How many shorts"] button:has-text("1")').click();
await page.locator('[aria-label="Short shape"] button:has-text("Keep wide")').click();
ok((await page.locator('[data-testid=shorts] input[type=checkbox]').count()) === 0, 'keep wide needs no follow switch');
await page.click('[data-testid=shorts-make]');
await waitDone();
st = await S();
ok(st.results.length === 1, 'a wide short is made too');
const vid2 = await page.evaluate(() => window.__clipora.makeLongVideo(40, [[10, 18]], [25]));
await page.waitForFunction((id) => document.querySelector(`[data-testid=shorts] [data-media="${id}"]`), vid2, { timeout: 30000 });
await page.locator(`[data-testid=shorts] [data-media="${vid2}"]`).click();
await page.click('[data-testid=shorts-make]');
await page.waitForSelector('[data-testid=shorts-busy]');
await wait(300);
await page.locator('[data-testid=shorts-busy] button:has-text("Stop")').click();
await waitDone(30000);
st = await S();
ok(st.phase === 'idle', 'Stop ends the look through the video');
ok(errs.length === 0, `no page errors ${errs.join(' | ')}`);
await browser.close();
