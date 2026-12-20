// Step 87 check: replace clip. A red photo with size keyframes is replaced from the clip menu by a 12-second video
// whose frames carry their own numbers: the part picker starts at 0 s, the frame can be dragged and moved with the
// keys, and after Replace the clip keeps its place, length and keyframes while the export shows frame 150 (5 s in)
// at its start. A sound clip lists only sounds; a shorter sound offers Slow it down or Shorten the clip, and a longer
// one a part to choose, with fades kept. Alt-dropping a file from the media onto a clip opens the part picker; the
// inspector's Replace still works. Undo and reload work.
import fs from 'fs';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const here = fileURLToPath(new globalThis.URL('.', import.meta.url));

function png(w, h, fn) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(fn(x, y), y * (w * 3 + 1) + 1 + x * 3);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function wav(secs, fn, sr = 44100) {
  const n = Math.round(sr * secs);
  const w = Buffer.alloc(44 + n * 2);
  w.write('RIFF', 0); w.writeUInt32LE(36 + n * 2, 4); w.write('WAVE', 8); w.write('fmt ', 12);
  w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22); w.writeUInt32LE(sr, 24); w.writeUInt32LE(sr * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34);
  w.write('data', 36); w.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.max(-1, Math.min(1, fn(i / sr))) * 32767), 44 + i * 2);
  return w;
}
const sine = (f, t) => Math.sin(2 * Math.PI * f * t);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(500); };
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const toastText = async () => (await page.locator('.toast').last().innerText().catch(() => '')).trim();
const D = page.locator('.replace-dialog');
const menuReplace = async (id) => {
  await page.click(`[data-clip="${id}"]`, { button: 'right', position: { x: 24, y: 14 } });
  await wait(200);
  await page.click('[role=menuitem]:has-text("Replace")');
  await D.waitFor({ timeout: 5000 });
};
/** The frame number the export shows at t, read from the video's grey blocks. */
const frameNo = (t) => page.evaluate(async (t) => {
  const px = await window.__clipora.stillPixels(t, [[10.5 / 64, 18.5 / 36], [31.5 / 64, 18.5 / 36]], 640, 360);
  const v = (r) => (r * 219) / 255 + 16;
  return Math.round((v(px[1][0]) - 20) / 8) * 15 + Math.round((v(px[0][0]) - 20) / 14);
}, t);
const red = async (t) => (await page.evaluate((t) => window.__clipora.stillPixels(t, [[0.5, 0.5]], 320, 180), t))[0];

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
// A red photo on the timeline and the numbered video in the media.
await page.click('.asset-tab:has-text("Media")');
let [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles([
  { name: 'red.png', mimeType: 'image/png', buffer: png(320, 180, () => [220, 30, 30]) },
  { name: 'framecode.mp4', mimeType: 'video/mp4', buffer: fs.readFileSync(here + 'fixtures/framecode.mp4') },
]);
for (const n of ['red', 'framecode']) await page.locator(`button[aria-label="Add ${n} to the timeline"]`).waitFor({ state: 'attached', timeout: 30000 });
await idle();
await wait(600);
await page.locator('button[aria-label="Add red to the timeline"]').evaluate((b) => b.click());
await wait(600);
let pic = (await P()).clips.find((c) => c.kind === 'image');
const LEN = pic.duration;
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  const c = p.clips.find((x) => x.id === id);
  c.transform.scale = { value: 1, keys: [{ t: 0, v: 1, ease: 'linear' }, { t: 1, v: 1.2, ease: 'linear' }] };
  e.set({ project: p });
}, pic.id);
await wait(300);
ok((await red(0.02))[0] > 180, `the photo shows red (${LEN} s long)`);

// 1. The clip menu opens Replace with the videos and photos only.
await menuReplace(pic.id);
ok((await D.locator('h3').innerText()) === 'Replace clip', 'the clip menu has Replace, which opens the dialog');
ok((await D.locator('.replace-item').count()) === 1 && (await D.locator('.replace-item[aria-label="Use framecode"]').count()) === 1, 'it lists the video, not the photo already in the clip');

