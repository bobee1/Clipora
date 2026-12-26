// Step 11 check: audio tools — separate audio, sound on/off, voice changer, noise reduction,
// loudness, beat marks (by hand and found automatically), snapping to beats, and voice-over.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
const doExport = process.env.SKIP_EXPORT !== '1';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.grantPermissions(['microphone'], { origin: new globalThis.URL(URL).origin });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const near = (a, b, e = 0.02) => Math.abs(a - b) <= e;
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(250); };
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await page.waitForTimeout(200); };
const select = async (id) => { await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), id); await page.waitForTimeout(200); };
const tab = async (name) => { const t = page.locator(`.insp-tab:has-text("${name}")`); if (await t.count()) await t.first().click(); await page.waitForTimeout(150); };
/** Renders the mixed sound of some clips from `from` to `to`, then measures the part between a and b seconds into it. */
const measure = (ids, from, to, a, b, freqs = []) =>
  page.evaluate(async ({ ids, from, to, a, b, freqs }) => {
    const buf = await window.__clipora.mix(from, to, ids);
    if (!buf) return null;
    const sr = buf.sampleRate;
    const all = buf.getChannelData(0);
    const d = all.subarray(Math.round(a * sr), Math.round(b * sr));
    const res = {};
    for (const f of freqs) {
      const w = (2 * Math.PI * f) / sr;
      const k = 2 * Math.cos(w);
      let s1 = 0, s2 = 0;
      for (let i = 0; i < d.length; i++) { const s0 = d[i] + k * s1 - s2; s2 = s1; s1 = s0; }
      res[f] = Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2)) / d.length;
    }
    let rms = 0;
    for (let i = 0; i < d.length; i++) rms += d[i] * d[i];
    res.rms = Math.sqrt(rms / Math.max(1, d.length));
    return res;
  }, { ids, from, to, a, b, freqs });

/** A mono 16-bit WAV from a function of time. */
function wav(secs, fn, sr = 44100) {
  const n = Math.round(sr * secs);
  const w = Buffer.alloc(44 + n * 2);
  w.write('RIFF', 0); w.writeUInt32LE(36 + n * 2, 4); w.write('WAVE', 8); w.write('fmt ', 12);
  w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22); w.writeUInt32LE(sr, 24); w.writeUInt32LE(sr * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34);
  w.write('data', 36); w.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.max(-1, Math.min(1, fn(i / sr))) * 32767), 44 + i * 2);
  return w;
}
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
const sine = (f, t) => Math.sin(2 * Math.PI * f * t);
const CLICKS = [];
for (let t = 0.25; t < 4; t += 0.5) CLICKS.push(t);
const files = [
  { name: 'tone.wav', mimeType: 'audio/wav', buffer: wav(4, (t) => 0.5 * sine(440, t)) },
  { name: 'noisy.wav', mimeType: 'audio/wav', buffer: wav(4, (t) => 0.05 * rnd() + (t > 1.5 && t < 2.5 ? 0.3 * sine(440, t) : 0)) },
  { name: 'quiet.wav', mimeType: 'audio/wav', buffer: wav(3, (t) => 0.05 * sine(440, t)) },
  {
    name: 'clicks.wav',
    mimeType: 'audio/wav',
    buffer: wav(4, (t) => {
      let s = 0.01 * rnd();
      for (const c of CLICKS) if (t >= c && t < c + 0.15) s += 0.8 * Math.exp(-(t - c) / 0.03) * sine(70, t - c);
      return s;
    }),
  },
];

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const mainId = p.tracks.find((t) => t.kind === 'main').id;
const v1 = p.clips.filter((c) => c.trackId === mainId).sort((a, b) => a.start - b.start)[0];
const nClips = p.clips.length;

