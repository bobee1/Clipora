// Step 23 check: captions from files and from heard words, the caption list, timing, styles and word highlight.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
// URL below is the page address, so the file path uses the global URL.
const FIX = process.env.CAPTION_FIXTURES || new globalThis.URL('./fixtures/captions/', import.meta.url).pathname;
const MODEL = process.env.CAPTION_MODEL === '1';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: [...(process.env.CHROMIUM_EXTRA ? process.env.CHROMIUM_EXTRA.split('|') : []), '--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const wait = (ms = 200) => page.waitForTimeout(ms);
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const E = () => page.evaluate(() => { const s = window.__clipora.editor.get(); return { selection: s.selection, tab: s.inspectorTab }; });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(250); await page.waitForFunction(() => !window.__clipora.player.pending, null, { timeout: 5000 }).catch(() => {}); await wait(150); };
const caps = async () => (await P()).clips.filter(c => c.caption).sort((a, b) => a.start - b.start);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const key = async (k) => { await blur(); await page.keyboard.press(k); await wait(); };
const undo = () => key('Control+z');
const importFile = async (name) => {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('button:has-text("Import captions")')]);
  await fc.setFiles(FIX + name);
  await wait(500);
};
/** Keeps the player's frame for later comparison. */
const keep = (tag) => page.evaluate((tag) => {
  const cv = document.querySelector('.player-frame canvas');
  (window.__frames ||= {})[tag] = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height);
}, tag);
/** Where the frame differs from a kept one: share of changed pixels, their box, and the yellow ones' centre. */
const diff = (tag) => page.evaluate((tag) => {
  const cv = document.querySelector('.player-frame canvas');
  const a = window.__frames[tag].data, b = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let n = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, yn = 0, yx = 0, wn = 0;
  for (let i = 0; i < b.length; i += 4) {
    const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    if (d < 60) continue;
    const p = i / 4, x = p % cv.width, y = (p / cv.width) | 0;
    n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    if (b[i] > 200 && b[i + 1] > 170 && b[i + 2] < 120) { yn++; yx += x; }
    if (b[i] > 225 && b[i + 1] > 225 && b[i + 2] > 225) wn++;
  }
  return { share: n / (b.length / 4), box: [x0 / cv.width, y0 / cv.height, x1 / cv.width, y1 / cv.height], yellow: yn, yellowX: yn ? yx / yn / cv.width : -1, white: wn };
}, tag);
const f2 = (v) => v.toFixed(2);

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
let p = await P();
const tracks0 = p.tracks.length;
const clips0 = p.clips.length;
const dur = Math.max(...p.clips.map(c => c.start + c.duration));
console.log('sample length', dur.toFixed(2), 'tracks', tracks0);
for (const t of [6.6, 8.0, 9.6, 6.2]) { await seek(t); await keep('t' + t); }

// the panel
await page.click('.asset-tab:has-text("Text")');
await page.click('nav[aria-label="Text sections"] button:has-text("Captions")');
await page.waitForSelector('.captions-asset');
ok(await page.locator('.captions-asset button:has-text("Generate captions")').count() === 1, 'the Text panel offers Generate captions');
const srcs = await page.locator('select[aria-label="Caption source"] option').allTextContents();
ok(srcs.length === 3 && srcs[0] === 'Video sound', `speech can come from the video, audio tracks or both (${srcs.join(' / ')})`);
const langs = await page.locator('select[aria-label="Spoken language"] option').count();
ok(langs >= 15, `a spoken language can be picked, or left to detect (${langs} choices)`);
ok(await page.locator('.captions-asset input[type=checkbox]').count() === 0, 'with no captions yet there is nothing to replace');

// a file that isn't subtitles
await importFile('bad.srt');
ok(await page.locator('.toast:has-text("No captions found")').count() === 1, 'a file with no subtitles says so');
ok((await caps()).length === 0 && (await P()).clips.length === clips0, 'and adds nothing');

