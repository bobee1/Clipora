// Step 10 check: speed (constant 0.1x to 100x), speed curves, and pitch.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
const doExport = process.env.SKIP_EXPORT !== '1';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const near = (a, b, e = 0.02) => Math.abs(a - b) <= e;
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(250); };
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const setNum = async (label, v) => {
  const box = page.locator(`input[aria-label="${label}"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await page.waitForTimeout(150);
};
const undo = async () => { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z'); await page.waitForTimeout(150); };
/** Where the clip's source is at timeline time t, as core computes it. */
const srcAt = (c, t) => {
  if (!c.speedCurve) return c.inPoint + (t - c.start) * c.speed;
  return null;
};
/** Energy of the mixed sound at a few frequencies, over a window. */
const tones = (ids, from, to, freqs) =>
  page.evaluate(async ({ ids, from, to, freqs }) => {
    const b = await window.__clipora.mix(from, to, ids);
    if (!b) return null;
    const d = b.getChannelData(0);
    const sr = b.sampleRate;
    const res = {};
    for (const f of freqs) {
      const w = (2 * Math.PI * f) / sr;
      const k = 2 * Math.cos(w);
      let s1 = 0, s2 = 0;
      for (let i = 0; i < d.length; i++) { const s0 = d[i] + k * s1 - s2; s2 = s1; s1 = s0; }
      res[f] = Math.sqrt(s1 * s1 + s2 * s2 - k * s1 * s2) / d.length;
    }
    let rms = 0;
    for (let i = 0; i < d.length; i++) rms += d[i] * d[i];
    res.rms = Math.sqrt(rms / d.length);
    return res;
  }, { ids, from, to, freqs });
const videoState = (id) => page.evaluate((id) => { const v = window.__clipora.player.videos.get(id); return v ? { t: v.currentTime, rate: v.playbackRate, paused: v.paused } : null; }, id);

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const mainId = p.tracks.find((t) => t.kind === 'main').id;
const mains = () => p.clips.filter((c) => c.trackId === mainId).sort((a, b) => a.start - b.start);
const v1 = mains()[0], v2 = mains()[1];
const L = v1.duration;

// ---------- Normal speed ----------
await page.click(`[data-clip="${v1.id}"]`);
await page.click('.insp-tab:has-text("Speed")');
ok(await page.locator('.speed-modes button[role="tab"]').count() === 3 && await page.locator('.speed-modes button.on:has-text("Normal")').count() === 1, 'the Speed tab opens on Normal, with Curve and Velocity tabs beside it');
const range = await page.locator('input[type="range"][aria-label="Speed"]').evaluate((e) => [2 ** +e.min, 2 ** +e.max]);
ok(near(range[0], 0.1, 0.001) && near(range[1], 100, 0.01), `the speed slider runs from 0.1x to 100x (${range.map((x) => x.toFixed(2)).join(' to ')})`);
await setNum('Speed value', 2);
let a = await clip(v1.id);
p = await P();
ok(a.speed === 2 && near(a.duration, L / 2), `typing 2 plays the clip twice as fast, so it takes half the time (${a.duration.toFixed(2)}s)`);
ok(near(mains()[1].start, L / 2, 0.01), 'the next clip moves up to close the gap');
ok((await page.locator(`[data-clip="${v1.id}"] .clip-speed`).textContent()).includes('2×'), 'the clip shows a 2× badge on the timeline');
ok((await page.locator('[data-testid="speed-length"]').textContent()).trim().length > 0, 'the panel shows the new length');
await seek(a.start + 1);
let vs = await videoState(v1.id);
ok(vs && near(vs.t, a.inPoint + 2, 0.06), `at 1s into the clip the preview shows 2s of the source (${vs?.t.toFixed(2)})`);
await setNum('Speed value', 100);
a = await clip(v1.id);
ok(a.speed === 100 && a.duration < 0.1, `100x is allowed (${a.duration.toFixed(3)}s long)`);
await setNum('Speed value', 0.1);
a = await clip(v1.id);
ok(near(a.speed, 0.1, 1e-6) && near(a.duration, L * 10, 0.05), `0.1x stretches it ten times (${a.duration.toFixed(1)}s)`);
await page.click('.speed-quick button:has-text("0.5×")');
a = await clip(v1.id);
ok(a.speed === 0.5 && near(a.duration, L * 2), 'the 0.5× quick button halves the speed');
await setNum('Duration', (L / 4).toFixed(2));
a = await clip(v1.id);
ok(near(a.speed, 4, 0.02) && near(a.duration, L / 4, 0.02), `typing a duration sets the speed to fit it (${a.speed.toFixed(2)}x)`);
await undo();
a = await clip(v1.id);
ok(a.speed === 0.5, 'undo takes the change back in one step');
await page.click('.speed-section h4:has-text("Speed") .reset');
a = await clip(v1.id);
ok(a.speed === 1 && near(a.duration, L) && (await page.locator(`[data-clip="${v1.id}"] .clip-speed`).count()) === 0, 'Reset goes back to 1x and the badge goes');

// ---------- pitch ----------
const sr = 44100, secs = 4, n = sr * secs;
const wav = Buffer.alloc(44 + n * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVE', 8); wav.write('fmt ', 12);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(sr, 24); wav.writeUInt32LE(sr * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / sr) * 0.5 * 32767), 44 + i * 2);
await seek(0);
await page.click('.asset-tab:has-text("Audio")');
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await chooser.setFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: wav });
const addTone = page.locator('button[aria-label="Add tone"]');
await addTone.waitFor({ state: 'attached', timeout: 20000 });
await addTone.click();
await page.waitForTimeout(400);
p = await P();
const tone = p.clips.find((c) => c.kind === 'audio' && c.name === 'tone');
ok(!!tone && near(tone.duration, secs, 0.05), 'a 440 Hz test tone is on the timeline');
await page.click(`[data-clip="${tone.id}"]`);
await page.click('.insp-tab:has-text("Speed")');
await setNum('Speed value', 2);
let tc = await clip(tone.id);
let e = await tones([tone.id], tc.start + 0.3, tc.start + 1.6, [440, 880]);
ok(near(tc.duration, 2, 0.02) && e[440] > 6 * e[880], `at 2x the tone keeps its pitch (440 Hz ${e[440].toFixed(3)}, 880 Hz ${e[880].toFixed(3)})`);
e = await tones([tone.id], tc.start + 2.05, tc.start + 2.6, [440]);
ok(e.rms < 0.01, 'and the sound stops where the clip ends');
await page.click('button[aria-label="Change audio pitch"]');
tc = await clip(tone.id);
e = await tones([tone.id], tc.start + 0.3, tc.start + 1.6, [440, 880]);
ok(tc.pitch === true && e[880] > 6 * e[440], `with Change audio pitch on, 2x plays an octave up (880 Hz ${e[880].toFixed(3)}, 440 Hz ${e[440].toFixed(3)})`);
await page.click('button[aria-label="Change audio pitch"]');
await setNum('Speed value', 0.5);
tc = await clip(tone.id);
e = await tones([tone.id], tc.start + 1, tc.start + 6, [220, 440]);
ok(!tc.pitch && near(tc.duration, 8, 0.02) && e[440] > 6 * e[220], `at 0.5x it keeps its pitch too (440 Hz ${e[440].toFixed(3)}, 220 Hz ${e[220].toFixed(3)})`);
await page.click('.speed-modes button:has-text("Curve")');
await page.click('button[aria-label="Speed curve: Bullet"]');
tc = await clip(tone.id);
const e1 = await tones([tone.id], tc.start + 0.05 * tc.duration, tc.start + 0.25 * tc.duration, [440, 880, 1320]);
const e2 = await tones([tone.id], tc.start + 0.46 * tc.duration, tc.start + 0.54 * tc.duration, [440, 88]);
ok(e1[440] > 5 * Math.max(e1[880], e1[1320]) && e2[440] > 5 * e2[88], `on a curve, fast and slow parts both keep the pitch (fast ${e1[440].toFixed(3)} vs ${e1[1320].toFixed(3)}, slow ${e2[440].toFixed(3)} vs ${e2[88].toFixed(3)})`);
await page.click('.speed-section .switch[aria-label="Change audio pitch"]');
await page.waitForTimeout(100);
const e3 = await tones([tone.id], tc.start + 0.05 * tc.duration, tc.start + 0.25 * tc.duration, [440, 1320]);
ok(e3[1320] > 5 * e3[440], `with pitch change on, the 3x start of the curve plays higher (1320 Hz ${e3[1320].toFixed(3)}, 440 Hz ${e3[440].toFixed(3)})`);
await page.click('.speed-section .switch[aria-label="Change audio pitch"]');
await page.click(`[data-clip="${tone.id}"]`);
await page.keyboard.press('Delete');
await page.waitForTimeout(200);

// ---------- curves ----------
p = await P();
await page.click(`[data-clip="${v1.id}"]`);
await page.click('.insp-tab:has-text("Speed")');
await page.click('.speed-modes button:has-text("Curve")');
ok(await page.locator('.curve-tile').count() === 8, 'the Curve tab shows None and seven curves');
ok(await page.locator('[data-testid="curve-editor"]').count() === 0, 'with no curve there is nothing to edit yet');
await page.click('button[aria-label="Speed curve: Montage"]');
a = await clip(v1.id);
ok(a.speedCurve?.id === 'montage' && a.speedCurve.points.length === 6, 'picking Montage puts the curve on the clip');
ok(a.duration < L * 0.9 && near(a.duration * a.speed, L, 0.01), `the clip still shows all of its source, in less time (${a.duration.toFixed(2)}s)`);
ok((await page.locator(`[data-clip="${v1.id}"] .clip-speed`).textContent()).includes('Montage'), 'the timeline badge names the curve');
ok(await page.locator('.curve-pt').count() === 6, 'the curve editor shows its six points');
await page.screenshot({ path: out + 's1-curve.png' });
// the source keeps running forward, faster where the curve is high
await seek(a.start + 0.25 * a.duration);
const t1 = (await videoState(v1.id)).t;
await seek(a.start + 0.5 * a.duration);
const t2 = (await videoState(v1.id)).t;
await page.waitForTimeout(100);
const atText = await page.locator('[data-testid="speed-at-playhead"]').textContent();
await seek(a.start + 0.75 * a.duration);
const t3 = (await videoState(v1.id)).t;
ok(t1 < t2 && t2 < t3 && near(t2, a.inPoint + L / 2, 0.08), `the preview follows the curve, with the middle of the clip at the middle of the source (${t1.toFixed(2)}, ${t2.toFixed(2)}, ${t3.toFixed(2)})`);
ok(/0\.5\d?×/.test(atText), `at the slow middle the panel reads ${atText}`);
// playing at a fast part plays the video faster
await seek(a.start + 0.08 * a.duration);
await page.evaluate(() => document.activeElement?.blur());
await page.keyboard.press('Space');
await page.waitForTimeout(300);
vs = await videoState(v1.id);
await page.keyboard.press('Space');
await page.waitForTimeout(150);
const want = parseFloat(await page.locator('[data-testid="speed-at-playhead"]').textContent());
ok(vs && !vs.paused && vs.rate > 1.3 && Math.abs(vs.rate - want) < 0.35, `while playing the fast part the video runs at ${vs?.rate.toFixed(2)}x, following the curve (${want}x where it stopped)`);
// drag a point
const before = (await clip(v1.id)).speedCurve.points[1].y;
const pt = await page.locator('[data-testid="curve-pt-1"]').boundingBox();
await page.mouse.move(pt.x + pt.width / 2, pt.y + pt.height / 2);
await page.mouse.down();
await page.mouse.move(pt.x + pt.width / 2, pt.y + pt.height / 2 - 18, { steps: 5 });
await page.mouse.up();
await page.waitForTimeout(150);
a = await clip(v1.id);
ok(a.speedCurve.points[1].y > before * 1.3 && a.speedCurve.id === 'montage', `dragging a point up speeds that part up (${before} → ${a.speedCurve.points[1].y})`);
ok(near(a.duration * a.speed, L, 0.01), 'and the clip still covers the same source');
await undo();
a = await clip(v1.id);
ok(a.speedCurve.points[1].y === before, 'one undo puts the point back');
await page.locator('[data-testid="curve-pt-2"]').focus();
const y2 = a.speedCurve.points[2].y;
await page.keyboard.press('ArrowUp');
await page.waitForTimeout(100);
a = await clip(v1.id);
ok(a.speedCurve.points[2].y > y2, 'the arrow keys move a focused point');
// add and delete a point at the playhead
await seek(a.start + 0.5 * a.duration);
await page.click('.curve-tools button:has-text("Add point")');
a = await clip(v1.id);
ok(a.speedCurve.points.length === 7 && a.speedCurve.points.some((q) => near(q.x, 0.5, 0.01)), 'Add point puts a point at the playhead');
await page.click('.curve-tools button:has-text("Delete point")');
a = await clip(v1.id);
ok(a.speedCurve.points.length === 6, 'Delete point takes it away again');
const box = await page.locator('[data-testid="curve-editor"]').boundingBox();
await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.9);
await page.waitForTimeout(150);
const ph = await page.evaluate(() => window.__clipora.getPlayhead());
ok(near((ph - a.start) / a.duration, 0.3, 0.04), 'clicking the graph moves the playhead to that part of the clip');
await page.click('.curve-head .reset');
a = await clip(v1.id);
ok(JSON.stringify(a.speedCurve.points) === JSON.stringify([{ x: 0, y: 1 }, { x: 0.18, y: 3 }, { x: 0.38, y: 0.5 }, { x: 0.62, y: 0.5 }, { x: 0.82, y: 3 }, { x: 1, y: 1 }]), 'Reset puts the preset back');
// Normal after a curve
await page.click('.speed-modes button:has-text("Normal")');
ok(await page.locator('.speed-section .kf-hint:has-text("speed curve")').count() === 1, 'the Normal tab says a speed here replaces the curve');
await page.click('.speed-modes button:has-text("Curve")');
// split keeps the timing
const before2 = await clip(v1.id);
await seek(before2.start + before2.duration * 0.4);
await page.keyboard.press('Control+b');
await page.waitForTimeout(250);
p = await P();
const halves = mains().filter((c) => c.mediaId === v1.mediaId).sort((x, y) => x.start - y.start);
ok(halves.length === 2 && halves.every((c) => c.speedCurve) && near(halves[0].duration + halves[1].duration, before2.duration, 0.01), 'splitting a curved clip keeps the curve on both halves and the same length');
const splitT = halves[1].start;
await seek(splitT - 0.1);
const ta = (await videoState(halves[0].id)).t;
await seek(splitT + 0.1);
const tb = (await videoState(halves[1].id)).t;
ok(tb > ta && tb - ta < 0.3, `the source runs on smoothly across the cut (${ta.toFixed(2)} → ${tb.toFixed(2)})`);
await undo();
a = await clip(v1.id);
ok(near(a.duration, before2.duration, 0.001), 'undo joins it back');
await page.click(`[data-clip="${v1.id}"]`);
await page.click('.insp-tab:has-text("Speed")');
await page.click('.speed-modes button:has-text("Curve")');
await page.click('button[aria-label="Speed curve: Hero"]');
a = await clip(v1.id);
ok(a.speedCurve.id === 'hero' && a.duration > L, 'Hero time slows the middle, so the clip gets longer');

if (doExport) {
  await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
  const dur = await page.evaluate(() => { const p = window.__clipora.editor.get().project; return Math.max(...p.clips.map((c) => c.start + c.duration)); });
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  const t0 = Date.now();
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 400000 });
  console.log('export', ((Date.now() - t0) / 1000).toFixed(1), 's:', await page.textContent('.modal .muted'));
  const got = await page.evaluate(async () => {
    const v = document.querySelector('.modal video');
    if (!isFinite(v.duration) || !v.duration) await new Promise((r) => v.addEventListener('loadedmetadata', r, { once: true }));
    return v.duration;
  });
  ok(near(got, dur, 0.15), `the export is as long as the edited timeline (${got.toFixed(2)}s vs ${dur.toFixed(2)}s)`);
  await page.click('.modal button[aria-label="Close"]');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