// ---------- separate audio ----------
const before = await measure([v1.id], 0, 2, 0.2, 1.8, [330]);
ok(before && before.rms > 0.01, `the first sample video has sound (${before?.rms.toFixed(3)})`);
await seek(1);
await page.click(`[data-clip="${v1.id}"]`);
await blur();
ok(await page.locator('button[aria-label="Separate audio"]').isEnabled(), 'Separate audio is ready for a video with sound');
await page.click('button[aria-label="Separate audio"]');
await page.waitForTimeout(300);
p = await P();
let v = p.clips.find((c) => c.id === v1.id);
let sep = p.clips.find((c) => c.kind === 'audio' && c.name === `${v1.name} (audio)`);
ok(!!sep && v.muted === true && p.clips.length === nClips + 1, 'the sound moves to a new audio clip and the video is muted');
ok(sep && near(sep.start, v1.start, 1e-6) && near(sep.duration, v1.duration, 1e-6) && near(sep.inPoint, v1.inPoint, 1e-6), 'the audio clip lines up with the video exactly');
const sepTrack = p.tracks.findIndex((t) => t.id === sep.trackId);
ok(sepTrack === p.tracks.findIndex((t) => t.id === mainId) + 1, 'it sits on the track right under the main track');
ok((await page.evaluate(() => window.__clipora.editor.get().selection))[0] === sep.id, 'the new audio clip is selected');
let e = await measure([v1.id], 0, 2, 0.2, 1.8);
let e2 = await measure([sep.id], 0, 2, 0.2, 1.8, [330]);
ok(e.rms < 1e-4 && near(e2.rms, before.rms, before.rms * 0.1), `the video is now silent and the separated clip plays the same sound (${e.rms.toFixed(4)}, ${e2.rms.toFixed(3)})`);
ok((await page.locator(`[data-clip="${v1.id}"] .clip-badge[aria-label="Sound off"]`).count()) === 1 && (await page.locator(`[data-clip="${v1.id}"] .clip-wave`).count()) === 0, 'the video shows a sound-off badge and no waveform');
ok(!(await page.locator('button[aria-label="Separate audio"]').isEnabled()), 'Separate audio is not offered again for the same video');
await undo();
p = await P();
ok(p.clips.length === nClips && !p.clips.find((c) => c.id === v1.id).muted, 'undo puts the sound back in one step');
// From the Audio tab this time.
await page.click(`[data-clip="${v1.id}"]`);
await tab('Audio');
await page.click('.sound-sep');
await page.waitForTimeout(300);
p = await P();
sep = p.clips.find((c) => c.kind === 'audio' && c.name === `${v1.name} (audio)`);
ok(!!sep && p.clips.find((c) => c.id === v1.id).muted, 'the Separate audio button in the Audio tab does the same');
await undo();

// ---------- sound switch ----------
await page.click(`[data-clip="${v1.id}"]`);
await tab('Audio');
await page.click('button[role="switch"][aria-label="Sound"]');
e = await measure([v1.id], 0, 2, 0.2, 1.8);
ok((await clip(v1.id)).muted === true && e.rms < 1e-4, 'turning Sound off mutes the clip');
ok((await page.locator('input[aria-label="Volume value"]').count()) === 0, 'and the volume controls step aside while it is off');
await page.click('button[role="switch"][aria-label="Sound"]');
e = await measure([v1.id], 0, 2, 0.2, 1.8);
ok(!(await clip(v1.id)).muted && e.rms > 0.01, 'turning it back on brings the sound back');

// ---------- import the test sounds ----------
await seek(0);
await page.click('.asset-tab:has-text("Audio")');
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await chooser.setFiles(files);
const ids = {};
for (const f of files) {
  const name = f.name.replace('.wav', '');
  const add = page.locator(`button[aria-label="Add ${name}"]`);
  await add.waitFor({ state: 'attached', timeout: 20000 });
  await seek(0);
  await add.click();
  await page.waitForTimeout(300);
  ids[name] = (await P()).clips.find((c) => c.kind === 'audio' && c.name === name)?.id;
}
ok(Object.values(ids).every(Boolean), 'four test sounds are on the timeline');

