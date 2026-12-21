// Step 110 check: Dub into English. With stand-ins for the three models (hearing, translating, speaking) it checks
// how the lines are timed and placed, the original sound, captions, removal, undo and stopping. With MODEL=1 it
// dubs a real recording with the real speech and voice models.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
const REAL = process.env.MODEL === '1';
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(fileURLToPath(import.meta.url));
const VIDEO = path.join(here, 'fixtures', 'framecode.mp4');
const SPEECH = path.join(here, 'fixtures', 'captions', 'speech.wav');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const C = async (id) => (await P()).clips.find((c) => c.id === id);
const lines = async (id) => (await P()).clips.filter((c) => c.dubOf === id).sort((a, b) => a.start - b.start);
const toast = () => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
const dubDone = () => page.waitForFunction(() => window.__clipora.dubJob.get().phase === 'idle', null, { timeout: REAL ? 1200000 : 60000 });
const importFile = async (file, name) => {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
  await fc.setFiles(file);
  const add = page.locator(`button[aria-label="Add ${name} to the timeline"], button[aria-label="Add ${name}"]`).first();
  await add.waitFor({ state: 'attached', timeout: 30000 });
  await idle();
  await page.hover(`.media-card:has-text("${name}")`).catch(() => {});
  await add.click();
};
const openDub = async (id) => {
  await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), id);
  await wait(300);
  await page.click('.insp-tab:has-text("Audio")');
  await page.waitForSelector('[data-testid="dub"]');
};

await page.goto(URL);
await page.waitForSelector('.ratio-pick', { timeout: 30000 });
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);

