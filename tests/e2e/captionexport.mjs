// Step 75 check: saving captions as files. With English captions and a Spanish set under them, the Captions tab saves
// the English as SRT, VTT and TXT, named the way video sites expect (name.en.srt), and with both languages in one file
// (name.en+es.vtt) when that switch is on. The Export window offers each set, both languages, or all text, says how
// many lines go in, and writes the same files. Times and words match the caption clips exactly.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const stamp = (t, sep) => {
  const ms = Math.round(t * 1000);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${sep}${p(ms % 1000, 3)}`;
};
const save = async (click) => {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), click()]);
  const file = await dl.path();
  return { name: dl.suggestedFilename(), text: fs.readFileSync(file, 'utf8') };
};
const lines = async (group) => (await P()).clips.filter((c) => c.caption?.group === group).sort((a, b) => a.start - b.start);

await page.goto(URL);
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
let pr = await P();
const en = pr.clips.find((c) => c.caption).caption.group;
const enLines = await lines(en);
ok(enLines.length === 3, 'three English caption lines');
// A Spanish set under them, from a stand-in translator.
const ES = { 'Hello my friend.': 'Hola, amigo mío.', 'This is a very good day.': 'Es un día muy bueno.', 'See you tomorrow.': 'Hasta mañana.' };
await page.evaluate(async ([en, ES]) => {
  window.__clipora.translator.run = async (model, texts) => texts.map((t) => ES[t] ?? t);
  await window.__clipora.translateCaptions(en, 'en', 'es', 'bilingual');
}, [en, ES]);
await wait(500);
pr = await P();
const es = pr.clips.find((c) => c.caption && c.caption.group !== en)?.caption.group;
ok(!!es && (await lines(es)).length === 3, 'and three Spanish lines under them');
const name = pr.name;

// 1. The Captions tab.
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'captions' }), enLines[0].id);
await wait(300);
const X = page.locator('[data-testid=caption-export]');
ok((await X.count()) === 1, 'the Captions tab has Save as a file');
let f = await save(() => X.locator('button[aria-label="Save as SRT"]').click());
const wantSrt = enLines.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.start + c.duration, ',')}\n${c.text.content}\n`).join('\n');
ok(f.name === `${name}.en.srt`, `SRT is named for the language (${f.name})`);
ok(f.text === wantSrt, 'and holds the three English lines with their exact times');
ok((await page.locator('.toast').innerText()).includes(`Saved 3 captions as ${name}.en.srt`), 'it says so');
f = await save(() => X.locator('button[aria-label="Save as TXT"]').click());
ok(f.name === `${name}.en.txt` && f.text === 'Hello my friend.\nThis is a very good day.\nSee you tomorrow.\n', 'TXT is the words alone, a line each');
const both = X.locator('button[role=switch][aria-label="Both languages in one file"]');
ok((await both.count()) === 1 && /Spanish/.test(await X.innerText()), 'there is a switch for the Spanish under each line');
await both.click();
f = await save(() => X.locator('button[aria-label="Save as VTT"]').click());
const esLines = await lines(es);
ok(f.name === `${name}.en+es.vtt`, `with it on, the file is named for both (${f.name})`);
ok(f.text.startsWith('WEBVTT\n\n') && enLines.every((c, i) => f.text.includes(`${stamp(c.start, '.')} --> ${stamp(c.start + c.duration, '.')}\n${c.text.content}\n${esLines[i].text.content}\n`)), 'each English line has its Spanish under it, at the English times');

// 2. The Export window.
await page.click('button:has-text("Export")');
await page.waitForSelector('.modal .export-grid');
const part = page.locator('.modal .export-part:has(.h4-title:text-is("Captions"))');
const setSw = async (n, on) => { const b = page.locator(`.modal button[role="switch"][aria-label="Export ${n}"]`); if ((await b.getAttribute('aria-checked')) !== String(on)) await b.click(); };
await setSw('video', false);
await setSw('sound', false).catch(() => {});
await setSw('gif', false);
await setSw('captions', true);
const seg = (label, text) => part.locator(`.seg[aria-label="${label}"] button:text-is("${text}")`);
const opts = await part.locator('.seg[aria-label="Lines"] button').allInnerTexts();
ok(JSON.stringify(opts) === JSON.stringify(['English captions', 'Spanish captions', 'All text']), `Export offers each set or all text (${opts.join(', ')})`);
ok((await seg('Lines', 'English captions').getAttribute('aria-checked')) === 'true', 'starting with the first set');
const line = () => part.locator('[data-testid=export-captions-line]').innerText();
ok(/^3 lines, with start and end times/.test(await line()), `it says how many lines go in (${await line()})`);
await part.locator('button[role=switch][aria-label="Both languages in one file"]').click();
ok(/each with its translation under it/.test(await line()), 'with both languages it says so');
await seg('Format', 'SRT').click();
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.export-files', { timeout: 60000 });
const names = await page.$$eval('.export-files li .export-file-name', (ls) => ls.map((l) => l.textContent));
ok(names.length === 1 && names[0] === `${name}.en+es.srt`, `it makes one captions file (${names.join(', ')})`);
f = await save(() => page.click(`.modal button[aria-label="Save ${name}.en+es.srt"]`));
ok(f.text.split('\n\n').length === 3 && f.text.includes(`1\n${stamp(enLines[0].start, ',')} --> ${stamp(enLines[0].start + enLines[0].duration, ',')}\nHello my friend.\nHola, amigo mío.\n`), 'with both languages in each line');
await page.click('.modal button:has-text("Change settings")');
await page.waitForSelector('.modal .export-grid');
await seg('Lines', 'All text').click();
ok(/^6 lines from every text that shows/.test(await line()) && (await part.locator('button[aria-label="Both languages in one file"]').count()) === 0, 'All text takes every text that shows, 6 lines');
await seg('Lines', 'Spanish captions').click();
await seg('Format', 'TXT').click();
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.export-files', { timeout: 60000 });
f = await save(() => page.click(`.modal button[aria-label="Save ${name}.es+en.txt"], .modal button[aria-label="Save ${name}.es.txt"]`));
ok(/\.es(\+en)?\.txt$/.test(f.name) && f.text.startsWith('Hola, amigo mío.'), `the Spanish set saves on its own or with the English (${f.name})`);
await page.click('.modal button[aria-label="Close"]');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
