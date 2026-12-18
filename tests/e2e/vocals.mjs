// Step 45 check: vocal isolation. A clip's sound is split once into the voice and everything else; the clip can then
// play only the voice, only the rest, or be split into a voice clip and a music clip on their own tracks. The parts
// are made once and reused, playback and export follow the choice, undo works and Stop leaves nothing behind. The
// exact checks use a stand-in for the model; the last part runs the real separation model on a speech recording
// mixed with a made-up music bed and checks that the voice part follows the speech and the rest follows the music.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const FIX = new globalThis.URL('./fixtures/captions/', import.meta.url).pathname;

// ---- the test recording: 8 s of speech (the fixture, 16 kHz mono) over a stereo music bed, at 44.1 kHz ----
const SR = 44100;
const LEN = 8;
const N = LEN * SR;
const src = fs.readFileSync(FIX + 'speech.wav');
const dataAt = src.indexOf('data') + 8;
const srcRate = src.readUInt32LE(24);
const srcN = (src.length - dataAt) >> 1;
const speech = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const x = (i * srcRate) / SR;
  const j = Math.floor(x);
  if (j + 1 >= srcN) break;
  const a = src.readInt16LE(dataAt + j * 2) / 32768;
  const b = src.readInt16LE(dataAt + (j + 1) * 2) / 32768;
  speech[i] = (a + (b - a) * (x - j)) * 0.9;
}
// Music: a chord that changes every 2 s (left and right a little different) and a soft kick on each beat.
const CHORDS = [[110, 138.6, 164.8], [98, 123.5, 146.8], [87.3, 110, 130.8], [98, 123.5, 146.8]];
const musicL = new Float32Array(N);
const musicR = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const ch = CHORDS[Math.floor(t / 2) % 4];
  let l = 0, r = 0;
  for (const [k, f] of ch.entries()) {
    const s = Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t);
    l += s * (k === 2 ? 0.6 : 1);
    r += s * (k === 0 ? 0.6 : 1);
  }
  const bt = t % 0.5;
  const kick = Math.exp(-bt * 30) * Math.sin(2 * Math.PI * (60 + 80 * Math.exp(-bt * 40)) * bt);
  musicL[i] = l * 0.05 + kick * 0.25;
  musicR[i] = r * 0.05 + kick * 0.25;
}
const wav = Buffer.alloc(44 + N * 4);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + N * 4, 4); wav.write('WAVE', 8); wav.write('fmt ', 12);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(SR, 24);
wav.writeUInt32LE(SR * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(N * 4, 40);
const q = (v) => Math.max(-32767, Math.min(32767, Math.round(v * 32767)));
for (let i = 0; i < N; i++) {
  wav.writeInt16LE(q(speech[i] + musicL[i]), 44 + i * 4);
  wav.writeInt16LE(q(speech[i] + musicR[i]), 46 + i * 4);
}
const wavPath = out + 'song.wav';
fs.writeFileSync(wavPath, wav);

const corr = (a, b) => {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return ab / Math.sqrt(aa * bb + 1e-12);
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: [...(process.env.CHROMIUM_EXTRA ? process.env.CHROMIUM_EXTRA.split('|') : []), '--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const toasts = () => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(300); };
const idle = (ms = 30000) => page.waitForFunction(() => window.__clipora.vocalsJob.get().phase === 'idle', null, { timeout: ms });
const rms = (ids, from = 0, to = 8) => page.evaluate(async ([ids, from, to]) => {
  const b = await window.__clipora.mix(from, to, ids);
  let s = 0, n = 0;
  for (let c = 0; c < b.numberOfChannels; c++) for (const x of b.getChannelData(c)) { s += x * x; n++; }
  return Math.sqrt(s / n);
}, [ids, from, to]);
const V = page.locator('[data-testid=vocals]');
const pick = (k) => V.locator(`[data-testid=vocals-${k}]`);
const checked = () => V.locator('[role=radio][aria-checked=true]').textContent();

await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 20000 });
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(500);
await page.click('.asset-tab:has-text("Audio")');
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await chooser.setFiles(wavPath);
const add = page.locator('button[aria-label="Add song"]');
await add.waitFor({ state: 'attached', timeout: 20000 });
await add.click();
await wait(500);
let p = await P();
const a = p.clips.find((c) => c.kind === 'audio');
ok(!!a && Math.abs(a.duration - LEN) < 0.05, 'the 8 s song is on an audio track');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'audio' }), a.id);
await V.waitFor({ timeout: 10000 });
await page.waitForFunction(() => !document.querySelector('[data-testid=vocals-voice]')?.disabled, null, { timeout: 20000 });
ok((await checked()) === 'Whole sound', 'the Audio tab has a Vocal isolation section, set to the whole sound');
const whole = await rms([a.id]);
ok(whole > 0.05, `the clip plays (${whole.toFixed(3)})`);

