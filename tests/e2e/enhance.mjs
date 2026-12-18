// Step 60 check: Enhance voice (clearer, steadier speech in one switch), heard in the mix.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(250); };
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const db = (x) => 20 * Math.log10(Math.max(1e-9, x));

function wav(secs, fn, sr = 44100) {
  const n = Math.round(sr * secs);
  const w = Buffer.alloc(44 + n * 2);
  w.write('RIFF', 0); w.writeUInt32LE(36 + n * 2, 4); w.write('WAVE', 8); w.write('fmt ', 12);
  w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22); w.writeUInt32LE(sr, 24); w.writeUInt32LE(sr * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34);
  w.write('data', 36); w.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.max(-1, Math.min(1, fn(i / sr))) * 32767), 44 + i * 2);
  return w;
}
const s = (f, t) => Math.sin(2 * Math.PI * f * t);
// A stand-in voice: 1 kHz and 3.2 kHz together, a loud word, a quiet word and a pause in turns every half second,
// over a 40 Hz rumble.
const amp = (t) => [0.4, 0.04, 0][Math.floor(t / 0.5) % 3];
const file = { name: 'speech.wav', mimeType: 'audio/wav', buffer: wav(6, (t) => 0.15 * s(40, t) + amp(t) * (0.6 * s(1000, t) + 0.4 * s(3200, t))) };

/** Mixes the clip and measures each tone in the loud halves and the quiet halves (skipping the edges). */
const measure = (id) =>
  page.evaluate(async (id) => {
    const buf = await window.__clipora.mix(0, 6, [id]);
    const sr = buf.sampleRate;
    const d = buf.getChannelData(0);
    const g = (from, to, f) => {
      const a = d.subarray(Math.round(from * sr), Math.round(to * sr));
      const w = (2 * Math.PI * f) / sr, k = 2 * Math.cos(w);
      let s1 = 0, s2 = 0;
      for (let i = 0; i < a.length; i++) { const s0 = a[i] + k * s1 - s2; s2 = s1; s1 = s0; }
      return (2 * Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2))) / a.length;
    };
    const sum = (f, loud) => {
      let x = 0;
      for (let i = 3; i < 12; i++) if (i % 3 === (loud ? 0 : 1)) x += g(i * 0.5 + 0.2, i * 0.5 + 0.45, f);
      return x / 3;
    };
    return { loud1k: sum(1000, true), quiet1k: sum(1000, false), loud3k: sum(3200, true), rumble: g(0.5, 5.5, 40) };
  }, id);

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(600);
await page.click('.asset-tab:has-text("Audio")');
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles(file);
const add = page.locator('button[aria-label="Add speech"]');
await add.waitFor({ state: 'attached', timeout: 20000 });
await page.evaluate(() => window.__clipora.seek(0));
await add.click({ force: true });
await wait(400);
const id = (await P()).clips.find((c) => c.kind === 'audio' && c.name === 'speech').id;
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), id);
await wait(200);
await page.locator('.insp-tab:has-text("Audio")').first().click().catch(() => {});
await wait(200);
const sec = page.locator('[data-testid=enhance-voice]');
await sec.scrollIntoViewIfNeeded();
ok(await sec.isVisible(), 'the Audio tab has Enhance voice');
ok((await sec.locator('[role=switch], input[type=checkbox]').count()) >= 1 && (await sec.innerText()).includes('clearer'), 'with a switch and a line on what it does');
const before = await measure(id);
const gapIn = db(before.loud1k) - db(before.quiet1k);
ok(Math.abs(gapIn - 20) < 1, `the stand-in voice has 20 dB between loud and quiet words going in (${gapIn.toFixed(1)})`);

await page.click('button[role="switch"][aria-label="Enhance voice"]');
await wait(300);
let c = await clip(id);
ok(c.enhance === 0.7, `turning it on sets 70% strength (${c.enhance})`);
ok(await sec.locator('input[aria-label="Enhance strength value"]').isVisible(), 'a strength slider shows');
ok(/background noise turned down/.test(await sec.innerText()) && /loudness set/.test(await sec.innerText()), 'the line says it also turns down noise and sets loudness');
const t0 = Date.now();
const after = await measure(id);
const took = Date.now() - t0;
const gapOut = db(after.loud1k) - db(after.quiet1k);
ok(gapOut < gapIn - 6 && gapOut > 3, `loud and quiet words are evened out (${gapIn.toFixed(1)} dB apart before, ${gapOut.toFixed(1)} dB after)`);
const lift = db(after.loud3k / after.loud1k) - db(before.loud3k / before.loud1k);
ok(lift > 1.5 && lift < 4.5, `the part of the voice that carries the words comes forward (${lift.toFixed(2)} dB)`);
const rumble = db(after.rumble / after.loud1k) - db(before.rumble / before.loud1k);
ok(rumble < -10, `the rumble under the voice is cut (${rumble.toFixed(1)} dB)`);
const level = db(after.loud1k) - db(before.loud1k);
ok(Math.abs(level) < 12, `the overall level stays sensible (${level.toFixed(1)} dB change)`);
ok(took < 8000, `a 6 s clip is mixed with it in ${took} ms`);

// Stronger evens out more.
const val = sec.locator('input[aria-label="Enhance strength value"]');
await val.fill('100');
await val.press('Enter');
await wait(200);
ok((await clip(id)).enhance === 1, 'strength goes to 100%');
const strong = await measure(id);
const gapStrong = db(strong.loud1k) - db(strong.quiet1k);
ok(gapStrong < gapOut, `full strength evens out more (${gapStrong.toFixed(1)} dB apart)`);
await undo();
ok((await clip(id)).enhance === 0.7, 'undo puts the strength back');

// Hand-set noise reduction wins, and the line stops promising it.
await page.click('button[role="switch"][aria-label="Reduce noise"]');
await wait(200);
c = await clip(id);
ok(c.denoise === 0.6 && c.enhance === 0.7, 'noise reduction can be set by hand alongside');
ok(!/background noise turned down/.test(await sec.innerText()), 'and the line no longer says Enhance voice does it');
await page.click('button[role="switch"][aria-label="Reduce noise"]');
await wait(200);

// Off again.
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), id);
await wait(200);
await page.click('button[role="switch"][aria-label="Enhance voice"]');
await wait(200);
ok((await clip(id)).enhance === undefined, 'turning it off stores nothing');
const off = await measure(id);
ok(Math.abs(db(off.loud1k) - db(before.loud1k)) < 0.2, 'and the sound is as it was');
await sec.screenshot({ path: out + 'enhance.png' });

ok(errs.length === 0, 'no errors: ' + errs.slice(0, 3).join(' | '));
await browser.close();
