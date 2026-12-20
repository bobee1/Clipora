// Step 88 check: previewing a file and marking the part to add. The numbered 12-second video opens in the preview
// from its media card; the arrow keys step through it, I and O mark 2 s to 6.5 s, and Enter, the + button and a drag
// then add just that part (the export shows frame 60 at the new clip's start). Marks cross the way editors do, Alt+X
// clears them, a sound previews with its loudness and takes marks too, and the marks stay after a reload. Keys in
// the preview don't reach the editor's own shortcuts.
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const here = fileURLToPath(new globalThis.URL('.', import.meta.url));

function wav(secs, fn, sr = 44100) {
  const n = Math.round(sr * secs);
  const w = Buffer.alloc(44 + n * 2);
  w.write('RIFF', 0); w.writeUInt32LE(36 + n * 2, 4); w.write('WAVE', 8); w.write('fmt ', 12);
  w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22); w.writeUInt32LE(sr, 24); w.writeUInt32LE(sr * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34);
  w.write('data', 36); w.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.max(-1, Math.min(1, fn(i / sr))) * 32767), 44 + i * 2);
  return w;
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const V = page.locator('.source-viewer');
const marksText = () => V.locator('[data-testid=viewer-marks]').innerText();
const vt = () => V.locator('video, audio').evaluate((v) => v.currentTime);
const press = async (k, n = 1) => { for (let i = 0; i < n; i++) await page.keyboard.press(k); await wait(150); };
/** The frame number the export shows at t, read from the video's grey blocks. */
const frameNo = (t) => page.evaluate(async (t) => {
  const px = await window.__clipora.stillPixels(t, [[10.5 / 64, 18.5 / 36], [31.5 / 64, 18.5 / 36]], 640, 360);
  const v = (r) => (r * 219) / 255 + 16;
  return Math.round((v(px[1][0]) - 20) / 8) * 15 + Math.round((v(px[0][0]) - 20) / 14);
}, t);
const newClips = async (before) => (await P()).clips.filter((c) => !before.includes(c.id));
const ids = async () => (await P()).clips.map((c) => c.id);
const dragData = (sel) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el) return null;
  const dt = new DataTransfer();
  el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
  el.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
  return JSON.parse(dt.getData('application/x-clipora') || 'null');
}, sel);

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await page.click('.asset-tab:has-text("Media")');
let [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles([{ name: 'framecode.mp4', mimeType: 'video/mp4', buffer: fs.readFileSync(here + 'fixtures/framecode.mp4') }]);
await page.locator('button[aria-label="Add framecode to the timeline"]').waitFor({ state: 'attached', timeout: 30000 });
await idle();
await wait(600);

// 1. The preview opens from the media card.
ok((await page.locator('button[aria-label="Preview framecode"]').count()) === 1, 'a video card has a Preview button');
await page.locator('button[aria-label="Preview framecode"]').evaluate((b) => b.click());
await V.waitFor({ timeout: 5000 });
await page.waitForFunction(() => document.querySelector('.source-viewer video')?.readyState >= 2, null, { timeout: 10000 });
ok((await V.getAttribute('aria-label')) === 'Preview framecode' && (await marksText()).startsWith('No part marked'), 'the preview opens with no part marked');
const head0 = await page.evaluate(() => window.__clipora.getPlayhead());

// 2. Keys step through it and mark the part.
await press('Shift+ArrowRight', 2);
ok(Math.abs((await vt()) - 2) < 0.02, `Shift+Right moves a second at a time (${(await vt()).toFixed(3)})`);
await press('i');
ok((await marksText()) === 'Marked 2.00 s to 12.00 s (10.00 s)', `I marks the start (${await marksText()})`);
await press('Shift+ArrowRight', 4);
await press('ArrowRight', 15);
ok(Math.abs((await vt()) - 6.5) < 0.02, `Right steps a frame (${(await vt()).toFixed(3)})`);
await press('o');
ok((await marksText()) === 'Marked 2.00 s to 6.50 s (4.50 s)', `O marks the end (${await marksText()})`);
const part = await V.locator('[data-testid=viewer-part]').boundingBox();
const bar = await V.locator('[data-testid=viewer-bar]').boundingBox();
ok(part && Math.abs((part.x - bar.x) / bar.width - 2 / 12) < 0.02 && Math.abs(part.width / bar.width - 4.5 / 12) < 0.02, 'the marked part shows on the bar');
await press('Home');
ok(Math.abs((await vt()) - 2) < 0.02, 'Home goes to the in mark');
await press('End');
ok(Math.abs((await vt()) - 6.5) < 0.02, 'End goes to the out mark');

// 3. Play starts the part again from the in mark when past it.
await press(' ');
await wait(500);
const tPlay = await vt();
ok(tPlay >= 2 && tPlay < 3.5, `Space at the out mark plays the part from the in mark (${tPlay.toFixed(2)})`);
await press(' ');
ok(await V.locator('video').evaluate((v) => v.paused), 'Space again pauses');
ok((await page.evaluate(() => window.__clipora.getPlayhead())) === head0 && (await P()).clips.length === 0, "the preview's keys don't reach the editor");
await V.locator('[data-testid=viewer-bar]').click({ position: { x: bar.width * 0.25, y: 20 } });
await wait(300);
ok(Math.abs((await vt()) - 3) < 0.1, `clicking the bar seeks (${(await vt()).toFixed(2)})`);

// 4. Enter adds just the part; the + button and dragging do the same.
let before = await ids();
await press('Enter');
await wait(500);
let [c1] = await newClips(before);
ok(c1 && Math.abs(c1.inPoint - 2) < 1e-6 && Math.abs(c1.duration - 4.5) < 1e-6, `Enter adds the marked 4.5 s, from 2 s in the file (${c1?.inPoint}, ${c1?.duration})`);
const f0 = await frameNo(c1.start + 0.01);
ok(Math.abs(f0 - 60) <= 1, `the export shows frame 60 at its start (${f0})`);
await press('Escape');
ok((await V.count()) === 0, 'Escape closes the preview');
ok((await page.locator('[data-testid=marked-badge]').innerText()).includes('marked'), `the card shows the marked length (${await page.locator('[data-testid=marked-badge]').innerText()})`);
before = await ids();
await page.locator('button[aria-label="Add framecode to the timeline"]').evaluate((b) => b.click());
await wait(500);
const [c2] = await newClips(before);
ok(c2 && Math.abs(c2.inPoint - 2) < 1e-6 && Math.abs(c2.duration - 4.5) < 1e-6, 'the + button adds the marked part');
const d1 = await dragData('.media-card[title^="framecode"]');
ok(d1 && d1.inPoint === 2 && Math.abs(d1.duration - 4.5) < 1e-6, `dragging the card carries the marked part (${JSON.stringify(d1)})`);

// 5. Crossing marks and clearing.
await page.locator('button[aria-label="Preview framecode"]').evaluate((b) => b.click());
await V.waitFor({ timeout: 5000 });
const d2 = await dragData('.source-viewer .viewer-stage');
ok(d2 && d2.inPoint === 2, 'the preview picture can be dragged to the timeline too');
await V.focus();
await press('Home');
await press('Home');
await press('Shift+ArrowRight', 8);
await press('i');
ok((await marksText()) === 'Marked 8.00 s to 12.00 s (4.00 s)', `an in mark past the out mark drops the out mark (${await marksText()})`);
await press('Home');
await press('Shift+ArrowRight', 3);
await press('o');
ok((await marksText()) === 'Marked 0.00 s to 3.00 s (3.00 s)', `an out mark before the in mark drops the in mark (${await marksText()})`);
await press('Alt+x');
ok((await marksText()).startsWith('No part marked') && (await page.locator('.media-card [data-testid=marked-badge]').count()) === 0, 'Alt+X clears the marks');
before = await ids();
await V.locator('.viewer-add').click();
await wait(500);
const [c3] = await newClips(before);
ok(c3 && c3.inPoint === 0 && Math.abs(c3.duration - 12) < 0.05, 'with no marks the whole file is added');
await V.locator('button:has-text("Mark in")').click();
await press('Shift+ArrowRight', 1);
await V.locator('button[aria-label="Close the preview"]').click();
ok((await V.count()) === 0, 'the close button closes it');

// 6. Sounds.
await page.click('.asset-tab:has-text("Audio")');
[fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles([{ name: 'tone.wav', mimeType: 'audio/wav', buffer: wav(10, (t) => 0.4 * Math.sin(2 * Math.PI * 440 * t)) }]);
await page.locator('button[aria-label="Add tone"]').waitFor({ state: 'attached', timeout: 20000 });
await idle();
await page.locator('button[aria-label="Preview tone"]').click();
await V.waitFor({ timeout: 5000 });
await page.waitForFunction(() => document.querySelector('.source-viewer audio')?.readyState >= 1, null, { timeout: 10000 });
ok((await V.locator('canvas.viewer-peaks').count()) === 1, 'a sound previews with its loudness');
await press('Shift+ArrowRight', 1);
await press('i');
await press('Shift+ArrowRight', 3);
await press('o');
ok((await marksText()) === 'Marked 1.00 s to 4.00 s (3.00 s)', `a sound takes marks (${await marksText()})`);
before = await ids();
await press('Enter');
await wait(500);
const [a1] = await newClips(before);
ok(a1 && a1.kind === 'audio' && Math.abs(a1.inPoint - 1) < 1e-6 && Math.abs(a1.duration - 3) < 1e-6, 'and adds just that part');
await press('Escape');
ok((await page.locator('.audio-row [data-testid=marked-badge]').innerText()).includes('marked'), 'the sound row shows its marked length');

// 7. Photos have no preview; marks stay after a reload.
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.locator('.project-card').first().click();
await page.waitForFunction((pid) => window.__clipora.editor.get().project.id === pid, pid, { timeout: 20000 });
await idle();
await wait(600);
await page.click('.asset-tab:has-text("Audio")');
await wait(300);
ok((await page.locator('.audio-row [data-testid=marked-badge]').count()) === 1, 'the marks are kept after a reload');
await page.locator('button[aria-label="Preview tone"]').click();
await V.waitFor({ timeout: 5000 });
ok((await marksText()) === 'Marked 1.00 s to 4.00 s (3.00 s)', 'and show again in the preview');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