// ---- a stand-in model: the "voice" is a quarter of the sound, so the rest is three quarters ----
await page.evaluate(() => {
  const s = window.__clipora.separator;
  window.__realSep = s.run;
  window.__sepCalls = 0;
  window.__sepDelay = 400;
  s.run = async (l, r, onProgress) => {
    window.__sepCalls++;
    onProgress('download', 1);
    onProgress('separate', 0.5);
    await new Promise((res) => setTimeout(res, window.__sepDelay));
    return [l.map((x) => x * 0.25), r.map((x) => x * 0.25)];
  };
});

// 1. Keep voice.
await pick('voice').click();
await wait(150);
ok(await page.locator('[data-testid=vocals-progress]').count() === 1, 'it shows progress while it splits the sound');
ok(await pick('music').isDisabled(), 'and the other buttons wait');
await idle();
await wait(200);
p = await P();
let c = p.clips.find((x) => x.id === a.id);
ok(c.vocals?.keep === 'voice' && !!c.vocals.voice && !!c.vocals.music, 'the clip now keeps only the voice');
const names = await page.evaluate((v) => [v.voice, v.music].map((id) => !!window.__clipora.mediaUrl(id)), c.vocals);
ok(names.every(Boolean), 'the voice and the rest are saved as two sound files');
ok(/Only the voice plays now/.test(await toasts()), 'a note says only the voice plays');
ok((await checked()) === 'Keep voice', 'Keep voice is picked');
let r1 = await rms([a.id]);
ok(Math.abs(r1 / whole - 0.25) < 0.03, `it plays the voice part (${(r1 / whole).toFixed(3)} of the whole)`);
await page.evaluate(() => window.__clipora.seek(1));
await page.screenshot({ path: out + 'v1-keep-voice.png' });

// 2. Remove voice: no second pass.
await pick('music').click();
await wait(300);
c = (await P()).clips.find((x) => x.id === a.id);
ok(c.vocals?.keep === 'music', 'Remove voice keeps everything else');
ok(await page.evaluate(() => window.__sepCalls) === 1, 'without splitting the sound again');
r1 = await rms([a.id]);
ok(Math.abs(r1 / whole - 0.75) < 0.03, `it plays the rest (${(r1 / whole).toFixed(3)} of the whole)`);
ok(/The voice is taken out/.test(await toasts()), 'a note says the voice is taken out');

// 3. Undo, then the whole sound again.
await undo();
ok((await P()).clips.find((x) => x.id === a.id).vocals?.keep === 'voice', 'undo goes back to the voice');
await undo();
ok(!(await P()).clips.find((x) => x.id === a.id).vocals, 'and undo again to the whole sound');
ok(Math.abs((await rms([a.id])) / whole - 1) < 0.01, 'which plays as before');
await page.keyboard.press('Control+Shift+z');
await wait(300);
ok((await P()).clips.find((x) => x.id === a.id).vocals?.keep === 'voice', 'redo brings it back');
await pick('off').click();
await wait(300);
ok(!(await P()).clips.find((x) => x.id === a.id).vocals && (await checked()) === 'Whole sound', 'Whole sound turns it off');

