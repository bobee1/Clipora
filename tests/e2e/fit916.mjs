// Step 131 check: captions and text fit a 9:16 video. Switching a 16:9 project to 9:16 splits caption lines too wide
// for the new frame onto two lines (or shrinks them), moves anything past an edge back in, and lifts captions above
// the bars phone apps draw at the bottom; one undo puts the text back and keeps the new shape. Captions made in a
// 9:16 project come in shorter lines, higher up. Fit text to frame does the same for text added later.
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
const texts = async () => (await P()).clips.filter((c) => c.kind === 'text').sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
const box = (id) => page.evaluate((id) => window.__clipora.debug.textBox(id), id);
/** Whether a box sits inside the safe area: side margins, and in a tall frame clear of the top tenth and bottom fifth. */
const inside = (b) => {
  const tall = b.H >= b.W * 1.2;
  const [l, r, t, bo] = tall ? [0.07, 0.07, 0.1, 0.2] : [0.05, 0.05, 0.05, 0.05];
  const e = 1;
  return b.cx - b.w / 2 >= -b.W / 2 + l * b.W - e && b.cx + b.w / 2 <= b.W / 2 - r * b.W + e && b.cy - b.h / 2 >= -b.H / 2 + t * b.H - e && b.cy + b.h / 2 <= b.H / 2 - bo * b.H + e;
};
const toastText = () => page.locator('.toast').textContent().catch(() => '');

await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 30000 });
await page.locator('.ratio-pick').first().click(); // 16:9
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(500);

// ---- a 16:9 project with captions, a big title, and a text near the right edge ----
await page.evaluate(() => {
  const words = [];
  const lines = [['Welcome back everyone to another really long video', 0.3], ['Today we are going to the beach', 4], ['我们今天去公园玩然后一起吃饭看电影', 7.5]];
  for (const [text, t] of lines) {
    const ws = /\s/.test(text) ? text.split(' ') : ['我们', '今天', '去', '公园', '玩', '然后', '一起', '吃饭', '看', '电影'];
    ws.forEach((w, i) => words.push({ w, t0: t + i * 0.3, t1: t + i * 0.3 + 0.25 }));
  }
  window.__clipora.captionsFromWords(words, true);
});
await wait(300);
await page.evaluate(() => document.activeElement?.blur());
await page.locator('[aria-label="Text"]').first().click().catch(() => {});
await page.evaluate(() => window.__clipora.editor.set({ assetTab: 'text' }));
await wait(300);
await page.locator('.asset-content button', { hasText: 'Add text' }).first().click();
await wait(300);
let all = await texts();
const title = all.find((c) => !c.caption);
await page.evaluate((id) => {
  const ed = window.__clipora.editor;
  const p = structuredClone(ed.get().project);
  const c = p.clips.find((x) => x.id === id);
  c.text.content = 'SALE TODAY';
  c.text.size = 100;
  c.transform.x = { value: 0.25 };
  c.transform.y = { value: -0.35, keys: [{ t: 0, v: -0.35, ease: 'linear' }, { t: 1, v: -0.3, ease: 'linear' }] };
  ed.set({ project: p });
}, title.id);
await wait(300);
all = await texts();
const caps = all.filter((c) => c.caption);
ok(caps.length >= 3, `captions made in 16:9 (${caps.map((c) => c.text.content).join(' | ')})`);
const before = {};
for (const c of all) before[c.id] = await box(c.id);
ok(Object.values(before).every(inside), 'in 16:9 every caption and the title sit inside the frame');

