// Step 32 check: auto ducking. Music set to duck goes quieter while another clip speaks, and comes back after.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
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

// Music: a steady 220 Hz tone. Voice: 880 Hz speech-like bursts at 1-3 s and 4.5-5.5 s, near silence between.
const voiceOn = (t) => (t >= 1 && t < 3) || (t >= 4.5 && t < 5.5);
const files = [
  { name: 'music.wav', mimeType: 'audio/wav', buffer: wav(10, (t) => 0.3 * sine(220, t)) },
  { name: 'voice.wav', mimeType: 'audio/wav', buffer: wav(6, (t) => 0.002 * rnd() + (voiceOn(t) ? 0.4 * (0.6 + 0.4 * sine(5, t)) * sine(880, t) : 0)) },
];

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
await page.click('.asset-tab:has-text("Audio")');
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await chooser.setFiles(files);
const ids = {};
for (const [name, at] of [['music', 0], ['voice', 2]]) {
  const add = page.locator(`button[aria-label="Add ${name}"]`);
  await add.waitFor({ state: 'attached', timeout: 20000 });
  await seek(at);
  await add.click();
  await page.waitForTimeout(300);
  ids[name] = (await P()).clips.find((c) => c.kind === 'audio' && c.name === name)?.id;
}
let music = await clip(ids.music);
let voice = await clip(ids.voice);
ok(!!music && !!voice && near(music.start, 0, 0.01) && near(voice.start, 2, 0.01), `music at 0 s and the voice at 2 s are on the timeline (${music?.start}, ${voice?.start})`);
// The voice speaks on the timeline at 3-5 s and 6.5-7.5 s.
const both = [ids.music, ids.voice];
const level = async (a, b, only = both) => (await measure(only, 0, 10, a, b, [220]))[220];
const plain = await level(3.4, 4.8);
ok(plain > 0.05 && near(await level(1, 2.5), plain, plain * 0.05), `without ducking the music is even all the way (${plain.toFixed(3)})`);

await select(ids.music);
await tab('Audio');
const sec = page.locator('[data-testid="duck-section"]');
ok(await sec.count() === 1, 'the Audio tab has an Auto ducking section');
ok(await page.locator('button[role="switch"][aria-label="Auto ducking"]').getAttribute('aria-checked') === 'false', 'it starts off');
ok(/Good for music under talking/.test(await page.locator('[data-testid="duck-hint"]').textContent()), 'a line says what it does');
await page.click('button[role="switch"][aria-label="Auto ducking"]');
await page.waitForTimeout(300);
music = await clip(ids.music);
ok(music.duck?.db === 12, 'turning it on lowers by 12 dB to start');
ok(await page.locator('input[aria-label="Ducking amount value"]').inputValue() === '12', 'the Lower by box shows 12');
ok(/Listening to \d+ other clips? with sound/.test(await page.locator('[data-testid="duck-hint"]').textContent()), `the line says what it listens to (${await page.locator('[data-testid="duck-hint"]').textContent()})`);

let before = await level(1, 2.5);
let during = await level(3.4, 4.8);
let gap = await level(5.75, 6.25);
let during2 = await level(6.6, 7.4);
let after = await level(8.4, 9.8);
const r = (x) => (x / plain).toFixed(2);
ok(near(before / plain, 1, 0.03), `before the voice the music plays as it was (${r(before)})`);
ok(near(during / plain, 0.251, 0.03), `while the voice speaks the music is 12 dB down, about a quarter (${r(during)})`);
ok(gap / plain > 0.85, `in the long pause between sentences it comes back up (${r(gap)})`);
ok(near(during2 / plain, 0.251, 0.03), `and goes down again for the second sentence (${r(during2)})`);
ok(near(after / plain, 1, 0.03), `after the voice ends it is back to full (${r(after)})`);
const lead = await level(2.9, 2.98);
ok(lead / plain < 0.95 && lead / plain > 0.3, `it starts easing down just before the voice (${r(lead)})`);
const tail = await level(5.1, 5.2);
ok(tail / plain < 0.95 && tail / plain > 0.3, `and eases back up just after it (${r(tail)})`);
const v = await measure(both, 0, 10, 3.4, 4.8, [880]);
const vAlone = await measure([ids.voice], 0, 10, 3.4, 4.8, [880]);
ok(near(v[880], vAlone[880], vAlone[880] * 0.05), 'the voice itself is not changed');
await page.screenshot({ path: out + 'duck1-on.png' });