// ---------- voice changer ----------
let tone = await clip(ids.tone);
await select(tone.id);
await tab('Audio');
ok((await page.locator('.voice-tile').count()) === 13, 'the voice changer offers None and 12 voices');
await page.click('button[aria-label="Voice effect: Chipmunk"]');
await page.waitForTimeout(200);
tone = await clip(ids.tone);
const up = 440 * 1.6 ** 0.8;
e = await measure([tone.id], tone.start, tone.start + 3, 0.5, 2.5, [440, up]);
ok(tone.voice?.id === 'chipmunk' && e[up] > 4 * e[440], `Chipmunk raises the pitch (${up.toFixed(0)} Hz ${e[up].toFixed(3)} vs 440 Hz ${e[440].toFixed(3)})`);
ok(near(tone.duration, 4, 0.01), 'and the clip keeps its length');
ok((await page.locator(`[data-clip="${tone.id}"] .clip-speed:has-text("Chipmunk")`).count()) === 1, 'the clip shows which voice it uses');
ok((await page.locator('.voice-tile.on').count()) === 1 && (await page.locator('button[aria-label="Voice effect: Chipmunk"].on').count()) === 1, 'the chosen voice is highlighted');
const strength = page.locator('input[aria-label="Effect strength value"]');
await strength.click(); await strength.fill('0'); await strength.press('Enter');
await page.waitForTimeout(200);
e = await measure([tone.id], tone.start, tone.start + 3, 0.5, 2.5, [440, up]);
ok(e[440] > 4 * e[up], `at 0% strength the voice is back to normal pitch (440 Hz ${e[440].toFixed(3)})`);
await page.click('button[aria-label="Voice effect: Deep"]');
tone = await clip(ids.tone);
ok(tone.voice.id === 'deep' && tone.voice.amount === 0, 'picking another voice keeps the strength you set');
await strength.click(); await strength.fill('100'); await strength.press('Enter');
e = await measure([tone.id], tone.start, tone.start + 3, 0.5, 2.5, [440, 440 * 0.72]);
ok(e[440 * 0.72] > 4 * e[440], `Deep lowers the pitch (${(440 * 0.72).toFixed(0)} Hz ${e[440 * 0.72].toFixed(3)} vs 440 Hz ${e[440].toFixed(3)})`);
await page.click('button[aria-label="Voice effect: Echo"]');
tone = await clip(ids.tone);
const dry = await measure([tone.id], tone.start, tone.start + 5.5, 0.5, 3.5);
const tail = await measure([tone.id], tone.start, tone.start + 5.5, 4.2, 5.2);
ok(tail.rms > 0.02 && tail.rms < dry.rms, `Echo rings on after the clip ends (${tail.rms.toFixed(3)} after, ${dry.rms.toFixed(3)} during)`);
await page.click('button[aria-label="Voice effect: Robot"]');
e = await measure([tone.id], tone.start, tone.start + 3, 0.5, 2.5);
ok(e.rms > 0.02, `Robot still plays (${e.rms.toFixed(3)})`);
for (const name of ['Monster', 'Megaphone', 'Phone call', 'Old radio', 'Underwater', 'Vibrato', 'Tremolo', 'Big hall']) {
  await page.click(`button[aria-label="Voice effect: ${name}"]`);
  e = await measure([tone.id], tone.start, tone.start + 3, 0.5, 2.5);
  if (!(e.rms > 0.005)) ok(false, `${name} makes sound (${e.rms})`);
}
ok(true, 'every other voice renders without going silent');
await page.click('button[aria-label="Voice effect: None"]');
tone = await clip(ids.tone);
ok(!tone.voice && (await page.locator(`[data-clip="${tone.id}"] .clip-speed`).count()) === 0, 'None takes the voice off');

// ---------- noise reduction ----------
let noisy = await clip(ids.noisy);
await select(noisy.id);
await tab('Audio');
const n0 = await measure([noisy.id], noisy.start, noisy.start + 4, 0.2, 1.3);
const s0 = await measure([noisy.id], noisy.start, noisy.start + 4, 1.6, 2.4, [440]);
await page.click('button[role="switch"][aria-label="Reduce noise"]');
await page.waitForTimeout(200);
noisy = await clip(ids.noisy);
const n1 = await measure([noisy.id], noisy.start, noisy.start + 4, 0.2, 1.3);
const s1 = await measure([noisy.id], noisy.start, noisy.start + 4, 1.6, 2.4, [440]);
ok(noisy.denoise === 0.6 && n1.rms < n0.rms / 3, `Reduce noise cuts the hiss (${n0.rms.toFixed(4)} to ${n1.rms.toFixed(4)})`);
ok(s1[440] > 0.7 * s0[440], `and keeps the tone (${s0[440].toFixed(3)} to ${s1[440].toFixed(3)})`);
const nr = page.locator('input[aria-label="Noise reduction value"]');
await nr.click(); await nr.fill('100'); await nr.press('Enter');
const n2 = await measure([noisy.id], noisy.start, noisy.start + 4, 0.2, 1.3);
ok((await clip(ids.noisy)).denoise === 1 && n2.rms <= n1.rms, `a stronger setting removes more (${n2.rms.toFixed(4)})`);

