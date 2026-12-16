// Remove silences (step 33): the pauses in a clip's sound are found with the panel's settings, marked on the
// timeline, and cut out in one undoable step that closes the gaps on the track.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });

// A 12 s recording: a 220 Hz voice-like tone at 1-3, 3.3-5, 6.5-8 and 9-11 s over a faint hiss.
const SR = 44100;
const LEN = 12;
const parts = [[1, 3], [3.3, 5], [6.5, 8], [9, 11]];
const pcm = Buffer.alloc(44 + LEN * SR * 2);
pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + LEN * SR * 2, 4); pcm.write('WAVE', 8); pcm.write('fmt ', 12);
pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22); pcm.writeUInt32LE(SR, 24);
pcm.writeUInt32LE(SR * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(LEN * SR * 2, 40);
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
for (let i = 0; i < LEN * SR; i++) {
  const t = i / SR;
  const on = parts.some(([a, b]) => t >= a && t < b);
  const v = (on ? 0.4 * Math.sin(2 * Math.PI * 220 * t) * (0.7 + 0.3 * Math.sin(2 * Math.PI * 3 * t)) : 0) + 0.002 * rnd();
  pcm.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(v * 32767))), 44 + i * 2);
}
const wavPath = out + 'pauses.wav';
fs.writeFileSync(wavPath, pcm);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const hint = () => page.locator('[data-testid=silence-hint]').textContent();
const setRange = async (label, v) => { await page.locator(`input[aria-label="${label}"]`).fill(String(v)); await page.waitForTimeout(150); };

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
await page.evaluate(() => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  pr.clips = pr.clips.filter((c) => c.kind !== 'audio');
  e.set({ project: pr });
  window.__clipora.seek(0);
});
await page.click('.asset-tab:has-text("Audio")');
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await chooser.setFiles(wavPath);
const add = page.locator('button[aria-label="Add pauses"]');
await add.waitFor({ state: 'attached', timeout: 20000 });
await add.click();
await page.waitForTimeout(400);
let p = await P();
const a = p.clips.find((c) => c.kind === 'audio');
ok(!!a && Math.abs(a.duration - 12) < 0.05 && a.start === 0, 'the 12 s recording is on an audio track at 0');
// A second clip later on the same track, to see the gap close.
const bId = await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  const a = pr.clips.find((c) => c.id === id);
  const b = structuredClone(a);
  b.id = 'c_after';
  b.start = 13;
  b.duration = 2;
  pr.clips.push(b);
  e.set({ project: pr, selection: [id], inspectorTab: 'audio' });
  return b.id;
}, a.id);
await page.waitForSelector('[data-testid=silence-section]');
await page.waitForFunction(() => !/loading/.test(document.querySelector('[data-testid=silence-hint]')?.textContent ?? 'loading'), null, { timeout: 20000 });
await setRange('Shortest pause', 0.6);
await setRange('Keep around speech', 0.15);
ok(/Found 4 pauses, 3\.6 s/.test(await hint()), `with 0.6 s pauses and 0.15 s kept it finds 4 pauses, 3.6 s (${await hint()})`);
ok((await page.locator(`[data-clip="${a.id}"] [data-testid=pause-mark]`).count()) === 4, 'the 4 pauses are marked on the clip');
const marks = await page.locator(`[data-clip="${a.id}"] [data-testid=pause-mark]`).evaluateAll((els) => els.map((e) => [parseFloat(e.style.left), parseFloat(e.style.width)]));
const clipBox = await page.locator(`[data-clip="${a.id}"]`).boundingBox();
const pxs = clipBox.width / 12;
ok(Math.abs(marks[1][0] / pxs - 5.15) < 0.05 && Math.abs(marks[1][1] / pxs - 1.2) < 0.05, `the second mark sits at 5.15 s for 1.2 s (${(marks[1][0] / pxs).toFixed(2)}, ${(marks[1][1] / pxs).toFixed(2)})`);
ok((await page.locator('.silence-go').textContent()) === 'Remove 4 pauses', 'the button offers to remove 4 pauses');
await setRange('Shortest pause', 1.2);
ok(/Found 1 pause, 1\.2 s/.test(await hint()) && (await page.locator('[data-testid=pause-mark]').count()) === 1, 'a 1.2 s shortest pause leaves only the long one');
await setRange('Shortest pause', 0.2);
await setRange('Keep around speech', 0);
ok(/Found 5 pauses/.test(await hint()), 'with 0.2 s and nothing kept, the short 0.3 s gap counts too');
await setRange('Shortest pause', 3);
ok(/No pauses this long/.test(await hint()) && (await page.locator('.silence-go').isDisabled()), 'with 3 s nothing is found and the button is off');
await setRange('Shortest pause', 0.6);
await setRange('Keep around speech', 0.15);

