// Step 43 check: lyrics. Pasted lyrics are timed by tapping along as the song plays; they become captions whose
// words fill with colour as they're sung; a tap can be taken back, tapping can be cancelled; any captions with word
// times can switch the karaoke fill on and off.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });

// A 14 s "song": a chord that never stops, louder while each of three lines is sung.
const SR = 44100;
const LEN = 14;
const pcm = Buffer.alloc(44 + LEN * SR * 2);
pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + LEN * SR * 2, 4); pcm.write('WAVE', 8); pcm.write('fmt ', 12);
pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22); pcm.writeUInt32LE(SR, 24);
pcm.writeUInt32LE(SR * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(LEN * SR * 2, 40);
for (let i = 0; i < LEN * SR; i++) {
  const t = i / SR;
  const v = 0.15 * Math.sin(2 * Math.PI * 220 * t) + 0.1 * Math.sin(2 * Math.PI * 330 * t);
  pcm.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
}
const wavPath = out + 'song.wav';
fs.writeFileSync(wavPath, pcm);
const LYRICS = '[Verse]\nShine a little light\nOver the city tonight\n\n(x2)\nWe are almost home\n';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const toast = () => page.evaluate(() => document.querySelector('.toast')?.textContent ?? '');
const blur = () => page.evaluate(() => document.activeElement?.blur());
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(250); };
const playhead = () => page.evaluate(() => window.__clipora.getPlayhead());
const lyricClips = async () => (await P()).clips.filter((c) => c.caption).sort((a, b) => a.start - b.start);
/** Yellow pixels on the preview: the karaoke colour. */
const yellow = () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 215 && d[i + 1] > 180 && d[i + 2] < 130) n++;
  return n;
});
const tapAt = async (t) => {
  await page.waitForFunction((t) => window.__clipora.getPlayhead() >= t, t, { timeout: 30000 });
  await page.keyboard.press('Space');
  return playhead();
};

await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 20000 });
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(500);
await page.click('.asset-tab:has-text("Text")');
await page.click('.asset-nav button:has-text("Captions")');
ok(await page.locator('[data-testid=lyrics] textarea[aria-label="Lyrics"]').count() === 1, 'the Captions section has a Lyrics box');
ok(await page.locator('[data-testid=lyrics-tap]').isDisabled(), 'Tap along is off until there are lyrics');
await page.fill('[data-testid=lyrics] textarea', LYRICS);
ok((await page.locator('[data-testid=lyrics-tap]').textContent()).includes('3 lines'), 'it counts the sung lines, leaving out [Verse] and (x2)');
await page.click('[data-testid=lyrics-tap]');
await wait(300);
ok((await toast()).includes('Add the song first'), `with no sound in the project it asks for the song first ("${await toast()}")`);
ok(await page.locator('[data-testid=lyrics-tapper]').count() === 0, 'and doesn\'t start');

// Add the song and a plain background.
await page.click('.asset-tab:has-text("Audio")');
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await chooser.setFiles(wavPath);
const add = page.locator('button[aria-label="Add song"]');
await add.waitFor({ state: 'attached', timeout: 20000 });
await add.click();
await wait(400);
ok((await P()).clips.some((c) => c.kind === 'audio' && Math.abs(c.duration - 14) < 0.05), 'the 14 s song is on the timeline');
await page.click('.asset-tab:has-text("Text")');
await page.click('.asset-nav button:has-text("Captions")');
ok((await page.locator('[data-testid=lyrics] textarea').inputValue()) === LYRICS, 'the lyrics are kept while other panels are open');

