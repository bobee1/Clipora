// Step 42 check: edit by transcript. The captions show as running text; picking words and pressing Delete cuts
// them out of the video, its sound and the captions together; Remove filler words cuts "um", "uh" and words said
// twice; music turned down by auto ducking keeps playing; captions from a file work with estimated word times.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });

// A 12 s recording where every word is a tone of its own pitch, at the word's own time.
const WORDS = [
  ['So', 1.0, 1.4], ['um,', 1.8, 2.1], ['this', 2.6, 3.0], ['is', 3.1, 3.4], ['is', 3.5, 3.8], ['the', 4.0, 4.3], ['plan.', 4.5, 5.0],
  ['Uh', 6.0, 6.3], ['we', 7.0, 7.3], ['start', 7.5, 8.0], ['today.', 8.2, 8.8], ['Thanks!', 10.0, 10.5],
];
const freq = (i) => 330 + 90 * i;
const SR = 44100;
const LEN = 12;
const pcm = Buffer.alloc(44 + LEN * SR * 2);
pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + LEN * SR * 2, 4); pcm.write('WAVE', 8); pcm.write('fmt ', 12);
pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22); pcm.writeUInt32LE(SR, 24);
pcm.writeUInt32LE(SR * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(LEN * SR * 2, 40);
for (let i = 0; i < LEN * SR; i++) {
  const t = i / SR;
  const k = WORDS.findIndex(([, a, b]) => t >= a && t < b);
  const v = k >= 0 ? 0.4 * Math.sin(2 * Math.PI * freq(k) * t) : 0;
  pcm.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
}
const wavPath = out + 'words.wav';
fs.writeFileSync(wavPath, pcm);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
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
const shownWords = () => page.locator('[data-testid=transcript] .tw').allTextContents();
const wordEl = (i) => page.locator(`[data-testid=transcript] .tw[data-i="${i}"]`);
const length = async () => page.evaluate(() => { const p = window.__clipora.editor.get().project; return Math.max(...p.clips.map((c) => c.start + c.duration)); });
const mainLen = async () => page.evaluate(() => { const p = window.__clipora.editor.get().project; const m = p.tracks.find((t) => t.kind === 'main').id; return p.clips.filter((c) => c.trackId === m).reduce((n, c) => n + c.duration, 0); });
/** The caption words with their timeline times. */
const capWords = async () => page.evaluate(() => {
  const p = window.__clipora.editor.get().project;
  return p.clips.filter((c) => c.caption).sort((a, b) => a.start - b.start).flatMap((c) => (c.caption.words ?? []).map((w) => ({ w: w.w, t0: c.start + w.t0, t1: c.start + w.t1 })));
});
/** How strong each pitch is in the speech clips' sound between two timeline times. */
const pitch = (from, to, freqs) => page.evaluate(async ({ from, to, freqs }) => {
  const p = window.__clipora.editor.get().project;
  const ids = p.clips.filter((c) => c.kind === 'audio' && !c.duck).map((c) => c.id);
  const buf = await window.__clipora.mix(from, to, ids);
  if (!buf) return null;
  const d = buf.getChannelData(0);
  const sr = buf.sampleRate;
  const res = {};
  for (const f of freqs) {
    const k = 2 * Math.cos((2 * Math.PI * f) / sr);
    let s1 = 0, s2 = 0;
    for (let i = 0; i < d.length; i++) { const s0 = d[i] + k * s1 - s2; s2 = s1; s1 = s0; }
    res[f] = Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2)) / d.length;
  }
  return res;
}, { from, to, freqs });
/** Every caption word still sounds as its own pitch, at its new place on the timeline. */
const inSync = async () => {
  const cw = await capWords();
  const bad = [];
  for (const w of cw) {
    const own = WORDS.map((x, i) => (x[0] === w.w ? freq(i) : 0)).filter(Boolean);
    const others = WORDS.map((_, i) => freq(i)).filter((f) => !own.includes(f));
    const r = await pitch(w.t0 + 0.05, w.t1 - 0.05, [...own, ...others]);
    const mine = Math.max(...own.map((f) => r[f]));
    const best = Math.max(...others.map((f) => r[f]));
    if (!(mine > 0.05 && mine > best * 4)) bad.push(`${w.w}@${w.t0.toFixed(2)}`);
  }
  return bad;
};

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
await page.evaluate(() => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  pr.clips = pr.clips.filter((c) => c.kind !== 'audio' && !(c.kind === 'text' && c.caption));
  e.set({ project: pr });
  window.__clipora.seek(0);
});
await page.click('.asset-tab:has-text("Audio")');
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await chooser.setFiles(wavPath);
const add = page.locator('button[aria-label="Add words"]');
await add.waitFor({ state: 'attached', timeout: 20000 });
await page.evaluate(() => window.__clipora.seek(0));
await add.click();
await wait(400);
let p = await P();
const speech = p.clips.find((c) => c.kind === 'audio');
ok(!!speech && speech.start === 0 && Math.abs(speech.duration - 12) < 0.05, 'the 12 s recording is on an audio track at 0');
const main0 = await mainLen();
ok(main0 > 11, `the sample's video runs under the whole recording (${main0.toFixed(1)} s)`);
// Music under it, turned down by auto ducking: it should keep playing.
await page.evaluate((id) => {
  const e = window.__clipora.editor; const pr = structuredClone(e.get().project);
  const m = structuredClone(pr.clips.find((c) => c.id === id)); m.id = 'c_music'; m.duck = { db: 12 }; m.name = 'Music';
  const tr = structuredClone(pr.tracks.find((t) => t.id === m.trackId)); tr.id = 'tr_music'; m.trackId = tr.id; pr.tracks.push(tr); pr.clips.push(m);
  e.set({ project: pr });
}, speech.id);

