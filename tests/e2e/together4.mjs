// Step 129 check: steps 126 to 128 used together on a phone held upright. English captions are made, a caption
// picked with a tap and its properties opened from the Edit tool, then translated into Chinese (a stand-in for the
// model) and into Thai; the Chinese lines have no spaces and fit by width. A picked clip is trimmed with a finger,
// the timeline pinched and swiped, the phone turned on its side and back, and the project exported from the phone.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const caps = async (lang) => (await P()).clips.filter((c) => c.caption && (!lang || c.caption.lang === lang)).sort((a, b) => a.start - b.start);
const width = (t) => [...t].reduce((n, ch) => n + (/[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/u.test(ch) ? 2 : /\p{M}/u.test(ch) ? 0 : 1), 0);
const cdp = await ctx.newCDPSession(page);
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
async function drag(from, to, steps = 12) {
  await touch('touchStart', [from]);
  for (let i = 1; i <= steps; i++) {
    await touch('touchMove', [[from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps]]);
    await wait(16);
  }
  await touch('touchEnd', []);
  await wait(300);
}
const tap = (pt) => drag(pt, pt, 1);
async function pinch(c, d0, d1) {
  await touch('touchStart', [[c[0] - d0 / 2, c[1]], [c[0] + d0 / 2, c[1]]]);
  for (let i = 1; i <= 10; i++) {
    const d = d0 + ((d1 - d0) * i) / 10;
    await touch('touchMove', [[c[0] - d / 2, c[1]], [c[0] + d / 2, c[1]]]);
    await wait(16);
  }
  await touch('touchEnd', []);
  await wait(300);
}
const centre = async (sel) => {
  const b = await page.locator(sel).first().boundingBox();
  return b && [b.x + b.width / 2, b.y + b.height / 2];
};

await page.goto(URL);
await page.waitForSelector('text=Create a new video');
await page.locator('text=Open a sample project').tap();
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(1200);
ok((await page.getAttribute('.editor', 'data-layout')) === 'phone', 'the sample project opens in the phone layout');

// ---------- captions, picked by a tap and translated (steps 126 to 128) ----------
await page.evaluate(() => {
  const words = [];
  for (const [text, t] of [['Hello my friend.', 0.5], ['This is a very good day.', 3]]) text.split(' ').forEach((w, i) => words.push({ w, t0: t + i * 0.35, t1: t + i * 0.35 + 0.3 }));
  window.__clipora.captionsFromWords(words, true);
  window.__clipora.translator.run = async (model, texts) => {
    (window.__trCalls ??= []).push(model);
    const thai = /(:|-)th\b/.test(model + ' ' + texts.join(' '));
    return texts.map((t) => (thai ? (/Hello|你好/.test(t) ? 'สวัสดีเพื่อน' : 'วันนี้เป็นวันที่ดีมาก') : /Hello/.test(t) ? '你好，我的朋友。' : '今天是非常好的一天。'));
  };
  window.__clipora.editor.set({ selection: [], zoom: 60 });
  document.querySelector('.tl-scroll').scrollLeft = 0;
});
await wait(500);
const en = await caps();
ok(en.length === 2, `English captions made (${en.map((c) => c.text.content).join(' | ')})`);
await tap(await centre(`[data-clip="${en[1].id}"]`));
ok((await page.evaluate(() => window.__clipora.editor.get().selection)).join() === en[1].id, 'a tap on a caption picks it');
await page.locator('.phone-tool', { hasText: 'Edit' }).tap();
await page.waitForSelector('.phone-sheet .inspector');
const tabs = await page.locator('.phone-sheet .insp-tab').allTextContents();
ok(tabs.some((t) => /Captions/i.test(t)), 'Edit opens the caption\'s properties, Captions tab included: ' + tabs.join(', '));
await page.locator('.phone-sheet .insp-tab', { hasText: /Captions/i }).first().tap();
const T = page.locator('.phone-sheet [data-testid=translate]');
await T.waitFor({ timeout: 10000 });
ok(await T.isVisible(), 'the translate box shows inside the phone panel');
await T.locator('select[aria-label="Translate from"]').selectOption('en');
await T.locator('select[aria-label="Translate to"]').selectOption('zh');
await T.locator('[data-testid=translate-replace]').tap();
await page.waitForFunction(() => !document.querySelector('[data-testid=translate-progress]'), null, { timeout: 30000 });
await wait(400);
const zh = await caps('zh');
ok(zh.length === 2 && zh.every((c) => !/\s/.test(c.text.content)), `the captions are now Chinese, with no spaces (${zh.map((c) => c.text.content).join(' | ')})`);
ok(zh.every((c) => width(c.text.content) <= 32), `and fit by width (${zh.map((c) => width(c.text.content)).join(', ')} of 32)`);
const ws = zh[1]?.caption.words ?? [];
ok(ws.length >= 3 && ws.every((w, i) => i === 0 || w.t0 >= ws[i - 1].t0), `the Chinese words are timed one after another (${ws.map((w) => w.w).join(' / ')})`);
await page.screenshot({ path: out + 'together4-zh.png' });
// Chinese on to Thai: no single-pair model, so it goes through the many-language model in one step (step 126)
await page.evaluate(() => (window.__trCalls = []));
await T.locator('select[aria-label="Translate from"]').selectOption('zh');
await T.locator('select[aria-label="Translate to"]').selectOption('th');
const note = (await T.textContent()) || '';
ok(/630 MB/.test(note), 'Chinese into Thai says it needs the bigger translation model the first time');
await T.locator('[data-testid=translate-replace]').tap();
await page.waitForFunction(() => !document.querySelector('[data-testid=translate-progress]'), null, { timeout: 30000 });
await wait(400);
const th = await caps('th');
const calls = await page.evaluate(() => window.__trCalls);
ok(th.length === 2 && th.every((c) => /\p{Script=Thai}/u.test(c.text.content) && !/\s/.test(c.text.content)), `Chinese into Thai gives Thai captions with no spaces (${th.map((c) => c.text.content).join(' | ')})`);
ok(calls.length >= 1 && calls.every((m) => /m2m/i.test(m)), `in one step through the many-language model (${calls.join(', ')})`);
await page.getByRole('button', { name: 'Close Edit' }).tap();
await wait(300);
const zoomed = await page.evaluate(() => [window.visualViewport.scale, window.visualViewport.offsetLeft, window.visualViewport.offsetTop, document.activeElement?.tagName]);
ok(Math.abs(zoomed[0] - 1) < 0.01, `picking languages from the lists leaves the page at its own size (scale ${zoomed.map((x) => (typeof x === 'number' ? x.toFixed(2) : x)).join(', ')})`);

// ---------- touch edits (step 128) ----------
const music = (await P()).clips.find((c) => c.kind === 'audio');
// four caption and text rows sit over the music now, so the timeline is scrolled down to it, as a finger would
await page.evaluate(() => { const el = document.querySelector('.tl-scroll'); el.scrollTop = el.scrollHeight; });
await wait(300);
const mb = await page.locator(`[data-clip="${music.id}"]`).boundingBox();
await page.evaluate(() => window.__clipora.editor.set({ toast: { id: Date.now(), text: 'A note over the timeline' } }));
await wait(100);
const tb = await page.locator('.toast').boundingBox();
ok(tb && tb.y < mb.y + mb.height && tb.y + tb.height > mb.y, 'a note shows over the music row');
const tools = await page.locator('.phone-tools').boundingBox();
ok(mb.y + mb.height <= tools.y, 'scrolled down, the music row shows above the tool row');
await tap([mb.x + 80, mb.y + mb.height / 2]);
ok((await page.evaluate(() => window.__clipora.editor.get().selection)).join() === music.id, 'a tap picks the music, even where the translation\'s note sits over it');
const hb = await page.locator(`[data-clip="${music.id}"] .handle.l`).boundingBox();
await drag([hb.x + hb.width / 2, hb.y + hb.height / 2], [hb.x + hb.width / 2 + 120, hb.y + hb.height / 2], 14);
const trimmed = (await P()).clips.find((c) => c.id === music.id);
ok(trimmed.duration < music.duration - 1, `a finger on the picked music's start trims it (${music.duration.toFixed(2)} s to ${trimmed.duration.toFixed(2)} s)`);
const z0 = await page.evaluate(() => window.__clipora.editor.get().zoom);
await pinch(await centre('.tl-scroll'), 80, 200);
const z1 = await page.evaluate(() => window.__clipora.editor.get().zoom);
ok(z1 > z0 * 1.6, `a pinch zooms the timeline in (${Math.round(z0)} to ${Math.round(z1)})`);
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await wait(200);
const s0 = await page.evaluate(() => document.querySelector('.tl-scroll').scrollLeft);
const cy = (await page.locator(`[data-clip="${music.id}"]`).boundingBox()).y + 20;
await drag([320, cy], [80, cy], 16);
await wait(300);
const s1 = await page.evaluate(() => document.querySelector('.tl-scroll').scrollLeft);
ok(s1 > s0 + 60, `a swipe pans it (${Math.round(s0)} to ${Math.round(s1)} px)`);
ok((await P()).clips.find((c) => c.id === music.id).start === trimmed.start, 'and leaves the music where it was');

// ---------- the phone turned on its side and back ----------
const before = JSON.stringify((await P()).clips.map((c) => [c.id, c.start, c.duration, c.text?.content ?? '']));
await page.setViewportSize({ width: 844, height: 390 });
await wait(500);
ok((await page.getAttribute('.editor', 'data-layout')) === 'phone-wide', 'turned on its side, the editor takes the wide phone layout');
await page.setViewportSize({ width: 390, height: 844 });
await wait(500);
ok((await page.getAttribute('.editor', 'data-layout')) === 'phone', 'and the upright layout when turned back');
ok(JSON.stringify((await P()).clips.map((c) => [c.id, c.start, c.duration, c.text?.content ?? ''])) === before, 'turning the phone changes nothing in the project');

// ---------- export from the phone ----------
await page.locator('.topbar .btn.primary').tap();
await page.waitForSelector('.modal .export-grid');
await page.waitForFunction(() => document.querySelectorAll('.modal .seg[aria-label="Codec"] button').length === 4, null, { timeout: 15000 }).catch(() => {});
await wait(800);
await page.locator('.modal .seg[aria-label="Codec"] button:text-is("H.264")').tap().catch(() => {});
await page.locator('.modal .seg[aria-label="Resolution"] button:text-is("480p")').tap().catch(() => {});
await page.locator('.modal .btn.primary:has-text("Export")').tap();
await page.waitForSelector('.export-files li', { timeout: 400000 }).catch(() => {});
await wait(500);
const back = await page.evaluate(async () => {
  const v = document.querySelector('.modal video');
  const b = await (await fetch(v.src)).blob();
  const a = await window.__clipora.debug.readMedia(b, 1);
  return { frames: a.frames, audio: !!a.audio, w: a.width, h: a.height };
}).catch((e) => ({ error: String(e) }));
const p = await P();
const dur = Math.max(...p.clips.map((c) => c.start + c.duration));
ok(!back.error && Math.abs(back.frames - Math.round(dur * 30)) <= 2, `the project exports from the phone (${back.error ?? `${back.frames} frames for ${dur.toFixed(2)} s`})`);
await page.screenshot({ path: out + 'together4-export.png' });

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