// Cancel and undo tap.
await seek(0);
await page.click('[data-testid=lyrics-tap]');
await wait(300);
ok(await page.locator('[data-testid=lyrics-tapper]').count() === 1, 'Tap along opens the tapping bar');
ok((await page.locator('.lyrics-tapper .lt-next').textContent()) === 'Shine a little light', 'it shows the first line to tap');
ok(await page.evaluate(() => window.__clipora.editor.get().playing), 'and plays the song');
await page.screenshot({ path: out + 'l0-tapping.png' });
await tapAt(0.6);
await wait(100);
ok((await page.locator('.lyrics-tapper .lt-count').textContent()).includes('Line 2 of 3'), 'a tap moves on to line 2');
await page.keyboard.press('Backspace');
await wait(200);
ok((await page.locator('.lyrics-tapper .lt-count').textContent()).includes('Line 1 of 3'), 'Backspace takes the tap back');
await page.keyboard.press('Escape');
await wait(300);
ok(await page.locator('[data-testid=lyrics-tapper]').count() === 0 && !(await page.evaluate(() => window.__clipora.editor.get().playing)), 'Escape cancels and stops the song');
ok((await lyricClips()).length === 0, 'and adds nothing');

// Tap the three lines.
await seek(0);
await page.click('[data-testid=lyrics-tap]');
const t1 = await tapAt(1.0);
const t2 = await tapAt(4.5);
const t3 = await tapAt(8.0);
await wait(500);
ok(await page.locator('[data-testid=lyrics-tapper]').count() === 0, 'the bar closes after the last line is tapped');
ok(!(await page.evaluate(() => window.__clipora.editor.get().playing)), 'and the song stops');
const lines = await lyricClips();
ok(lines.length === 3 && lines.map((c) => c.text.content).join('|') === 'Shine a little light|Over the city tonight|We are almost home', 'the three lines become captions');
ok(Math.abs(lines[0].start - t1) < 0.05 && Math.abs(lines[1].start - t2) < 0.05 && Math.abs(lines[2].start - t3) < 0.05, `each starts at its tap (${[t1, t2, t3].map((x) => x.toFixed(2)).join(', ')})`);
ok(lines[0].start + lines[0].duration <= t2 && lines[0].start + lines[0].duration > t2 - 0.3, 'a line lasts until just before the next one');
ok(lines.every((c) => c.text.karaoke === true && c.text.highlight === '#ffd84a' && c.caption.words.length === c.text.content.split(' ').length), 'with karaoke fill on and a time for every word');
ok((await toast()).startsWith('Timed 3 lines'), `it says so ("${await toast()}")`);

// The fill grows through a line.
const L = lines[1];
const at = (f) => L.start + f * L.duration;
await blur();
await seek(L.start + 0.01);
const y0 = await yellow();
await seek(at(0.3));
const y1 = await yellow();
await seek(at(0.6));
const y2 = await yellow();
await seek(at(0.97));
const y3 = await yellow();
await page.screenshot({ path: out + 'l1-karaoke.png', clip: await page.locator('.player-frame').boundingBox() });
ok(y0 < 30, `as a line starts nothing is filled (${y0} yellow pixels)`);
ok(y1 > y0 + 50 && y2 > y1 + 50 && y3 > y2 + 50, `the fill grows as the line is sung (${y1}, ${y2}, ${y3})`);

// Karaoke off: only the word being sung is coloured.
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'captions' }), L.id);
await wait(300);
const sw = page.locator('button[role=switch][aria-label="Fill words as they\'re sung"]');
ok(await sw.count() === 1 && (await sw.getAttribute('aria-checked')) === 'true', 'the captions tab shows the fill switch, on');
await sw.click();
await wait(300);
ok((await lyricClips()).every((c) => !c.text.karaoke), 'turning it off reaches every line of the set');
const yOff = await yellow();
ok(yOff > 20 && yOff < y3 * 0.6, `then only the word being sung is coloured (${yOff} against ${y3})`);
await blur();
await page.keyboard.press('Control+z');
await wait(300);
ok((await lyricClips()).every((c) => c.text.karaoke), 'undo turns the fill back on');
await page.keyboard.press('Control+z');
await wait(300);
ok((await lyricClips()).length === 0, 'one more undo takes the lyrics away');
ok(await page.locator('[data-testid=lyrics] .btn:has-text("Hear the lyrics")').count() === 1, 'there is also a button to hear the lyrics with the speech model');
ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