// 1. With no captions, the Transcript section says what to do first.
await page.click('.asset-tab:has-text("Text")');
await page.click('.asset-nav button:has-text("Transcript")');
ok(await page.locator('[data-testid=transcript] .btn:has-text("Go to Captions")').count() === 1, 'with no captions, Transcript offers Go to Captions');
await page.click('[data-testid=transcript] .btn:has-text("Go to Captions")');
ok(await page.locator('.captions-asset').count() === 1, 'which opens the Captions section');
await page.evaluate((ws) => window.__clipora.captionsFromWords(ws.map(([w, t0, t1]) => ({ w, t0, t1 })), true), WORDS);
await wait(300);
await page.click('.asset-nav button:has-text("Transcript")');
await wait(300);
ok(JSON.stringify(await shownWords()) === JSON.stringify(WORDS.map((w) => w[0])), 'the transcript shows every caption word in order');
ok(await page.locator('[data-testid=transcript] .tw.filler').count() === 3, 'um, uh and the first of "is is" are marked as filler words');
ok((await page.locator('[data-testid=remove-fillers]').textContent()).includes('(3)'), 'Remove filler words says how many there are');
ok((await inSync()).length === 0, 'before any cut, every word sounds at its caption time');

// 2. Click a word: the playhead goes to it; drag picks more.
await wordEl(6).click();
await wait(300);
const ph = await page.evaluate(() => window.__clipora.getPlayhead());
ok(Math.abs(ph - 4.5) < 0.02, `clicking "plan." moves the playhead to it (${ph.toFixed(2)} s)`);
ok(await page.locator('[data-testid=transcript] .tw.on').count() === 1, 'and picks it');
const b8 = await wordEl(8).boundingBox();
const b10 = await wordEl(10).boundingBox();
await page.mouse.move(b8.x + 4, b8.y + b8.height / 2);
await page.mouse.down();
await page.mouse.move(b10.x + 6, b10.y + b10.height / 2, { steps: 6 });
await page.mouse.up();
const picked = JSON.stringify(await page.locator('[data-testid=transcript] .tw.on').allTextContents());
ok(picked === '["we","start","today."]', `dragging across words picks them all (${picked})`);
ok((await page.locator('[data-testid=cut-words]').textContent()).includes('3 words'), 'the Delete button names how many');
const len0 = await length();
await page.keyboard.press('Delete');
await wait(400);
const cut1 = await capWords();
ok(!cut1.some((w) => ['we', 'start', 'today.'].includes(w.w)), 'Delete cuts the three words from the captions');
ok(cut1.length === 9 && JSON.stringify(await shownWords()) === JSON.stringify(cut1.map((w) => w.w)), 'and from the transcript');
const gone1 = len0 - (await length());
ok(gone1 > 3.1 && gone1 < 3.3, `the video gets shorter by the words and the silence round them, leaving a half-second pause (${gone1.toFixed(2)} s)`);
ok(Math.abs(main0 - (await mainLen()) - gone1) < 0.02, 'the main video loses the same time');
ok((await toast()).startsWith('Cut 3 words'), `it says so ("${await toast()}")`);
ok(await page.locator('.clip').count() > 0 && (await P()).clips.filter((c) => c.kind === 'audio' && !c.duck).length === 2, 'the recording is cut in two');
const music1 = (await P()).clips.filter((c) => c.duck);
ok(music1.length === 1 && Math.abs(music1[0].duration - (12 - gone1)) < 0.02, 'the ducked music is shortened, not cut, so it keeps playing');
ok((await inSync()).length === 0, `every word left still sounds at its caption time (${(await inSync()).join(', ') || 'all in sync'})`);
const thanks = cut1.find((w) => w.w === 'Thanks!');
ok(Math.abs(thanks.t0 - (10 - gone1)) < 0.02, 'words after the cut move up by the same time');
await undo();
ok((await capWords()).length === 12 && Math.abs((await length()) - len0) < 1e-6, 'one undo brings the words and the time back');