// SubRip
await importFile('three.srt');
let cs = await caps();
p = await P();
ok(cs.length === 3, `three captions from the .srt (${cs.length})`);
ok(cs.map(c => c.text.content).join('|') === 'Hello and welcome|This is the second line|Goodbye for now', 'their text, with tags taken out');
ok(Math.abs(cs[0].start - 6) < 1e-6 && Math.abs(cs[1].start + cs[1].duration - 9) < 1e-6 && Math.abs(cs[2].duration - 1.2) < 1e-6, 'their times');
const capTrack = cs[0].trackId;
ok(cs.every(c => c.trackId === capTrack) && p.tracks.length === tracks0 + 1, 'on one new track of their own');
ok(p.tracks.findIndex(t => t.id === capTrack) < p.tracks.findIndex(t => t.kind === 'main'), 'above the main track');
ok(await page.locator('button[aria-label="Lock Captions"]').count() === 1, 'the timeline calls that track Captions');
ok(new Set(cs.map(c => c.caption.group)).size === 1 && cs[0].caption.source === 'file', 'as one set of captions from a file');
ok(cs.every(c => c.text.font === 'Inter' && c.text.color.toLowerCase() === '#ffffff' && c.text.strokeWidth > 0), 'in the caption look: white with an outline');
let e = await E();
ok(e.selection[0] === cs[0].id && e.tab === 'captions', 'the first caption is selected on the Captions tab');
ok(await page.locator('.insp-tab:has-text("Captions")').count() === 1, 'captions get their own inspector tab');
ok(await page.locator('.caption-list .caption-row').count() === 3, 'the tab lists every caption');
await seek(6.6);
let d = await diff('t6.6');
ok(d.share > 0.002 && d.white > 50, `the caption is drawn on the frame (${(d.share * 100).toFixed(2)}% changed)`);
ok(d.box[1] > 0.6 && d.box[3] < 0.98, `low in the frame (${f2(d.box[1])}–${f2(d.box[3])} of the height)`);
ok(await page.locator('.caption-row.now').count() === 1, 'the line being played is marked in the list');
await page.click('.asset-tab:has-text("Text")');
ok(await page.locator('.captions-asset input[type=checkbox]').count() === 1, 'once there are captions, a new set can replace them');

// the list: go to a line, fix its words
await page.locator('.caption-row').nth(2).locator('.caption-time').click();
await wait(400);
e = await E();
ok(e.selection[0] === cs[2].id && Math.abs(await page.evaluate(() => window.__clipora.getPlayhead()) - 9.2) < 0.05, 'a time in the list goes to that caption');
const ta = page.locator('.caption-row').nth(1).locator('textarea');
await ta.fill('This is the fixed line');
await ta.press('Enter');
await wait(300);
cs = await caps();
ok(cs[1].text.content === 'This is the fixed line' && cs[1].name.startsWith('This is the fixed'), 'a line edited in the list changes that caption');
await undo();
ok((await caps())[1].text.content === 'This is the second line', 'undo brings the words back');

// split at the cursor, then join
const ta0 = page.locator('.caption-row').nth(0).locator('textarea');
await ta0.click();
await ta0.evaluate((el) => el.setSelectionRange(10, 10));
await page.locator('.caption-row').nth(0).locator('button[aria-label="Split caption"]').click();
await wait(300);
cs = await caps();
ok(cs.length === 4 && cs[0].text.content === 'Hello and' && cs[1].text.content === 'welcome', `split at the cursor (${cs.slice(0, 2).map(c => c.text.content).join(' | ')})`);
ok(Math.abs(cs[0].start + cs[0].duration - cs[1].start) < 1e-6 && cs[0].start === 6 && Math.abs(cs[1].start + cs[1].duration - 7.5) < 1e-6, `the time is shared between the halves (${f2(cs[0].duration)} + ${f2(cs[1].duration)})`);
ok(cs[0].duration > cs[1].duration * 0.9, 'by how much text each half holds');
await page.locator('.caption-row').nth(0).locator('button[aria-label="Join with next"]').click();
await wait(300);
cs = await caps();
ok(cs.length === 3 && cs[0].text.content === 'Hello and welcome' && Math.abs(cs[0].duration - 1.5) < 1e-6, 'join puts them back as one line');
ok(await page.locator('.caption-row').last().locator('button[aria-label="Join with next"]').count() === 0, 'the last line has nothing to join with');