// ---- switch to 9:16 from the Canvas shapes ----
const shape = async (r) => {
  await page.evaluate(() => window.__clipora.editor.set({ selection: [], transitionSel: null }));
  await wait(200);
  await page.locator('.ratio-grid button', { hasText: r }).first().click();
};
await shape('9:16');
await wait(500);
const p916 = await P();
ok(p916.ratio === '9:16' && p916.width === 1080 && p916.height === 1920, 'the project is now 9:16');
all = await texts();
const after = {};
for (const c of all) after[c.id] = await box(c.id);
ok(all.every((c) => inside(after[c.id])), `every caption and text now sits inside the 9:16 frame, clear of the top and bottom app bars (${all.map((c) => `${Math.round(after[c.id].w)}x${Math.round(after[c.id].h)} at ${Math.round(after[c.id].cy)}`).join('; ')})`);
const wideBefore = caps.filter((c) => before[c.id].w > 1080 * 0.86);
const split = all.filter((c) => c.caption && c.text.content.includes('\n'));
ok(wideBefore.length >= 1 && split.length >= 1, `caption lines too wide for 9:16 are split onto two lines (${split.map((c) => JSON.stringify(c.text.content)).join(', ')})`);
const zh = all.find((c) => c.caption && /\p{Script=Han}/u.test(c.text.content));
if (zh && zh.text.content.includes('\n')) ok(!/\s/.test(zh.text.content.replace('\n', '')), `a Chinese line is split between words, with no space added (${JSON.stringify(zh.text.content)})`);
ok(split.every((c) => c.text.size === caps.find((x) => x.id === c.id).text.size && c.transform.scale.value >= 0.95), 'a split caption keeps its size');
ok(all.filter((c) => c.caption).every((c) => c.caption.words?.length && c.caption.words.map((w) => w.w).join('').replace(/\s/g, '') === c.text.content.replace(/\s/g, '')), 'and its words and their times, so word-by-word captions still follow along');
const t2 = all.find((c) => c.id === title.id);
ok(Math.abs(after[title.id].cx) < Math.abs(before[title.id].cx / 1920 * 1080) + 1 || inside(after[title.id]), 'the title near the edge is moved back inside');
ok(t2.transform.y.keys?.length === 2 && Math.abs(t2.transform.y.keys[1].v - t2.transform.y.keys[0].v - 0.05) < 1e-6, 'its movement keeps its shape, moved as a whole');
const capYs = all.filter((c) => c.caption).map((c) => (after[c.id].cy + after[c.id].h / 2) / 1920 + 0.5);
ok(capYs.every((y) => y <= 0.8 + 1e-3), `captions sit above the bottom fifth, where phone apps show their buttons (bottoms at ${capYs.map((y) => Math.round(y * 100) + '%').join(', ')})`);
ok(/Fitted \d+ captions and texts to the 9:16 frame/.test(await toastText()), 'a note says what was fitted: ' + (await toastText()));
await page.screenshot({ path: out + 'fit916-after.png' });

// ---- undo puts the text back and keeps 9:16 ----
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.press('Control+z');
await wait(300);
let pu = await P();
ok(pu.ratio === '9:16', 'one undo keeps the 9:16 shape');
ok(pu.clips.filter((c) => c.kind === 'text').every((c) => !c.text.content.includes('\n')) && Math.abs(pu.clips.find((c) => c.id === title.id).transform.x.value - 0.25) < 1e-9, 'and puts the captions and text back as they were');
await page.keyboard.press('Control+Shift+z');
await wait(300);
pu = await P();
ok(pu.clips.filter((c) => c.caption && c.text.content.includes('\n')).length === split.length, 'redo fits them again');

// ---- back to 16:9: nothing needs moving ----
await page.evaluate(() => window.__clipora.editor.set({ toast: null }));
await shape('16:9');
await wait(400);
all = await texts();
const back = {};
for (const c of all) back[c.id] = await box(c.id);
ok((await P()).ratio === '16:9' && all.every((c) => inside(back[c.id])), 'back in 16:9 everything is still inside the frame');

// ---- captions made in a 9:16 project ----
await page.evaluate(() => {
  const ed = window.__clipora.editor;
  const p = structuredClone(ed.get().project);
  p.clips = p.clips.filter((c) => c.kind !== 'text');
  ed.set({ project: p });
});
await shape('9:16');
await wait(300);
await page.evaluate(() => {
  const text = 'So this is how we made the whole thing from start to finish with just one phone and a lot of patience';
  window.__clipora.captionsFromWords(text.split(' ').map((w, i) => ({ w, t0: 0.2 + i * 0.3, t1: 0.2 + i * 0.3 + 0.25 })), true);
});
await wait(300);
const c916 = (await texts()).filter((c) => c.caption);
const b916 = [];
for (const c of c916) b916.push(await box(c.id));
ok(c916.length >= 3 && c916.every((c) => c.text.content.length <= 26), `captions made in 9:16 come in shorter lines (${c916.map((c) => c.text.content.length).join(', ')} letters)`);
ok(b916.every(inside), 'and each fits across the frame, clear of the app bars');
ok(c916.every((c) => Math.abs(c.transform.y.value - 0.22) < 1e-6), 'and sits higher than in 16:9, above the bottom bar');

// ---- Fit text to frame, for text added later ----
await page.evaluate(() => {
  const ed = window.__clipora.editor;
  const p = structuredClone(ed.get().project);
  const c = p.clips.find((x) => x.caption);
  c.transform.x = { value: 0.45 };
  c.transform.y = { value: 0.45 };
  ed.set({ project: p, selection: [] });
});
await wait(200);
await page.click('[data-testid="fit-text"]');
await wait(300);
const moved = (await texts()).filter((c) => c.caption);
const mb = [];
for (const c of moved) mb.push(await box(c.id));
ok(mb.every(inside), 'Fit text to frame brings a caption dragged off the edge back inside');
ok(/Fitted 1 caption or text to the frame/.test(await toastText()), 'and says so: ' + (await toastText()));
await page.click('[data-testid="fit-text"]');
await wait(300);
ok(/already fit/.test(await toastText()), 'pressed again, it says everything already fits');
await page.screenshot({ path: out + 'fit916-made.png' });

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