// 3. Remove filler words in one go.
await page.click('[data-testid=remove-fillers]');
await wait(500);
const cut2 = await capWords();
ok(JSON.stringify(cut2.map((w) => w.w)) === JSON.stringify(['So', 'this', 'is', 'the', 'plan.', 'we', 'start', 'today.', 'Thanks!']), `Remove filler words cuts um, uh and the repeated "is" (${cut2.map((w) => w.w).join(' ')})`);
ok((await toast()).startsWith('Removed 3 filler words'), `it says how many ("${await toast()}")`);
const bad = await inSync();
ok(bad.length === 0, `the sound still matches every caption word (${bad.join(', ') || 'all in sync'})`);
const gap = cut2[1].t0 - cut2[0].t1;
ok(gap > 0.3 && gap <= 0.55, `a natural pause is left where "um" was (${gap.toFixed(2)} s)`);
ok(await page.locator('[data-testid=transcript] .tw.filler').count() === 0 && await page.locator('[data-testid=remove-fillers]').isDisabled(), 'no filler words are left, so the button is off');
ok(Math.abs((await P()).clips.find((c) => c.caption)?.text.content.split(' ')[0] === 'So' ? 0 : 1) === 0, 'the caption text is rebuilt from the words left');
await undo();
ok((await capWords()).length === 12, 'one undo brings them back');

// 4. Escape clears the choice; Delete with nothing picked does nothing; Delete in the transcript doesn't delete clips.
await wordEl(3).click();
await page.keyboard.press('Escape');
ok(await page.locator('[data-testid=transcript] .tw.on').count() === 0, 'Escape clears the picked words');
const n0 = (await P()).clips.length;
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), speech.id);
await page.locator('[data-testid=transcript] .transcript-text').focus();
await page.keyboard.press('Delete');
await wait(300);
ok((await P()).clips.length === n0, 'Delete in the transcript with no words picked leaves the selected clip alone');

// 5. Captions from a file have no word times: words are placed along each line.
const srt = '1\n00:00:01,000 --> 00:00:03,000\nhello there friend\n\n2\n00:00:05,000 --> 00:00:07,000\nsee you soon\n';
await page.click('.asset-nav button:has-text("Captions")');
await page.locator('.captions-asset input[type=checkbox]').check().catch(() => {});
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.captions-asset .btn:has-text("Import captions")')]);
await fc.setFiles({ name: 'talk.srt', mimeType: 'application/x-subrip', buffer: Buffer.from(srt) });
await wait(500);
await page.click('.asset-nav button:has-text("Transcript")');
await wait(300);
ok(JSON.stringify(await shownWords()) === '["hello","there","friend","see","you","soon"]', 'captions from a file show as words');
ok((await page.locator('[data-testid=transcript] .kf-hint').textContent()).includes('estimated'), 'with a note that their times are estimated');
await wordEl(1).click();
await page.keyboard.press('Delete');
await wait(400);
const lines = (await P()).clips.filter((c) => c.caption).sort((a, b) => a.start - b.start);
ok(lines[0].text.content === 'hello friend', `deleting "there" takes it out of its line ("${lines[0].text.content}")`);
ok(lines[0].duration < 2 - 0.3 && lines[1].start < 5 - 0.3, `and the time goes with it (line 1 is ${lines[0].duration.toFixed(2)} s, line 2 starts at ${lines[1].start.toFixed(2)} s)`);
await page.screenshot({ path: out + 't1-transcript.png', clip: await page.locator('[data-testid=transcript]').boundingBox() });
ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