// ---------- loudness ----------
let quiet = await clip(ids.quiet);
await select(quiet.id);
await tab('Audio');
const q0 = await measure([quiet.id], quiet.start, quiet.start + 3, 0.5, 2.5);
await page.click('button[role="switch"][aria-label="Normalize loudness"]');
const q1 = await measure([quiet.id], quiet.start, quiet.start + 3, 0.5, 2.5);
ok((await clip(ids.quiet)).normalize === true && near(q1.rms, 0.158, 0.03), `Normalize loudness lifts a quiet clip to a standard level (${q0.rms.toFixed(3)} to ${q1.rms.toFixed(3)})`);
await select(tone.id);
await tab('Audio');
await page.click('button[role="switch"][aria-label="Normalize loudness"]');
const l1 = await measure([tone.id], tone.start, tone.start + 3, 0.5, 2.5);
ok(near(l1.rms, 0.158, 0.03), `and brings a loud one down to the same level (${l1.rms.toFixed(3)})`);
await page.click('button[role="switch"][aria-label="Normalize loudness"]');

// ---------- beats ----------
let clicks = await clip(ids.clicks);
await select(clicks.id);
await tab('Audio');
await page.click('.beat-auto button:has-text("Main beats")');
await page.waitForTimeout(300);
clicks = await clip(ids.clicks);
let bt = (clicks.beats ?? []).map((s) => s - clicks.inPoint);
const misses = bt.filter((s) => !CLICKS.some((c) => Math.abs(c - s) < 0.06));
ok(clicks.autoBeats === 1 && bt.length >= 6 && misses.length === 0, `Main beats finds the drum hits (${bt.length} found: ${bt.map((x) => x.toFixed(2)).join(' ')})`);
ok((await page.locator(`[data-clip="${clicks.id}"] .beat-mark`).count()) === bt.length, 'each beat shows as a dot on the clip');
ok((await page.locator('[data-testid="beat-count"]').textContent()).includes(`${bt.length} beat`), 'the panel counts them');
await page.click('.beat-auto button:has-text("All beats")');
await page.waitForTimeout(300);
const all = (await clip(ids.clicks)).beats ?? [];
ok((await clip(ids.clicks)).autoBeats === 2 && all.length >= bt.length, `All beats finds at least as many (${all.length})`);
await page.click('.beat-auto button:has-text("Off")');
clicks = await clip(ids.clicks);
ok(!clicks.beats?.length && !clicks.autoBeats && (await page.locator(`[data-clip="${clicks.id}"] .beat-mark`).count()) === 0, 'Off clears them');

const B = clicks.start + 1.1;
await seek(B);
await blur();
await page.keyboard.press('m');
await page.waitForTimeout(200);
clicks = await clip(ids.clicks);
ok(clicks.beats?.length === 1 && near(clicks.beats[0], clicks.inPoint + 1.1, 0.01), 'M marks a beat at the playhead');
ok((await page.locator('.beat-row .btn:has-text("Remove beat")').count()) === 1, 'the panel offers to remove the beat under the playhead');
await blur();
await page.keyboard.press('m');
await page.waitForTimeout(200);
ok(!(await clip(ids.clicks)).beats?.length, 'M again on the same spot takes it away');
await page.click('button[aria-label="Mark beat"]');
await page.waitForTimeout(200);
clicks = await clip(ids.clicks);
ok(clicks.beats?.length === 1 && near(clicks.beats[0], clicks.inPoint + 1.1, 0.01), 'the Mark beat button on the toolbar adds one too');
await page.click('.beat-row .btn:has-text("Remove beat")');
await page.click('.beat-row .btn:has-text("Add beat")');
ok((await clip(ids.clicks)).beats?.length === 1, 'Add beat and Remove beat in the panel work');

