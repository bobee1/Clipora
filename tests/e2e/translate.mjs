// Step 44 check: translating captions. A set of English captions is translated to Spanish with the real model on
// the device, as bilingual captions (a second, smaller set under the first) and as a translation that takes the
// original's place (the original track is hidden). Same times, word times for the highlight, undo, the route through
// English for a pair with no model of its own, Stop, and the languages it can't do.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: [...(process.env.CHROMIUM_EXTRA ? process.env.CHROMIUM_EXTRA.split('|') : []), '--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const toast = () => page.evaluate(() => document.querySelector('.toast')?.textContent ?? '');
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(300); };
const sets = async () => {
  const p = await P();
  const g = {};
  for (const c of p.clips.filter((c) => c.caption).sort((a, b) => a.start - b.start)) (g[c.caption.group] ??= []).push(c);
  return Object.values(g).map((cs) => ({ group: cs[0].caption.group, lines: cs, hidden: p.tracks.find((t) => t.id === cs[0].trackId).hidden }));
};
const idle = () => page.waitForFunction(() => !document.querySelector('[data-testid=translate-progress]'), null, { timeout: 300000 });

await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 20000 });
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(500);
const LINES = [['Hello my friend.', 0.5], ['This is a very good day.', 2.5], ['See you tomorrow.', 5]];
await page.evaluate((LINES) => {
  const words = [];
  for (const [text, t] of LINES) text.split(' ').forEach((w, i) => words.push({ w, t0: t + i * 0.35, t1: t + i * 0.35 + 0.3 }));
  window.__clipora.captionsFromWords(words, true);
}, LINES);
await wait(400);
let s = await sets();
ok(s.length === 1 && s[0].lines.length === 3, 'three English caption lines');
const orig = s[0];
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'captions' }), orig.lines[0].id);
await wait(300);
const T = page.locator('[data-testid=translate]');
ok(await T.count() === 1, 'the Captions tab has a Translate section');
ok((await T.locator('select[aria-label="Translate from"]').inputValue()) === 'en', 'it sees the captions are English');
ok((await T.locator('select[aria-label="Translate to"]').inputValue()) === 'es', 'and offers Spanish to start');
const offered = await T.locator('select[aria-label="Translate to"] option').evaluateAll((os) => os.map((o) => ({ id: o.value, off: o.disabled })));
ok(offered.length === 34 && offered.filter((o) => o.off).map((o) => o.id).join() === 'en', `every one of the ${offered.length} languages can be picked, Japanese and the nine added in step 126 included`);
ok(await T.locator('select[aria-label="Translate to"] option[value="en"]').evaluate((o) => o.disabled), 'and so is the language they are already in');