// The timeline shows it.
const line = page.locator(`[data-clip="${ids.music}"] [data-testid="duck-line"]`);
ok(await line.count() === 1, 'the music clip shows a ducking line over its waveform');
ok(await page.locator(`[data-clip="${ids.voice}"] [data-testid="duck-line"]`).count() === 0, 'the voice clip has none');

// Lower by.
const amt = page.locator('input[aria-label="Ducking amount value"]');
await amt.fill('24');
await amt.press('Enter');
await page.waitForTimeout(250);
ok((await clip(ids.music)).duck.db === 24, 'typing 24 sets 24 dB');
during = await level(3.4, 4.8);
ok(near(during / plain, 0.063, 0.02), `the music drops further, to about a sixteenth (${r(during)})`);
await amt.fill('99');
await amt.press('Enter');
await page.waitForTimeout(250);
ok((await clip(ids.music)).duck.db === 30, 'values past 30 dB stop at 30');
await undo();
await undo();
ok((await clip(ids.music)).duck.db === 12, 'undo goes back to 12 dB');

// What it listens to.
await select(ids.voice);
await tab('Audio');
await page.click('button[role="switch"][aria-label="Sound"]');
await page.waitForTimeout(250);
during = await level(3.4, 4.8);
ok(near(during / plain, 1, 0.03), `with the voice muted the music isn't turned down (${r(during)})`);
await undo();
await page.click('button[role="switch"][aria-label="Auto ducking"]');
await page.waitForTimeout(250);
during = await level(3.4, 4.8);
ok(near(during / plain, 1, 0.03), `a clip that ducks itself doesn't make others duck (${r(during)})`);
await undo();
// Move the voice later: the ducking follows.
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  pr.clips.find((c) => c.id === id).start = 3;
  e.set({ project: pr });
}, ids.voice);
await page.waitForTimeout(250);
const was = await level(3.4, 3.9);
const now = await level(4.3, 5.8);
ok(was / plain > 0.85 && near(now / plain, 0.251, 0.03), `moving the voice a second later moves the ducking with it (${r(was)}, ${r(now)})`);
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  pr.clips.find((c) => c.id === id).start = 2;
  e.set({ project: pr });
}, ids.voice);

// The project's own sounds count too: with every clip in, the music is still lowered under the voice.
const full = (await measure(null, 0, 10, 3.4, 4.8, [220]))[220];
ok(full / plain < 0.5, `in the full mix the music is still lowered under the voice (${r(full)})`);

// Split keeps it, Off clears it.
await select(ids.music);
await seek(5);
await blur();
await page.keyboard.press('Control+b');
await page.waitForTimeout(300);
let p = await P();
const parts = p.clips.filter((c) => c.name === 'music');
ok(parts.length === 2 && parts.every((c) => c.duck?.db === 12), 'splitting the music keeps ducking on both pieces');
const both2 = [...parts.map((c) => c.id), ids.voice];
during = (await measure(both2, 0, 10, 3.4, 4.8, [220]))[220];
const during3 = (await measure(both2, 0, 10, 6.6, 7.4, [220]))[220];
ok(near(during / plain, 0.251, 0.03) && near(during3 / plain, 0.251, 0.03), `both pieces still duck (${r(during)}, ${r(during3)})`);
await undo();
await select(ids.music);
await tab('Audio');
await page.click('button[role="switch"][aria-label="Auto ducking"]');
await page.waitForTimeout(250);
ok(!(await clip(ids.music)).duck && await page.locator(`[data-clip="${ids.music}"] [data-testid="duck-line"]`).count() === 0, 'turning it off clears it and the line goes');
during = await level(3.4, 4.8);
ok(near(during / plain, 1, 0.03), `and the music plays evenly again (${r(during)})`);
await undo();
ok((await clip(ids.music)).duck?.db === 12, 'undo turns it back on');

// Kept after a reload.
const pid = (await P()).id;
await page.waitForTimeout(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(1500);
ok((await clip(ids.music))?.duck?.db === 12, 'ducking is kept after a reload');
during = await level(3.4, 4.8);
ok(near(during / plain, 0.251, 0.03), `and still works (${r(during)})`);

ok(errs.length === 0, 'no errors: ' + errs.join(' | '));
await browser.close();