// Cut them.
await page.click('.silence-go');
await page.waitForTimeout(300);
p = await P();
const pieces = p.clips.filter((c) => c.kind === 'audio' && c.id !== bId).sort((x, y) => x.start - y.start);
const tot = pieces.reduce((n, c) => n + c.duration, 0);
ok(pieces.length === 3, `the clip is now 3 pieces (${pieces.length})`);
ok(Math.abs(tot - 8.4) < 0.05, `8.4 s of it is left (${tot.toFixed(2)})`);
ok(pieces.every((c, i) => i === 0 ? Math.abs(c.start) < 1e-6 : Math.abs(c.start - (pieces[i - 1].start + pieces[i - 1].duration)) < 1e-6), 'the pieces sit end to end with no gaps');
ok(Math.abs(pieces[0].inPoint - 0.85) < 0.03 && Math.abs(pieces[1].inPoint - 6.35) < 0.03 && Math.abs(pieces[2].inPoint - 8.85) < 0.03, `each piece starts just before speech (${pieces.map((c) => c.inPoint.toFixed(2)).join(', ')} s)`);
const b = p.clips.find((c) => c.id === bId);
ok(Math.abs(b.start - (13 - 3.6)) < 0.05, `the next clip on the track moved up by 3.6 s (${b.start.toFixed(2)})`);
ok(/Removed 4 pauses \(3\.6 s\)/.test((await page.locator('.toast').allTextContents()).join(' ')), 'a note says what was removed');
const sel = await page.evaluate(() => window.__clipora.editor.get().selection);
ok(sel.length === 1 && sel[0] === pieces[0].id, 'the first piece is selected');
ok(/No pauses this long/.test(await hint()), 'and it has no pauses left');
// The cut sound plays with no long quiet: about 14% quiet (the 0.15 s kept around speech and the short 0.3 s gap), down from 40%.
const quiet = await page.evaluate(async (ids) => {
  const buf = await window.__clipora.mix(0, 8.4, ids);
  const d = buf.getChannelData(0);
  const step = Math.round(buf.sampleRate * 0.02);
  let q = 0;
  let n = 0;
  for (let i = 0; i + step <= d.length; i += step) {
    let s = 0;
    for (let j = i; j < i + step; j++) s += d[j] * d[j];
    if (Math.sqrt(s / step) < 0.02) q++;
    n++;
  }
  return q / n;
}, pieces.map((c) => c.id));
ok(quiet < 0.17, `the cut sound has only the kept quiet left (${(quiet * 100).toFixed(0)}% of it)`);
await page.keyboard.press('Control+z');
await page.waitForTimeout(300);
p = await P();
const back = p.clips.filter((c) => c.kind === 'audio');
ok(back.length === 2 && back.some((c) => c.id === a.id && Math.abs(c.duration - 12) < 1e-6) && Math.abs(back.find((c) => c.id === bId).start - 13) < 1e-6, 'one undo puts the whole clip and the next clip back');

// Muted sound: the panel points to the sound clip.
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  pr.clips.find((c) => c.id === id).muted = true;
  e.set({ project: pr, selection: [id], inspectorTab: 'audio' });
}, a.id);
await page.waitForTimeout(200);
const mh = await page.locator('[data-testid=silence-hint]').count() ? await hint() : '';
ok(/off or on its own track/.test(mh) || mh === '', 'a clip with its sound off has nothing to cut');
ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
await browser.close();