// timing
await page.click('button:has-text("+0.5 s")');
await wait(200);
let moved = await caps();
ok(moved.every((c, i) => Math.abs(c.start - cs[i].start - 0.5) < 1e-6), 'every caption moves half a second later together');
await page.click('button:has-text("−0.1 s")');
await wait(200);
moved = await caps();
ok(moved.every((c, i) => Math.abs(c.start - cs[i].start - 0.4) < 1e-6), 'and a tenth earlier');
await undo(); await undo();
ok((await caps()).every((c, i) => Math.abs(c.start - cs[i].start) < 1e-6), 'undo puts the timing back');

// style: all captions together, or one
await page.locator('.caption-row').nth(0).locator('.caption-time').click();
await wait(200);
await page.click('.insp-tab:has-text("Text")');
await page.locator('.look-btn').nth(3).click();
await wait(200);
cs = await caps();
const look = JSON.stringify([cs[0].text.color, cs[0].text.strokeColor, cs[0].text.background]);
ok(cs.every(c => JSON.stringify([c.text.color, c.text.strokeColor, c.text.background]) === look), 'a look picked on one caption reaches them all');
ok(cs.map(c => c.text.content).join('|') === 'Hello and welcome|This is the second line|Goodbye for now', 'their words stay their own');
const fontSel = page.locator('.insp-body select').first();
await fontSel.selectOption({ index: 3 });
await wait(200);
cs = await caps();
ok(new Set(cs.map(c => c.text.font)).size === 1 && cs[0].text.font !== 'Inter', `so does a font (${cs[0].text.font})`);
await page.click('.insp-tab:has-text("Captions")');
await page.click('button[aria-label="Apply style to all captions"]');
await page.click('.insp-tab:has-text("Text")');
await fontSel.selectOption({ index: 1 });
await wait(200);
cs = await caps();
ok(cs[0].text.font !== cs[1].text.font && cs[1].text.font === cs[2].text.font, 'with Apply to all off, only this caption changes');
await page.click('.insp-tab:has-text("Captions")');
await page.click('button[aria-label="Apply style to all captions"]');
await undo();

// a second file replaces the first set, keeping its look and place
const lookBefore = (await caps())[0].text.font;
await page.click('.asset-tab:has-text("Text")');
await importFile('two.vtt');
cs = await caps();
p = await P();
ok(cs.length === 2 && cs[0].text.content === 'One from VTT' && cs[1].start === 2.5, 'a WebVTT file reads too');
ok(p.tracks.length === tracks0 + 1 && new Set(cs.map(c => c.caption.group)).size === 1, 'and replaces the earlier captions, track and all');
ok(cs[0].text.font === lookBefore, `the new captions keep the earlier look (${cs[0].text.font})`);
await page.click('.asset-tab:has-text("Text")');
await page.locator('.captions-asset input[type=checkbox]').uncheck();
await importFile('three.srt');
cs = await caps();
p = await P();
ok(cs.length === 5 && new Set(cs.map(c => c.caption.group)).size === 2 && p.tracks.length === tracks0 + 2, 'with Replace off, a second set goes on its own track');
await undo(); await undo();
cs = await caps();
ok(cs.length === 3 && (await P()).tracks.length === tracks0 + 1, `undo takes the new sets back off (${cs.length})`);

