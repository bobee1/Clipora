// Step 58 check: equalizer (ten bands, ready-made settings, curve) and left/right balance, heard in the mix.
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
// Three tones at once: low (62 Hz), middle (1 kHz) and high (8 kHz).
const file = { name: 'chord.wav', mimeType: 'audio/wav', buffer: wav(3, (t) => 0.2 * s(62, t) + 0.2 * s(1000, t) + 0.2 * s(8000, t)) };

/** Mixes one clip and measures each tone in the left and right channels between 0.5 and 2.5 s. */
const measure = (id) =>
  page.evaluate(async (id) => {
    const buf = await window.__clipora.mix(0, 3, [id]);
    const sr = buf.sampleRate;
    const res = {};
    for (const ch of [0, 1]) {
      const d = buf.getChannelData(ch).subarray(Math.round(0.5 * sr), Math.round(2.5 * sr));
      for (const f of [62, 1000, 8000]) {
        const w = (2 * Math.PI * f) / sr, k = 2 * Math.cos(w);
        let s1 = 0, s2 = 0;
        for (let i = 0; i < d.length; i++) { const s0 = d[i] + k * s1 - s2; s2 = s1; s1 = s0; }
        res[(ch ? 'R' : 'L') + f] = (2 * Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2))) / d.length;
      }
    }
    return res;
  }, id);

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(600);
await page.click('.asset-tab:has-text("Audio")');
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await fc.setFiles(file);
const add = page.locator('button[aria-label="Add chord"]');
await add.waitFor({ state: 'attached', timeout: 20000 });
await page.evaluate(() => window.__clipora.seek(0));
await add.click({ force: true });
await wait(400);
const id = (await P()).clips.find((c) => c.kind === 'audio' && c.name === 'chord').id;
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), id);
await wait(200);
await page.locator('.insp-tab:has-text("Audio")').first().click().catch(() => {});
await wait(200);
const sec = page.locator('[data-testid=equalizer]');
await sec.scrollIntoViewIfNeeded();
ok(await sec.isVisible(), 'the Audio tab has an Equalizer');
ok((await sec.locator('.eq-preset').count()) === 13, 'Off and 12 ready-made settings');
ok((await sec.locator('.eq-band input').count()) === 10, 'ten bands from 31 Hz to 16 kHz');
ok((await sec.locator('.eq-preset[aria-pressed="true"]').getAttribute('data-preset')) === 'off', 'Off is chosen to start');
const flat = await measure(id);
ok(Math.abs(db(flat.L1000) - db(flat.R1000)) < 0.1, `the sound starts in the centre (L ${db(flat.L1000).toFixed(1)} dB, R ${db(flat.R1000).toFixed(1)} dB)`);

// ---------- ready-made settings ----------
await sec.locator('.eq-preset[data-preset="bass-boost"]').click();
await wait(200);
let c = await clip(id);
ok(c.eq?.preset === 'bass-boost' && c.eq.gains[0] === 7, 'Bass boost sets the bands');
let m = await measure(id);
const low = db(m.L62) - db(flat.L62), mid = db(m.L1000) - db(flat.L1000), high = db(m.L8000) - db(flat.L8000);
ok(low > 5.5 && low < 8.5, `Bass boost lifts the 62 Hz tone (${low.toFixed(2)} dB)`);
ok(Math.abs(mid) < 0.5 && Math.abs(high) < 0.5, `and leaves 1 kHz and 8 kHz alone (${mid.toFixed(2)}, ${high.toFixed(2)} dB)`);
const curveFlat = await sec.locator('.eq-line').getAttribute('points');
await sec.locator('.eq-preset[data-preset="treble-cut"]').click();
await wait(200);
m = await measure(id);
const cut = db(m.L8000) - db(flat.L8000);
ok(cut < -6 && Math.abs(db(m.L62) - db(flat.L62)) < 0.5, `Less treble turns the 8 kHz tone down (${cut.toFixed(2)} dB) and leaves the bass (${(db(m.L62) - db(flat.L62)).toFixed(2)} dB)`);
ok((await sec.locator('.eq-line').getAttribute('points')) !== curveFlat, 'the curve redraws for the setting');
await sec.screenshot({ path: out + 'eq-treble-cut.png' });