// 2. The part picker.
await D.locator('.replace-item[aria-label="Use framecode"]').click();
await D.locator('[data-testid=replace-range]').waitFor({ timeout: 5000 });
const lead = await D.locator('.replace-lead').innerText();
ok(lead.includes("is 12.0 s long") && lead.includes(`plays ${LEN.toFixed(1)} s`), `a longer video opens the part picker (${lead})`);
ok((await D.locator('[data-testid=replace-part]').innerText()).startsWith('Uses 0.0 s to'), 'it starts at the beginning of the file');
const bar = await D.locator('[data-testid=replace-range]').boundingBox();
const win = await D.locator('.replace-window').boundingBox();
await page.mouse.move(win.x + win.width / 2, win.y + win.height / 2);
await page.mouse.down();
await page.mouse.move(bar.x + bar.width + 40, win.y + win.height / 2, { steps: 6 });
await page.mouse.up();
await wait(200);
const maxFrom = (12 - LEN).toFixed(1);
ok((await D.locator('[data-testid=replace-part]').innerText()).startsWith(`Uses ${maxFrom} s to 12.0 s`), `dragging the frame past the end stops at the end (${await D.locator('[data-testid=replace-part]').innerText()})`);
await D.locator('.replace-window').focus();
await page.keyboard.press('Home');
for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight');
await page.keyboard.press('ArrowRight');
await page.keyboard.press('ArrowLeft');
await wait(200);
ok((await D.locator('[data-testid=replace-part]').innerText()).startsWith('Uses 5.0 s to'), 'Home and the arrow keys move it, Shift by whole seconds');
await D.locator('.btn.primary:has-text("Replace")').click();
await wait(800);
ok((await D.count()) === 0, 'Replace closes the dialog');
pic = await clip(pic.id);
ok(pic.kind === 'video' && pic.name === 'framecode' && Math.abs(pic.inPoint - 5) < 1e-6, `the clip is now the video from 5 s (${pic.kind}, ${pic.inPoint})`);
ok(pic.start === 0 && Math.abs(pic.duration - LEN) < 1e-6 && pic.speed === 1, 'it keeps its place, length and speed');
ok(pic.transform.scale.keys?.length === 2 && pic.transform.scale.keys[1].v === 1.2, 'and its keyframes');
ok((await toastText()).startsWith('Replaced with framecode'), `a note says so (${await toastText()})`);
await page.waitForFunction(() => document.querySelector('[data-clip] .clip-kf') !== null, null, { timeout: 5000 }).catch(() => {});
const f0 = await frameNo(0.01);
ok(Math.abs(f0 - 150) <= 1, `the export shows frame 150 at the clip's start (${f0})`);
await undo();
ok((await clip(pic.id)).kind === 'image' && (await red(0.02))[0] > 180, 'undo puts the photo back');
await page.keyboard.press('Control+Shift+z');
await wait(500);
ok((await clip(pic.id)).kind === 'video', 'redo replaces it again');

// 3. Sounds: a 4 s tone on the timeline, a 1 s and a 10 s sound to put in it.
await page.click('.asset-tab:has-text("Audio")');
[fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles([
  { name: 'tone.wav', mimeType: 'audio/wav', buffer: wav(4, (t) => 0.4 * sine(440, t)) },
  { name: 'blip.wav', mimeType: 'audio/wav', buffer: wav(1, (t) => 0.4 * sine(660, t)) },
  { name: 'long.wav', mimeType: 'audio/wav', buffer: wav(10, (t) => 0.4 * sine(880, t)) },
]);
for (const n of ['tone', 'blip', 'long']) await page.locator(`button[aria-label="Add ${n}"]`).waitFor({ state: 'attached', timeout: 20000 });
await idle();
await page.evaluate(() => window.__clipora.seek(0));
await page.locator('button[aria-label="Add tone"]').click();
await wait(500);
const tone = (await P()).clips.find((c) => c.kind === 'audio' && c.name === 'tone');
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  p.clips.find((x) => x.id === id).fadeIn = 0.5;
  e.set({ project: p });
}, tone.id);
await menuReplace(tone.id);
const names = await D.locator('.replace-item').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')).sort());
ok(JSON.stringify(names) === JSON.stringify(['Use blip', 'Use long']) && (await D.locator('h3').innerText()) === 'Replace sound', `a sound clip lists only the other sounds (${names})`);
await D.locator('.replace-item[aria-label="Use blip"]').click();
await D.locator('.replace-choice').first().waitFor({ timeout: 5000 });
ok((await D.locator('.replace-lead').innerText()).includes('shorter than the 4.0 s'), 'a shorter sound asks what to do');
ok((await D.locator('.replace-choice:has-text("Slow it down")').innerText()).includes('25% speed') && (await D.locator('.replace-choice:has-text("Shorten the clip")').innerText()).includes('1.0 s long'), 'Slow it down says 25% speed, Shorten says 1.0 s');
await D.locator('.replace-choice:has-text("Shorten the clip")').click();
await wait(500);
let t1 = await clip(tone.id);
ok(t1.mediaId !== tone.mediaId && Math.abs(t1.duration - 1) < 1e-3 && t1.speed === 1 && t1.fadeIn === 0.5, `Shorten makes the clip 1 s at full speed, keeping its fade (${t1.duration}, ${t1.speed}, ${t1.fadeIn})`);
await undo();
await menuReplace(tone.id);
await D.locator('.replace-item[aria-label="Use blip"]').click();
await D.locator('.replace-choice:has-text("Slow it down")').click();
await wait(500);
t1 = await clip(tone.id);
ok(Math.abs(t1.duration - 4) < 1e-6 && Math.abs(t1.speed - 0.25) < 1e-6, `Slow it down keeps 4 s at 25% speed (${t1.speed})`);
ok((await toastText()).includes('25% speed'), 'and the note says so');
await undo();
await menuReplace(tone.id);
await D.locator('.replace-item[aria-label="Use long"]').click();
await D.locator('.replace-window').waitFor({ timeout: 5000 });
ok((await D.locator('canvas.replace-peaks').count()) === 1, 'a longer sound shows its loudness along the part picker');
await D.locator('.replace-window').focus();
await page.keyboard.press('End');
await D.locator('.btn.primary:has-text("Replace")').click();
await wait(500);
t1 = await clip(tone.id);
ok(Math.abs(t1.inPoint - 6) < 1e-6 && Math.abs(t1.duration - 4) < 1e-6 && t1.fadeIn === 0.5, `the last 4 s of the long sound go in (${t1.inPoint})`);

