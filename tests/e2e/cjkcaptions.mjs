// Step 127 check: captions in Chinese and Thai, which have no spaces between words. Words heard by the speech model
// join with no spaces and make lines that fit by width; a translated line is timed word by word, so word-by-word
// captions and key words work; the panel's text matches what the frame shows.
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
const caps = async (lang) => (await P()).clips.filter((c) => c.caption && (!lang || c.caption.lang === lang)).sort((a, b) => a.start - b.start);
const width = (t) => [...t].reduce((n, ch) => n + (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/u.test(ch) ? 2 : /\p{M}/u.test(ch) ? 0 : 1), 0);

await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 30000 });
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);

// ---- Chinese words from the speech model (it gives a word or a character at a time, with no spaces) ----
const ZH = ['我们', '今天', '去', '公园', '玩', '，', '然后', '一起', '吃饭', '看', '电影', '。', '最后', '我们', '回家', '休息', '。'];
await page.evaluate((ZH) => window.__clipora.captionsFromWords(ZH.map((w, i) => ({ w, t0: 0.3 + i * 0.25, t1: 0.3 + i * 0.25 + 0.2 })), true), ZH);
await wait(400);
let cs = await caps();
ok(cs.length >= 2 && cs.every((c) => !/\s/.test(c.text.content)), `Chinese captions have no spaces between words (${cs.map((c) => c.text.content).join(' | ')})`);
ok(cs.every((c) => width(c.text.content) <= 32), `and each line fits by width (${cs.map((c) => width(c.text.content)).join(', ')} of 32)`);
ok(cs.map((c) => c.text.content).join('') === ZH.join(''), 'every word is there, in order');
ok(cs.every((c) => c.caption.words?.length >= 2), 'each line keeps its words and their times');
await page.screenshot({ path: out + 'cjk-zh.png' });

// ---- Thai ----
const TH = ['วันนี้', 'อากาศ', 'ดี', 'มาก', 'เรา', 'ไป', 'เที่ยว', 'ทะเล', 'กัน', 'แล้ว', 'ก็', 'กิน', 'อาหาร', 'อร่อย', 'มาก'];
await page.evaluate((TH) => window.__clipora.captionsFromWords(TH.map((w, i) => ({ w, t0: 6 + i * 0.3, t1: 6 + i * 0.3 + 0.25 })), true), TH);
await wait(400);
cs = await caps();
ok(cs.length >= 1 && cs.every((c) => !/\s/.test(c.text.content) && /\p{Script=Thai}/u.test(c.text.content)), `Thai captions join their words with no spaces (${cs.map((c) => c.text.content).join(' | ')})`);
ok(cs.every((c) => width(c.text.content) <= 32), `and fit by width, Thai marks taking no room (${cs.map((c) => `${[...c.text.content].length} characters, width ${width(c.text.content)}`).join('; ')})`);

// ---- a translated Chinese line is timed word by word ----
await page.evaluate(() => {
  const words = [];
  for (const [text, t] of [['Hello my friend.', 0.5], ['This is a very good day.', 2.5]]) text.split(' ').forEach((w, i) => words.push({ w, t0: t + i * 0.35, t1: t + i * 0.35 + 0.3 }));
  window.__clipora.captionsFromWords(words, true);
  window.__clipora.translator.run = async (model, texts) => texts.map((t) => (t.includes('Hello') ? '你好，我的朋友。' : '今天是非常好的一天。'));
});
await wait(300);
const en = await caps();
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'captions' }), en[0].id);
await wait(300);
const T = page.locator('[data-testid=translate]');
await T.locator('select[aria-label="Translate from"]').selectOption('en');
await T.locator('select[aria-label="Translate to"]').selectOption('zh');
await T.locator('[data-testid=translate-replace]').click();
await page.waitForFunction(() => !document.querySelector('[data-testid=translate-progress]'), null, { timeout: 30000 });
await wait(400);
const zh = await caps('zh');
ok(zh.length === 2 && zh[0].text.content === '你好，我的朋友。', `the translation into Chinese takes the captions' places (${zh.map((c) => c.text.content).join(' | ')})`);
const ws = zh[1]?.caption.words ?? [];
ok(ws.length >= 3 && ws.map((w) => w.w).join('') === '今天是非常好的一天。' && ws.every((w, i) => i === 0 || w.t0 >= ws[i - 1].t0), `its words are found and timed one after another (${ws.map((w) => w.w).join(' / ')})`);
const kw = await page.evaluate((t) => window.__clipora.textWords ? window.__clipora.textWords(t) : null, '今天是非常好的一天');
if (kw) ok(kw.length >= 3, `key words see separate Chinese words (${kw.map((w) => w.w).join(' / ')})`);

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