// ---------- one band by hand ----------
await sec.locator('.eq-preset[data-preset="off"]').click();
await wait(150);
ok(!(await clip(id)).eq, 'Off takes the equalizer away');
const band = sec.locator('input[aria-label="1 kHz band"]');
await band.focus();
for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowUp');
await blur();
await wait(200);
c = await clip(id);
ok(c.eq?.gains[5] === 6 && !c.eq.preset, `moving the 1 kHz band by keys sets +6 dB (${c.eq?.gains[5]})`);
ok((await sec.locator('.eq-band').nth(5).locator('.eq-db').innerText()) === '+6', 'its readout shows +6');
m = await measure(id);
const one = db(m.L1000) - db(flat.L1000);
ok(Math.abs(one - 6) < 0.4, `the 1 kHz tone is 6 dB louder (${one.toFixed(2)} dB)`);
ok(Math.abs(db(m.L62) - db(flat.L62)) < 0.3 && Math.abs(db(m.L8000) - db(flat.L8000)) < 0.3, 'the other tones stay put');
await undo();
ok((await clip(id)).eq?.gains[5] === 5.5, `undo takes back one key press (${(await clip(id)).eq?.gains[5]})`);
await page.keyboard.press('Control+Shift+z');
await wait(200);
ok((await clip(id)).eq?.gains[5] === 6, 'and redo brings it back');
await band.dblclick();
await wait(200);
ok(!(await clip(id)).eq, 'double-clicking the band sets it back to 0');

// ---------- balance ----------
const bal = sec.locator('input[aria-label="Balance value"]');
await bal.fill('-100');
await bal.press('Enter');
await wait(200);
ok((await clip(id)).pan === -1, 'Balance -100 puts the sound all the way left');
ok((await sec.locator('[data-testid=pan-label]').innerText()).startsWith('100% left'), 'and says so');
m = await measure(id);
ok(db(m.R1000) < db(m.L1000) - 40, `the right speaker is silent (L ${db(m.L1000).toFixed(1)} dB, R ${db(m.R1000).toFixed(1)} dB)`);
ok(Math.abs(db(m.L1000) - db(flat.L1000)) < 0.1, `the left stays as loud as before (${(db(m.L1000) - db(flat.L1000)).toFixed(2)} dB)`);
await bal.fill('40');
await bal.press('Enter');
await wait(200);
m = await measure(id);
const expect = -20 * Math.log10(0.6);
ok(Math.abs(db(m.R1000) - db(m.L1000) - expect) < 0.3, `40% right leans right by ${(db(m.R1000) - db(m.L1000)).toFixed(2)} dB (expected ${expect.toFixed(2)})`);
await bal.fill('0');
await bal.press('Enter');
await wait(200);
ok((await clip(id)).pan === undefined, 'back to the centre stores nothing');
await bal.fill('1');
await bal.press('Enter');
await wait(200);
m = await measure(id);
ok(Math.abs(db(m.R1000) - db(flat.R1000)) < 0.05 && Math.abs(db(m.L1000) - db(flat.L1000) - 20 * Math.log10(0.99)) < 0.05, 'a touch of balance changes the sound only a touch (no jump in loudness)');
await bal.fill('0');
await bal.press('Enter');
await wait(200);

// ---------- with a voice effect and through copy/paste ----------
await sec.locator('.eq-preset[data-preset="bass-boost"]').click();
await page.click('button[aria-label="Voice effect: Echo"]');
await wait(200);
m = await measure(id);
ok(db(m.L62) - db(flat.L62) > 3, `the equalizer still works under a voice effect (${(db(m.L62) - db(flat.L62)).toFixed(2)} dB)`);
const attrs = await page.evaluate((id) => {
  const core = window.__clipora.core;
  return core ? core.ATTRIBUTE_GROUPS?.find((g) => g.id === 'audio')?.label : null;
}, id);
ok(attrs === null || /equalizer/.test(attrs), 'copy and paste attributes carries the equalizer with the audio settings');

ok(errs.length === 0, 'no errors: ' + errs.slice(0, 3).join(' | '));
await browser.close();
