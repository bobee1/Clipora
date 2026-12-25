// Step 74 check: the volume line. An audio clip shows a white line across its waveform at its volume (0 dB about
// three quarters up). Once the clip is selected, dragging the line sets the volume in decibels, with a tip that names
// it, snapping to 100% near 0 dB, down to silence at the bottom; the mixed sound follows and one undo puts it back.
// Arrow keys move it by 1 dB. Double-clicking the line adds volume keyframes; a key's dot drags up and down on its own,
// dragging the keyed line moves every key by the same decibels, and double-clicking a dot removes it. A locked track's
// line doesn't move, and a sample video with sound shows the line over its waveform.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });

function wav(secs, fn, sr = 44100) {
  const n = Math.round(sr * secs);
  const w = Buffer.alloc(44 + n * 2);
  w.write('RIFF', 0); w.writeUInt32LE(36 + n * 2, 4); w.write('WAVE', 8); w.write('fmt ', 12);
  w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22); w.writeUInt32LE(sr, 24); w.writeUInt32LE(sr * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34);
  w.write('data', 36); w.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.max(-1, Math.min(1, fn(i / sr))) * 32767), 44 + i * 2);
  return w;
}
const tone = wav(4, (t) => 0.4 * Math.sin(2 * Math.PI * 440 * t));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(300); };
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const rms = (id, a, b) => page.evaluate(async ([id, a, b]) => {
  const buf = await window.__clipora.mix(0, 4, [id]);
  if (!buf) return -1;
  const d = buf.getChannelData(0).subarray(Math.round(a * buf.sampleRate), Math.round(b * buf.sampleRate));
  let s = 0;
  for (let i = 0; i < d.length; i++) s += d[i] * d[i];
  return Math.sqrt(s / Math.max(1, d.length));
}, [id, a, b]);
// The same scale as volumeToLine in the core package.
const TOP = 20 * Math.log10(5);
const lineOf = (v) => (v <= 0 ? 0 : Math.max(0, Math.min(1, (20 * Math.log10(v) + 40) / (TOP + 40))));

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await page.click('.asset-tab:has-text("Audio")');
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: tone });
const add = page.locator('button[aria-label="Add tone"]');
await add.waitFor({ state: 'attached', timeout: 30000 });
await idle();
await wait(400);
await add.evaluate((b) => b.click());
await wait(800);
const au = (await P()).clips.find((c) => c.kind === 'audio');
ok(!!au, 'a tone is on the timeline');
const C = page.locator(`[data-clip="${au.id}"]`);
const L = C.locator('[data-testid=vol-line]');
const band = L.locator('.vol-band');
ok((await L.count()) === 1, 'the audio clip has a volume line');
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await wait(200);
ok((await band.evaluate((e) => getComputedStyle(e).pointerEvents)) === 'none', 'before the clip is picked, the line leaves the pointer to the clip');
const cb = await C.boundingBox();
await page.mouse.click(cb.x + 40, cb.y + 6);
await wait(300);
ok((await P()).clips && (await page.evaluate(() => window.__clipora.editor.get().selection))[0] === au.id, 'a click picks the clip');
ok((await band.evaluate((e) => getComputedStyle(e).pointerEvents)) === 'auto', 'then the line takes the pointer');
let box = await L.boundingBox();
let bb = await band.boundingBox();
const lineY = bb.y + bb.height / 2;
ok(Math.abs(lineY - (box.y + (1 - lineOf(1)) * box.height)) < 2, `at 100% the line sits about three quarters up (${((1 - (lineY - box.y) / box.height) * 100).toFixed(0)}%)`);
ok((await band.getAttribute('aria-valuenow')) === '100' && (await band.getAttribute('aria-valuetext')) === '0.0 dB · 100%', 'it says 0.0 dB, 100%');
const loud = await rms(au.id, 0.5, 3.5);
ok(loud > 0.2, `the tone plays (${loud.toFixed(3)})`);

// 1. Drag down to -6 dB.
// whole pixels, as a mouse gives (Firefox's and WebKit's test tools round them), and the volume such a pixel stands for
const yFor = (v) => Math.round(box.y + (1 - lineOf(v)) * box.height);
const volAt = (y) => Math.round(10 ** (((1 - (y - box.y) / box.height) * (TOP + 40) - 40) / 20) * 100) / 100;
const x = Math.round(box.x + 120);
await page.mouse.move(x, Math.round(lineY));
await page.mouse.down();
await page.mouse.move(x, Math.round((lineY + yFor(0.5)) / 2), { steps: 4 });
await page.mouse.move(x, yFor(0.5), { steps: 4 });
const tip = await C.locator('[data-testid=vol-tip]').innerText().catch(() => '');
await page.mouse.up();
await wait(300);
let c = await clip(au.id);
ok(Math.abs(c.volume.value - 0.5) <= 0.06 && Math.abs(c.volume.value - volAt(yFor(0.5))) <= 0.015, `dragging the line down sets the volume (${c.volume.value}, ${volAt(yFor(0.5))} for that pixel)`);
ok(/dB · \d+%/.test(tip) && /-[56]\.\d dB/.test(tip), `a tip names the level while dragging (${tip})`);
const half = await rms(au.id, 0.5, 3.5);
ok(Math.abs(half / loud - c.volume.value) < 0.03, `the sound follows (${(half / loud).toFixed(3)} of the level)`);
await undo();
ok((await clip(au.id)).volume.value === 1, 'one undo puts it back');