// Snap a title to the beat.
await seek(12);
p = await P();
const title = p.clips.find((c) => c.kind === 'text');
const zoom = await page.evaluate(() => window.__clipora.editor.get().zoom);
const tb = await page.locator(`[data-clip="${title.id}"]`).boundingBox();
const dx = (B + 0.04 - title.start) * zoom;
await page.mouse.move(tb.x + 10, tb.y + tb.height / 2);
await page.mouse.down();
await page.mouse.move(tb.x + 10 + dx / 2, tb.y + tb.height / 2, { steps: 6 });
await page.mouse.move(tb.x + 10 + dx, tb.y + tb.height / 2, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(200);
const moved = await clip(title.id);
ok(near(moved.start, B, 0.002), `dragging a clip near a beat snaps it onto the beat (${moved.start.toFixed(3)} vs ${B.toFixed(3)})`);
await undo();

// Beats follow speed changes.
await select(clicks.id);
await tab('Speed');
const sp = page.locator('input[aria-label="Speed value"]');
await sp.click(); await sp.fill('2'); await sp.press('Enter');
await page.waitForTimeout(200);
const markX = await page.locator(`[data-clip="${clicks.id}"] .beat-mark`).first().evaluate((el) => parseFloat(el.style.left));
ok(near(markX, 0.55 * zoom, 1), `at 2x the beat dot moves to half the distance (${(markX / zoom).toFixed(2)}s into the clip)`);
await undo();

// ---------- voice-over ----------
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await seek(6);
await page.click('button[aria-label="Record voice-over"]');
await page.waitForSelector('[data-testid="voiceover"]');
ok((await page.locator('.vo-count').textContent()).trim() === '3', 'Record voice-over counts down from 3');
await blur();
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
ok((await page.locator('[data-testid="voiceover"]').count()) === 0 && (await P()).clips.length === nClips + 4, 'Esc during the countdown cancels with nothing added');
await seek(6);
await page.click('button[aria-label="Record voice-over"]');
await page.waitForSelector('.vo-dot.on', { timeout: 8000 });
const recFrom = Date.now();
ok(await page.evaluate(() => window.__clipora.editor.get().playing), 'after the countdown it records while the project plays');
let level = 0;
for (let i = 0; i < 25; i++) {
  level = Math.max(level, await page.locator('.vo-meter span').evaluate((el) => parseFloat(el.style.width) || 0));
  await page.waitForTimeout(100);
}
ok(level > 0, `the level meter moves (${level}%)`);
const recFor = (Date.now() - recFrom) / 1000;
await page.click('[data-testid="voiceover"] .btn.primary');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.some((c) => c.name?.startsWith('Voice-over')), null, { timeout: 20000 });
await page.waitForTimeout(400);
p = await P();
const vo = p.clips.find((c) => c.name?.startsWith('Voice-over'));
// The take is as long as the time between the red dot and Stop (Firefox's test browser is slow, so that varies)
ok(vo.kind === 'audio' && near(vo.start, 6, 0.05) && vo.duration > 1.5 && Math.abs(vo.duration - recFor) < 1, `the recording lands on the timeline where recording began (${vo.start.toFixed(2)}s, ${vo.duration.toFixed(2)}s long, recorded for ${recFor.toFixed(2)} s)`);
e = await measure([vo.id], vo.start, vo.start + vo.duration, 0.2, vo.duration - 0.1);
ok(e.rms > 0.001, `and it has the microphone's sound (${e.rms.toFixed(4)})`);
ok((await page.locator('[data-testid="voiceover"]').count()) === 0 && !(await page.evaluate(() => window.__clipora.player.outputMuted)), 'the panel closes and the project sound is back on');
await page.screenshot({ path: out + 'audio.png' });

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
  ok(near(got, dur, 0.15), `the export with all the audio tools on is as long as the timeline (${got.toFixed(2)}s vs ${dur.toFixed(2)}s)`);
  await page.click('.modal button[aria-label="Close"]');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