// 4. Alt-drop from the media onto a clip.
await page.click('.asset-tab:has-text("Media")');
await wait(300);
const dropped = await page.evaluate((id) => {
  const card = document.querySelector('.media-card[title^="red"]');
  const target = document.querySelector(`[data-clip="${id}"]`);
  if (!card || !target) return 'missing';
  const dt = new DataTransfer();
  card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
  const r = target.getBoundingClientRect();
  const o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 30, clientY: r.top + r.height / 2, altKey: true };
  target.dispatchEvent(new DragEvent('dragover', o));
  target.dispatchEvent(new DragEvent('drop', o));
  return 'ok';
}, pic.id);
await wait(700);
ok(dropped === 'ok' && (await clip(pic.id)).mediaId !== pic.mediaId && (await clip(pic.id)).kind === 'image', 'Alt-dropping a photo on the video clip replaces it at once');
await undo();
const dropped2 = await page.evaluate((id) => {
  const card = document.querySelector('.media-card[title^="framecode"]');
  const target = document.querySelector(`[data-clip="${id}"]`);
  if (!card || !target) return 'missing';
  const dt = new DataTransfer();
  card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
  const r = target.getBoundingClientRect();
  const o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 30, clientY: r.top + r.height / 2, altKey: true };
  target.dispatchEvent(new DragEvent('dragover', o));
  target.dispatchEvent(new DragEvent('drop', o));
  return 'ok';
}, tone.id);
await wait(400);
ok(dropped2 === 'ok' && (await D.count()) === 0 && (await clip(tone.id)).kind === 'audio', 'a video dropped on a sound clip does nothing');
// Back to the photo, then Alt-drop the video: the part picker opens.
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
const dropped3 = await page.evaluate((id) => {
  const card = document.querySelector('.media-card[title^="framecode"]');
  const target = document.querySelector(`[data-clip="${id}"]`);
  const dt = new DataTransfer();
  card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
  const r = target.getBoundingClientRect();
  const o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 30, clientY: r.top + r.height / 2, altKey: true };
  target.dispatchEvent(new DragEvent('dragover', o));
  target.dispatchEvent(new DragEvent('drop', o));
  return 'ok';
}, pic.id);
await wait(500);
ok(dropped3 === 'ok' && (await D.locator('[data-testid=replace-range]').count()) === 1, 'Alt-dropping the video on a clip opens the part picker');
await D.locator('button:has-text("Back")').click();
await wait(200);
ok((await D.locator('.replace-grid').count()) === 1, 'Back returns to the list');
await page.keyboard.press('Escape');
await wait(200);
ok((await D.count()) === 0, 'Escape closes it');

// 5. The inspector's Replace still opens the dialog.
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'basic' }), pic.id);
await wait(400);
await page.locator('.insp-body .frame-tool[aria-label="Replace"]').click();
ok((await D.count()) === 1, "the inspector's Replace tool opens it too");
await page.keyboard.press('Escape');

// 6. Reload.
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.locator('.project-card').first().click();
await page.waitForFunction((pid) => window.__clipora.editor.get().project.id === pid, pid, { timeout: 20000 });
await idle();
await wait(600);
const after = await clip(pic.id);
ok(after.kind === 'video' && Math.abs(after.inPoint - 5) < 1e-6 && Math.abs((await clip(tone.id)).inPoint - 6) < 1e-6, 'both replacements are kept after a reload');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