// 4. Split voice and music onto their own tracks, reusing the parts.
await page.evaluate(() => { window.__sepCalls = 0; });
await V.locator('[data-testid=vocals-split]').click();
await wait(400);
p = await P();
const vc = p.clips.find((x) => x.vocals?.keep === 'voice');
const mc = p.clips.find((x) => x.vocals?.keep === 'music');
ok(!!vc && !!mc && vc.id === a.id, 'the clip becomes the voice, with a music copy');
ok(vc.name.endsWith('(voice)') && mc.name.endsWith('(music)'), `named "${vc?.name}" and "${mc?.name}"`);
const ti = (id) => p.tracks.findIndex((t) => t.id === id);
ok(mc.trackId !== vc.trackId && ti(mc.trackId) === ti(vc.trackId) + 1 && p.tracks[ti(mc.trackId)].kind === 'audio', 'the music sits on its own audio track just below');
ok(Math.abs(mc.start - vc.start) < 1e-6 && Math.abs(mc.duration - vc.duration) < 1e-6, 'at the same time');
ok(await page.evaluate(() => window.__sepCalls) === 0, `the saved parts are used again`);
const sel = await page.evaluate(() => window.__clipora.editor.get().selection);
ok(sel.length === 2 && sel.includes(vc.id) && sel.includes(mc.id), 'both are selected');
ok(/Voice and music are on their own tracks/.test(await toasts()), 'a note says so');
const both = await rms([vc.id, mc.id]);
ok(Math.abs(both / whole - 1) < 0.02, `together they sound like the original (${(both / whole).toFixed(3)})`);
ok(Math.abs((await rms([mc.id])) / whole - 0.75) < 0.03, 'the music clip alone is the rest');
await page.screenshot({ path: out + 'v2-split.png' });
// Each can be changed on its own: turn the voice down.
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'audio' }), mc.id);
await wait(300);
ok((await checked()) === 'Remove voice', 'the music clip shows Remove voice');
await undo();
p = await P();
ok(p.clips.filter((x) => x.kind === 'audio').length === 1 && !p.clips[0].vocals, 'undo puts the one clip back');

// 5. Stop.
await page.evaluate(() => { window.__sepDelay = 6000; window.__sepCalls = 0; });
// Forget the saved parts so it has to split again.
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'audio' }), a.id);
await page.evaluate(() => window.__clipora.forgetVocalParts());
await wait(200);
await pick('voice').click();
await wait(300);
ok(await page.locator('[data-testid=vocals-progress]').count() === 1 && (await page.evaluate(() => window.__sepCalls)) === 1, 'a new pass starts');
await page.locator('[data-testid=vocals-progress] button:has-text("Stop")').click();
await wait(300);
ok(await page.locator('[data-testid=vocals-progress]').count() === 0, 'Stop ends it');
await wait(6500);
ok(!(await P()).clips.find((x) => x.id === a.id).vocals, 'and nothing changes when the stopped pass finishes');

// 6. The real model.
await page.evaluate(() => { window.__clipora.separator.run = window.__realSep; });
const t0 = Date.now();
await pick('voice').click();
await idle(400000);
console.log(`  (model load and separation took ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
c = (await P()).clips.find((x) => x.id === a.id);
ok(c.vocals?.keep === 'voice', `the real model split the sound (${await toasts()})`);
if (c.vocals) {
  const got = await page.evaluate(async (v) => {
    const ctx = new OfflineAudioContext(2, 1, 44100);
    const one = async (id) => {
      const b = await ctx.decodeAudioData(await (await fetch(window.__clipora.mediaUrl(id))).arrayBuffer());
      const x = new Float32Array(b.length);
      for (let c = 0; c < b.numberOfChannels; c++) b.getChannelData(c).forEach((s, i) => (x[i] += s / b.numberOfChannels));
      return Array.from(x);
    };
    return { voice: await one(v.voice), music: await one(v.music), rate: 44100 };
  }, c.vocals);
  const musicM = musicL.map((x, i) => (x + musicR[i]) / 2);
  const vs = corr(got.voice, speech), vm = corr(got.voice, musicM), ms = corr(got.music, speech), mm = corr(got.music, musicM);
  console.log(`  voice part: ${vs.toFixed(3)} like the speech, ${vm.toFixed(3)} like the music; rest: ${ms.toFixed(3)} like the speech, ${mm.toFixed(3)} like the music`);
  ok(got.voice.length >= N - 10, 'the voice part is as long as the song');
  ok(vs > 0.85 && vs > vm + 0.4, 'the voice part follows the speech');
  ok(mm > 0.85 && mm > ms + 0.4, 'the rest follows the music');
  const keepRms = await rms([a.id]);
  ok(keepRms < whole * 0.95, `the clip now plays less than the whole mix (${(keepRms / whole).toFixed(3)})`);
}
await page.screenshot({ path: out + 'v3-real.png' });

ok(errs.length === 0, 'no errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