// 2. Near 0 dB it snaps to 100%; at the bottom it is silent.
await page.mouse.move(x, lineY);
await page.mouse.down();
await page.mouse.move(x, yFor(0.6), { steps: 3 });
await page.mouse.move(x, yFor(1.05), { steps: 3 }); // the pixel nearest +0.4 dB
await page.mouse.up();
await wait(200);
ok((await clip(au.id)).volume.value === 1, 'near 0 dB it lands on exactly 100%');
await page.mouse.move(x, lineY);
await page.mouse.down();
await page.mouse.move(x, box.y + box.height + 30, { steps: 5 });
await page.mouse.up();
await wait(300);
ok((await clip(au.id)).volume.value === 0 && (await band.getAttribute('aria-valuetext')) === 'Silent', 'at the bottom it is silent');
ok((await rms(au.id, 0.5, 3.5)) < 1e-4, 'and nothing is heard');
await undo();
ok((await clip(au.id))?.volume.value === 1, 'undo brings the sound back');

// 3. Arrow keys: 1 dB.
await band.focus();
await page.keyboard.press('ArrowUp');
await wait(200);
ok((await clip(au.id)).volume.value === 1.12, `ArrowUp adds 1 dB (${(await clip(au.id)).volume.value})`);
await page.keyboard.press('ArrowDown');
await wait(200);
ok((await clip(au.id)).volume.value === 1, 'ArrowDown takes it off');
await blur();

// 4. Keyframes on the line.
const fps = (await P()).fps;
const xAt = (t) => box.x + t * (box.width / au.duration);
await page.mouse.dblclick(xAt(1), lineY);
await wait(300);
c = await clip(au.id);
ok(c.volume.keys?.length === 1 && Math.abs(c.volume.keys[0].t - 1) <= 1.5 / fps, `double-clicking the line adds a volume keyframe there (${c.volume.keys?.map((k) => k.t.toFixed(2))})`);
await page.mouse.dblclick(xAt(3), lineY);
await wait(300);
c = await clip(au.id);
ok(c.volume.keys?.length === 2, 'and another one');
const dots = L.locator('.vol-key');
ok((await dots.count()) === 2, 'each key is a dot on the line');
const k3 = c.volume.keys[1].t;
const dot = L.locator(`[data-vol-key="${k3.toFixed(3)}"]`);
let db = await dot.boundingBox();
await page.mouse.move(db.x + db.width / 2, db.y + db.height / 2);
await page.mouse.down();
await page.mouse.move(db.x + db.width / 2, yFor(0.25), { steps: 5 });
await page.mouse.up();
await wait(300);
c = await clip(au.id);
ok(Math.abs(c.volume.keys[1].v - 0.25) <= 0.04 && Math.abs(c.volume.keys[1].v - volAt(yFor(0.25))) <= 0.015 && c.volume.keys[0].v === 1 && Math.abs(c.volume.keys[1].t - k3) < 1e-9, `a dot drags up and down on its own (${c.volume.keys.map((k) => k.v)})`);
const early = await rms(au.id, 0.2, 0.8), late = await rms(au.id, 3.2, 3.8);
ok(late < early * 0.35, `the sound gets quieter after it (${early.toFixed(3)} to ${late.toFixed(3)})`);
await page.screenshot({ path: out + 'vl1-keys.png', clip: await C.boundingBox() });
// Drag the keyed line itself: both keys move by the same decibels.
const ratio0 = c.volume.keys[0].v / c.volume.keys[1].v;
const yLine0 = box.y + (1 - lineOf(1)) * box.height;
await page.mouse.move(xAt(0.4), yLine0);
await page.mouse.down();
await page.mouse.move(xAt(0.4), yLine0 + 4, { steps: 4 });
await page.mouse.up();
await wait(300);
c = await clip(au.id);
const ratio1 = c.volume.keys[0].v / c.volume.keys[1].v;
ok(c.volume.keys[0].v < 1 && Math.abs(ratio1 - ratio0) / ratio0 < 0.06, `dragging the keyed line lowers every key together (${c.volume.keys.map((k) => k.v)})`);
await undo();
c = await clip(au.id);
ok(c.volume.keys[0].v === 1, 'undo puts both back');
db = await dot.boundingBox();
await page.mouse.dblclick(db.x + db.width / 2, db.y + db.height / 2);
await wait(300);
c = await clip(au.id);
ok(c.volume.keys?.length === 1, 'double-clicking a dot removes that key');

// 5. A locked track.
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  const c = p.clips.find((x) => x.id === id);
  c.volume = { value: 1 };
  p.tracks.find((t) => t.id === c.trackId).locked = true;
  e.set({ project: p, selection: [id] });
}, au.id);
await wait(300);
box = await L.boundingBox();
bb = await band.boundingBox();
await page.mouse.move(x, bb.y + bb.height / 2);
await page.mouse.down();
await page.mouse.move(x, bb.y + 30, { steps: 4 });
await page.mouse.up();
await wait(200);
ok((await clip(au.id)).volume.value === 1, 'on a locked track the line stays put');

// 6. A video with sound shows the line over its waveform.
await page.goto(URL);
await page.click('text=Open a sample project');
await idle();
await wait(800);
const pr = await P();
const mainId = pr.tracks.find((t) => t.kind === 'main').id;
const v1 = pr.clips.filter((c) => c.trackId === mainId && c.kind === 'video').sort((a, b) => a.start - b.start)[0];
const vl = page.locator(`[data-clip="${v1.id}"] [data-testid=vol-line]`);
ok((await vl.count()) === 1, 'a sample video with sound has the line');
const vb = await vl.boundingBox(), cvb = await page.locator(`[data-clip="${v1.id}"]`).boundingBox();
ok(vb.height < cvb.height * 0.45 && Math.abs(vb.y + vb.height - (cvb.y + cvb.height)) < 3, 'over the waveform along the bottom of the clip');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