// 1. Bilingual, with the real model.
const t0 = Date.now();
await T.locator('[data-testid=translate-bilingual]').click();
await wait(300);
ok(await page.locator('[data-testid=translate-progress]').count() === 1, 'it shows progress while it works');
await idle();
console.log(`  (model load and translation took ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
s = await sets();
const bi = s.find((x) => x.group !== orig.group);
ok(s.length === 2 && !!bi && bi.lines.length === 3, `bilingual adds a second set of 3 lines (${(await toast())})`);
const es = bi.lines.map((c) => c.text.content);
console.log('  ' + JSON.stringify(es));
ok(/hola/i.test(es[0]) && /amig/i.test(es[0]) && /mañana/i.test(es[2]) && /d[ií]a/i.test(es[1]), 'the lines are in Spanish');
ok(bi.lines.every((c, i) => Math.abs(c.start - orig.lines[i].start) < 1e-6 && Math.abs(c.duration - orig.lines[i].duration) < 1e-6), 'each keeps the time of its English line');
ok(bi.lines.every((c) => c.caption.lang === 'es' && c.caption.from === orig.group && c.caption.words?.length === c.text.content.split(' ').length), 'marked as Spanish, from the English set, with a time for every word');
const o1 = (await sets()).find((x) => x.group === orig.group);
ok(bi.lines[0].transform.y.value > o1.lines[0].transform.y.value + 0.04, `it sits under the English (${o1.lines[0].transform.y.value.toFixed(3)} and ${bi.lines[0].transform.y.value.toFixed(3)})`);
ok(bi.lines[0].text.size === Math.round(o1.lines[0].text.size * 0.75) && bi.lines[0].text.color === o1.lines[0].text.color, 'a little smaller, in the same style');
ok(!bi.hidden && !o1.hidden, 'both show');
ok(bi.lines[0].transform.y.value < 0.47, 'and stays on the picture');
await page.evaluate(() => window.__clipora.seek(3));
await wait(400);
await page.screenshot({ path: out + 'tr1-bilingual.png', clip: await page.locator('.player-frame').boundingBox() });
const rows = await page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const lit = [];
  for (let y = 0; y < cv.height; y++) {
    let n = 0;
    for (let x = 0; x < cv.width; x++) { const i = (y * cv.width + x) * 4; if (d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 200) n++; }
    lit.push(n > 3);
  }
  let bands = 0;
  for (let y = 1; y < lit.length; y++) if (lit[y] && !lit[y - 1]) bands++;
  return bands;
});
ok(rows >= 2, `the preview shows two lines of text (${rows} bands)`);
ok((await toast()).includes('Spanish'), `it says so ("${await toast()}")`);
await undo();
ok((await sets()).length === 1, 'undo takes the Spanish away');

// 2. Translate in place: the original is hidden. The model is open now, so it's quick.
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'captions' }), orig.lines[0].id);
await wait(300);
await T.locator('[data-testid=translate-replace]').click();
await idle();
s = await sets();
const tr = s.find((x) => x.group !== orig.group);
ok(s.length === 2 && tr && /hola/i.test(tr.lines[0].text.content), 'Translate adds the Spanish set');
ok(s.find((x) => x.group === orig.group).hidden && !tr.hidden, 'and hides the English track, which can be shown again');
ok(Math.abs(tr.lines[0].transform.y.value - orig.lines[0].transform.y.value) < 1e-6 && tr.lines[0].text.size === orig.lines[0].text.size, 'in the same place and size');
ok((await toast()).includes('Translated 3 captions to Spanish'), `it says so ("${await toast()}")`);
await undo();
s = await sets();
ok(s.length === 1 && !s[0].hidden, 'undo brings the English back');

// 3. A pair with no model goes through English: checked with a stand-in for the model.
await page.evaluate(() => {
  window.__realRun ??= window.__clipora.translator.run;
  const calls = (window.__trCalls = []);
  window.__clipora.translator.run = async (model, texts) => { calls.push(model); return texts.map((t) => `[${model.slice(-5)}] ${t}`); };
});
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'captions' }), orig.lines[0].id);
await wait(300);
await T.locator('select[aria-label="Translate from"]').selectOption('ja');
await T.locator('select[aria-label="Translate to"]').selectOption('fr');
await T.locator('[data-testid=translate-replace]').click();
await idle();
ok(JSON.stringify(await page.evaluate(() => window.__trCalls)) === '["Xenova/opus-mt-ja-en","Xenova/opus-mt-en-fr"]', 'Japanese to French goes through English, one model after the other');
s = await sets();
ok(s.length === 2 && s.find((x) => x.group !== orig.group).lines[0].text.content.startsWith('[en-fr] [ja-en]'), 'and the result is the second model\'s answer to the first');
await undo();
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'captions' }), orig.lines[0].id);
await wait(300);
// Step 126: a pair with no model, even through English, goes through the many-language model, told both languages.
await page.evaluate(() => { window.__trCalls = []; window.__trTexts = []; const r = window.__clipora.translator.run; window.__clipora.translator.run = async (model, texts, on) => { window.__trCalls.push(model); window.__trTexts.push(texts[0]); return r(model, texts, on); }; });
await T.locator('select[aria-label="Translate from"]').selectOption('ro');
await T.locator('select[aria-label="Translate to"]').selectOption('en');
ok(!(await T.locator('[data-testid=translate-replace]').isDisabled()) && /about 630 MB/.test((await T.locator('[data-testid=translate-big]').textContent().catch(() => '')) || ''), 'Romanian to English, which has no model of its own, can be translated, and says the bigger model is downloaded the first time');
await T.locator('[data-testid=translate-replace]').click();
await idle();
ok(JSON.stringify(await page.evaluate(() => window.__trCalls)) === '["Xenova/m2m100_418M"]' && (await page.evaluate(() => window.__trTexts[0])).startsWith('<<m2m:ro:en>> '), 'it goes through the many-language model, told Romanian to English');
await undo();
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'captions' }), orig.lines[0].id);
await wait(300);
await page.evaluate(() => { window.__trCalls = []; window.__trTexts = []; });
await T.locator('select[aria-label="Translate from"]').selectOption('en');
await T.locator('select[aria-label="Translate to"]').selectOption('pt');
ok((await T.locator('[data-testid=translate-big]').count()) === 0, 'English to Portuguese needs no bigger model');
await T.locator('[data-testid=translate-replace]').click();
await idle();
ok(JSON.stringify(await page.evaluate(() => window.__trCalls)) === '["Xenova/opus-mt-en-ROMANCE"]' && (await page.evaluate(() => window.__trTexts[0])).startsWith('>>pt_br<< '), 'English to Portuguese goes through the Romance model, marked for Brazilian Portuguese');
await undo();
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'captions' }), orig.lines[0].id);
await wait(300);

// 4. Stop.
await page.evaluate(() => {
  window.__clipora.translator.run = (model, texts, onProgress) => new Promise((res) => { onProgress('translate', 0.5); setTimeout(() => res(texts), 4000); });
});
await T.locator('select[aria-label="Translate from"]').selectOption('en');
await T.locator('select[aria-label="Translate to"]').selectOption('de');
await T.locator('[data-testid=translate-bilingual]').click();
await wait(400);
await page.locator('[data-testid=translate-progress] .btn:has-text("Stop")').click();
await wait(4500);
ok((await sets()).length === 1 && (await page.locator('[data-testid=translate-progress]').count()) === 0, 'Stop ends it and adds nothing');
// With MODEL=1: the many-language model for real, into Japanese and Polish (step 126), and Chinese and Thai (step 127).
if (process.env.MODEL === '1') {
  for (const [to, name, check] of [['ja', 'Japanese', (t) => /[\u3040-\u30ff\u4e00-\u9fff]/.test(t) && !/[a-z]{4}/i.test(t)], ['pl', 'Polish', (t) => /(dzie[ńn]|przyjaciel|jutr|zobacz|dobry|mój|moj)/i.test(t)], ['zh', 'Chinese', (t) => /\p{Script=Han}/u.test(t) && !/[a-z]{4}/i.test(t) && !/\p{Script=Han} \p{Script=Han}/u.test(t)], ['th', 'Thai', (t) => /\p{Script=Thai}/u.test(t) && !/[a-z]{4}/i.test(t)]].filter(([to]) => !process.env.LANGS || process.env.LANGS.split(',').includes(to))) {
    await page.evaluate(() => { window.__clipora.translator.run = window.__realRun; });
    await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'captions' }), orig.lines[0].id);
    await wait(300);
    await T.locator('select[aria-label="Translate from"]').selectOption('en');
    await T.locator('select[aria-label="Translate to"]').selectOption(to);
    const t1 = Date.now();
    await T.locator('[data-testid=translate-replace]').click();
    await idle();
    const set = (await sets()).find((x) => x.group !== orig.group);
    const texts = set ? set.lines.map((l) => l.text.content) : [];
    console.log(`${name}:`, texts.join(' | '), `(${((Date.now() - t1) / 1000).toFixed(0)} s; ${(await page.locator('.toast').allTextContents()).slice(-1)})`);
    ok(texts.length === 3 && texts.every((t) => t.trim() && check(t)), `the three lines come out in ${name} with the real model`);
    await undo();
  }
}
ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