// heard words: grouped into lines, highlighted as spoken
const words = [
  ['And', 6.0, 6.3], ['so,', 6.3, 6.7], ['my', 6.9, 7.1], ['fellow', 7.1, 7.5], ['Americans,', 7.5, 8.3],
  ['ask', 8.9, 9.2], ['not', 9.2, 9.5], ['what', 9.6, 9.8], ['your', 9.8, 10.0], ['country', 10.0, 10.5],
].map(([w, t0, t1]) => ({ w, t0, t1 }));
const n = await page.evaluate((w) => window.__clipora.captionsFromWords(w, true, 0), words);
cs = await caps();
console.log('lines:', cs.map(c => `${f2(c.start)}-${f2(c.start + c.duration)} "${c.text.content}"`).join(' | '));
ok(n === cs.length && cs.length >= 2 && cs.length <= 4, `ten heard words make ${cs.length} lines`);
ok(cs[0].text.content.startsWith('And so, my') && cs.every(c => c.caption.source === 'auto' && c.caption.words.length > 0), 'with the words kept on each line');
ok(cs.map(c => c.text.content).join(' ') === 'And so, my fellow Americans, ask not what your country', 'every word once, in order');
ok(cs.every((c, i) => !cs[i + 1] || c.start + c.duration <= cs[i + 1].start + 1e-6), 'lines never overlap');
ok(cs[0].caption.words[0].t0 === 0 && Math.abs(cs[0].start - 6) < 1e-6, 'word times are kept from the start of their line');
ok((await P()).tracks.length === tracks0 + 1, 'and replace the file captions');
ok(await page.locator('button[aria-label="Highlight the spoken word"]').count() === 1, 'captions with heard words can highlight the spoken word');
await page.click('button[aria-label="Highlight the spoken word"]');
await wait(200);
cs = await caps();
ok(cs.every(c => c.text.highlight && c.text.highlight.toLowerCase() === '#ffd84a'), 'switching it on reaches every line');
await seek(6.2);
const hA = await diff('t6.2');
await seek(6.6);
const hB = await diff('t6.6');
console.log('highlight', JSON.stringify({ a: [hA.yellow, f2(hA.yellowX)], b: [hB.yellow, f2(hB.yellowX)] }));
ok(hA.yellow > 30 && hB.yellow > 30, `the spoken word is drawn in the highlight colour (${hA.yellow}, ${hB.yellow} px)`);
ok(hB.yellowX > hA.yellowX + 0.02, `the highlight moves along with the speech (${f2(hA.yellowX)} → ${f2(hB.yellowX)})`);
ok(hA.white > 50, 'the other words stay white');
await page.screenshot({ path: out + 'captions-highlight.png' });
await page.click('.insp-tab:has-text("Captions")');
const lst = page.locator('.caption-row').nth(0).locator('textarea');
await lst.fill('A different line');
await lst.press('Enter');
await seek(6.2);
const hC = await diff('t6.2');
ok(hC.yellow < 10 && hC.white > 50, `once its words are rewritten a line is drawn plain (${hC.yellow} px; ${JSON.stringify((await caps()).map((c) => c.text.content).slice(0, 3))})`);
await undo();
await page.click('button[aria-label="Highlight the spoken word"]');
await wait(200);
await seek(6.2);
ok((await diff('t6.2')).yellow < 10 && (await caps()).every(c => !c.text.highlight), 'switching it off takes the highlight away');

// delete all, undo
await page.click('button:has-text("Delete all captions")');
await wait(200);
ok((await caps()).length === 0 && (await P()).tracks.length === tracks0, 'Delete all captions removes them and their track');
await undo();
ok((await caps()).length === cs.length, 'undo brings them back');

// the speech engine itself starts in its thread (a tiny model, since the speech model may not be reachable)
const relu = [...fs.readFileSync(FIX + 'relu.onnx')];
const probe = await page.evaluate((b) => window.__clipora.speechProbe(b).then(o => ({ o }), e => ({ e: String(e) })), relu);
ok(probe.o && probe.o.join(',') === '0,0,0.5,3', 'the speech engine starts and runs a model in its own thread' + (probe.e ? ': ' + probe.e : ` (${probe.o})`));

// the model
await page.click('.asset-tab:has-text("Text")');
await page.click('.captions-asset button:has-text("Generate captions")');
await page.waitForSelector('[data-testid="caption-progress"]', { timeout: 15000 }).catch(() => {});
const sawProgress = await page.locator('[data-testid="caption-progress"]').count() === 1 || await page.locator('.toast').count() > 0;
ok(sawProgress, 'Generate captions shows its progress');
await page.waitForFunction(() => window.__clipora.captions.get().phase === 'idle', null, { timeout: MODEL ? 600000 : 180000 }).catch(() => {});
const toasts = await page.locator('.toast').allTextContents();
console.log('after generate:', toasts.slice(-2).join(' / '));
if (MODEL) {
  cs = await caps();
  ok(cs.length > 0 && cs.some(c => c.caption.source === 'auto'), 'the speech model hears words');
} else {
  ok(toasts.some(t => /could not be downloaded|No speech|captions? added|stopped/i.test(t)), 'it ends with a plain note (model or not)');
}

const real = errs.filter(x => !/Failed to load resource|net::ERR|status of 40\d|huggingface|hf\.co|onnx|Content Security/i.test(x));
ok(real.length === 0, 'no page errors' + (real.length ? ': ' + real.slice(0, 3).join(' | ') : ''));
await browser.close();