if (!REAL) {
  await importFile(VIDEO, 'framecode');
  await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 1, null, { timeout: 10000 });
  await wait(800);
  const id = (await P()).clips[0].id;
  // Stand-ins: Spanish heard in three lines; each translated line marked; each spoken line a 660 Hz tone, 0.4 s a word.
  await page.evaluate(() => {
    window.__calls = { listen: [], translate: [], speak: [] };
    const d = window.__clipora.dubber;
    const words = [
      ['Hola', 1.0], ['a', 1.3], ['todos', 1.5],
      ['esta', 4.0], ['es', 4.3], ['una', 4.5], ['prueba', 4.8], ['larga', 5.2], ['de', 5.5], ['verdad', 5.7],
      ['adios', 9.0],
    ].map(([w, t]) => ({ w, t0: t, t1: t + 0.25 }));
    d.listen = async (audio, lang, task, on) => { window.__calls.listen.push({ n: audio.length, lang, task }); on('listen', 1); return window.__noSpeech ? [] : words; };
    d.translate = async (model, texts) => { window.__calls.translate.push(model); return texts.map((t) => 'EN ' + t); };
    d.speak = async (text, voice) => {
      window.__calls.speak.push({ text, voice });
      const rate = 24000, n = Math.round(rate * 0.4 * text.split(/\s+/).length), a = new Float32Array(n);
      for (let i = 0; i < n; i++) a[i] = 0.5 * Math.sin((2 * Math.PI * 660 * i) / rate);
      return { audio: a, rate };
    };
  });
  await openDub(id);
  ok(true, 'a video clip’s Audio tab has Dub into English');
  ok((await page.inputValue('select[aria-label="Language spoken in the clip"]')) === 'auto' && (await page.inputValue('select[aria-label="Dub voice"]')) === 'F1', 'it starts on Find it for me, in Nova’s voice');
  await page.selectOption('select[aria-label="Language spoken in the clip"]', 'es');
  await page.selectOption('select[aria-label="Dub voice"]', 'M1');
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  let calls = await page.evaluate(() => window.__calls);
  ok(calls.listen.length === 1 && calls.listen[0].lang === 'es' && calls.listen[0].task === 'transcribe' && Math.abs(calls.listen[0].n / 16000 - 12) < 0.1, `it listens to the clip's 12 s of sound in Spanish (${JSON.stringify(calls.listen[0])})`);
  ok(calls.translate.join() === 'Xenova/opus-mt-es-en', `it translates with the Spanish to English model (${calls.translate.join()})`);
  ok(calls.speak.length === 3 && calls.speak.every((s) => s.voice === 'M1' && s.text.startsWith('EN ')), `it speaks the three English lines in Atlas's voice (${calls.speak.map((s) => s.text).join(' / ')})`);
  let ls = await lines(id);
  ok(ls.length === 3 && new Set(ls.map((c) => c.trackId)).size === 1 && ls.every((c) => c.kind === 'audio'), 'three English lines on one audio track');
  ok(Math.abs(ls[0].start - 1.0) < 0.04 && Math.abs(ls[1].start - 4.0) < 0.04 && Math.abs(ls[2].start - 9.0) < 0.04, `each starts where it was said (${ls.map((c) => c.start.toFixed(2)).join(', ')})`);
  // Line 2 is 8 words (3.2 s) for a slot of 5 s; line 1 is 4 words (1.6 s) for 3 s.
  ok(ls[0].speed === 1 && Math.abs(ls[0].duration - 1.6) < 0.04, `a line with room plays at its own pace (${ls[0].duration.toFixed(2)} s)`);
  let v = await C(id);
  ok(Math.abs(v.volume.value - 0.15) < 1e-6 && v.dub?.original === 'lower' && v.dub.lang === 'es' && v.dub.voice === 'M1', 'the original is lowered under the English');
  const caps = (await P()).clips.filter((c) => c.caption?.group === v.dub.captions).sort((a, b) => a.start - b.start);
  ok(caps.length === 3 && caps[0].text.content.startsWith('EN Hola') && caps.every((c) => c.caption.lang === 'en'), `English captions are added (${caps.map((c) => c.text.content).join(' / ')})`);
  ok(/Dubbed into English in Atlas's voice: 3 lines/.test(await page.textContent('[data-testid="dub-info"]')), 'the panel says it is dubbed');
  ok(/Dubbed into English in Atlas's voice: 3 lines/.test(await toast()), 'a note says it is done');
  // The English is heard: the mix at line 1 has the tone.
  const rms = await page.evaluate(async (ids) => { const b = await window.__clipora.mix(1.1, 2.3, ids); const d = b.getChannelData(0); let s = 0; for (const x of d) s += x * x; return Math.sqrt(s / d.length); }, ls.map((c) => c.id));
  ok(rms > 0.1, `the English line is heard (level ${rms.toFixed(2)})`);
  await page.screenshot({ path: out + 'd1-dubbed.png' });

  // A long line is sped up to fit before the next one.
  await page.evaluate(() => {
    const d = window.__clipora.dubber;
    const old = d.speak;
    d.speak = async (text, voice, on) => { const r = await old(text + ' and more words to say right now please', voice, on); return r; };
  });
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  ls = await lines(id);
  ok(ls.length === 3, 'Dub again replaces the dub (still three lines)');
  ok(Math.abs(ls[0].speed - 1.35) < 1e-9 && Math.abs(ls[0].duration - 4.8 / 1.35) < 0.04, `a line too long for its time is sped up, at most 1.35x (${ls[0].speed.toFixed(2)}x, ${ls[0].duration.toFixed(2)} s)`);
  ok(ls[1].start >= ls[0].start + ls[0].duration - 1e-6 && ls[2].start >= ls[1].start + ls[1].duration - 1e-6, 'and never runs over the line before it');
  v = await C(id);
  ok(Math.abs(v.volume.value - 0.15) < 1e-6, 'the original is lowered once, not twice');
  ok((await P()).clips.filter((c) => c.caption).length === 3, 'the earlier captions are replaced, not added to');

  // Remove, undo.
  await page.click('[data-testid="dub-remove"]');
  await wait(300);
  v = await C(id);
  ok((await lines(id)).length === 0 && v.volume.value === 1 && !v.dub && (await P()).clips.filter((c) => c.caption).length === 0, 'Remove dub takes off the lines and captions and puts the sound back');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await wait(300);
  ok((await lines(id)).length === 3 && (await C(id)).dub?.voice === 'M1', 'undo brings the dub back');

  // Find it for me, and a language with no translation model, let the speech model write English.
  await page.evaluate(() => { window.__calls = { listen: [], translate: [], speak: [] }; window.__clipora.dubber.speak = async (text) => ({ audio: new Float32Array(12000).fill(0.1), rate: 24000 }); });
  await page.selectOption('select[aria-label="Language spoken in the clip"]', 'auto');
  await page.click('[aria-label="Original speech"] button:has-text("Mute")');
  await page.click('[data-testid="dub"] button[role="switch"][aria-label="English captions"]');
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  calls = await page.evaluate(() => window.__calls);
  v = await C(id);
  ok(calls.listen[0].task === 'translate' && calls.listen[0].lang === null && calls.translate.length === 0, 'Find it for me has the speech model hear any language and write English');
  ok(v.volume.value === 0 && v.dub.original === 'mute' && !v.dub.captions && (await P()).clips.filter((c) => c.caption).length === 0, 'Mute silences the original, and captions can be left off');
  await page.evaluate(() => { window.__calls.listen = []; window.__calls.translate = []; });
  await page.selectOption('select[aria-label="Language spoken in the clip"]', 'pt');
  ok(/puts this language into English itself/.test(await page.textContent('[data-testid="dub"]')), 'a language with no translation model says the speech model does it');
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  calls = await page.evaluate(() => window.__calls);
  ok(calls.listen[0].task === 'translate' && calls.listen[0].lang === 'pt' && calls.translate.length === 0, 'Portuguese goes through the speech model');
  await page.evaluate(() => { window.__calls.listen = []; window.__calls.translate = []; });
  await page.selectOption('select[aria-label="Language spoken in the clip"]', 'en');
  await page.click('[aria-label="Original speech"] button:has-text("Keep")');
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  calls = await page.evaluate(() => window.__calls);
  v = await C(id);
  ok(calls.listen[0].task === 'transcribe' && calls.translate.length === 0 && v.volume.value === 1, 'English is heard as it is and spoken again; Keep leaves the original as loud');

  // Stop, and no speech.
  await page.evaluate(() => { window.__clipora.dubber.listen = (a, l, t, on) => new Promise((res) => { on('listen', 0.4); setTimeout(() => res([{ w: 'x', t0: 1, t1: 1.2 }]), 4000); }); });
  const before = (await lines(id)).map((c) => c.id).join();
  await page.click('[data-testid="dub-go"]');
  await page.waitForSelector('[data-testid="dub-progress"]');
  const shown = await page.waitForFunction(() => /Listening/.test(document.querySelector('[data-testid="dub-progress"]')?.textContent ?? ''), null, { timeout: 15000 }).then(() => true, () => false);
  ok(shown, 'while working it shows how far it is');
  await page.click('[data-testid="dub-progress"] button:has-text("Stop")');
  await wait(4500);
  ok((await lines(id)).map((c) => c.id).join() === before && (await page.evaluate(() => window.__clipora.dubJob.get().phase)) === 'idle', 'Stop leaves the project as it was');
  await page.evaluate(() => { window.__clipora.dubber.listen = async () => []; });
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  ok(/No speech was heard/.test(await toast()), 'with no speech it says so');
  // A dub line has no Dub part of its own.
  const one = (await lines(id))[0];
  await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), one.id);
  await wait(300);
  await page.click('.insp-tab:has-text("Audio")');
  await wait(200);
  ok((await page.locator('[data-testid="dub"]').count()) === 0, 'a dub line has no Dub part of its own');
} else {
  // The real models: Whisper hears the recording and writes English; the voice model speaks each line.
  await page.click('.asset-tab:has-text("Audio")');
  await importFile(SPEECH, 'speech');
  await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 1, null, { timeout: 10000 });
  await wait(600);
  const id = (await P()).clips[0].id;
  await openDub(id);
  const t0 = Date.now();
  await page.click('[data-testid="dub-go"]');
  const stages = new Set();
  while ((await page.evaluate(() => window.__clipora.dubJob.get().phase)) !== 'idle') {
    stages.add(await page.evaluate(() => window.__clipora.dubJob.get().label));
    await wait(1000);
    if (Date.now() - t0 > 1500000) break;
  }
  console.log(`took ${((Date.now() - t0) / 1000).toFixed(0)} s; stages: ${[...stages].join(' / ')}; note: ${await toast()}`);
  const ls = await lines(id);
  const caps = (await P()).clips.filter((c) => c.caption).sort((a, b) => a.start - b.start);
  const text = caps.map((c) => c.text.content).join(' ');
  console.log('English:', text);
  ok(ls.length >= 2, `the recording is dubbed in ${ls.length} lines`);
  const words = text.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/);
  const want = ['ask', 'not', 'what', 'your', 'country', 'can', 'do', 'for', 'you'];
  ok(want.filter((w) => words.includes(w)).length >= 7, 'the English lines carry the words of the speech');
  const rms = await page.evaluate(async ([ids, a, b]) => { const m = await window.__clipora.mix(a, b, ids); const d = m.getChannelData(0); let s = 0; for (const x of d) s += x * x; return Math.sqrt(s / d.length); }, [ls.map((c) => c.id), ls[0].start, ls[0].start + ls[0].duration]);
  ok(rms > 0.02, `the English voice is heard (level ${rms.toFixed(3)})`);
  ok(Math.abs((await C(id)).volume.value - 0.15) < 1e-6, 'the recording is lowered under it');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
