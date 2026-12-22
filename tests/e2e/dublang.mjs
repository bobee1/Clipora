// Step 117, 121 and 123 checks: dubbing into Spanish, French, Portuguese and, since steps 121, 123 and 124, 27 more languages. With stand-ins for the three models it checks which
// models each language goes through, that the voice is told the language, the names, captions and panel. With
// MODEL=1 it dubs a real English recording into Spanish, Portuguese and French with the real models.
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
if (REAL) page.on('console', (m) => m.type() === 'warning' && /Dub stopped/.test(m.text()) && console.log('warn: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const wait = (ms) => page.waitForTimeout(ms);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const C = async (id) => (await P()).clips.find((c) => c.id === id);
const lines = async (id) => (await P()).clips.filter((c) => c.dubOf === id).sort((a, b) => a.start - b.start);
const caps = async () => (await P()).clips.filter((c) => c.caption).sort((a, b) => a.start - b.start);
const toast = () => page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | '));
const dubDone = () => page.waitForFunction(() => window.__clipora.dubJob.get().phase === 'idle', null, { timeout: REAL ? 1500000 : 60000 });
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
const words = (t) => t.toLowerCase().replace(/[^\p{L} ]/gu, ' ').split(/\s+/).filter(Boolean);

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
  // Stand-ins: English heard in two lines; each model marks the text with its own name; speech is a tone.
  await page.evaluate(() => {
    window.__calls = { listen: [], translate: [], speak: [] };
    const d = window.__clipora.dubber;
    const heard = [['Hello', 1.0], ['everyone', 1.3], ['thanks', 5.0], ['for', 5.3], ['watching', 5.5]].map(([w, t]) => ({ w, t0: t, t1: t + 0.25 }));
    d.listen = async (audio, lang, task, on) => { window.__calls.listen.push({ lang, task }); on('listen', 1); return heard; };
    d.translate = async (model, texts) => { window.__calls.translate.push({ model, texts }); return texts.map((t) => `[${model.split('-').pop()}] ${t.replace(/^>>[a-z_]+<< /, '')}`); };
    d.speak = async (text, voice, on, lang) => {
      window.__calls.speak.push({ text, voice, lang });
      const rate = 24000, n = Math.round(rate * 0.4 * text.split(/\s+/).length), a = new Float32Array(n);
      for (let i = 0; i < n; i++) a[i] = 0.5 * Math.sin((2 * Math.PI * 600 * i) / rate);
      return { audio: a, rate };
    };
  });
  await openDub(id);
  const opts = await page.$$eval('select[aria-label="Language to dub into"] option', (os) => os.map((o) => o.textContent));
  const all = 'English,Spanish,French,Portuguese,Arabic,Bulgarian,Croatian,Czech,Danish,Dutch,Estonian,Finnish,German,Greek,Hindi,Hungarian,Indonesian,Italian,Japanese,Korean,Latvian,Lithuanian,Polish,Romanian,Russian,Slovak,Slovenian,Swedish,Turkish,Ukrainian,Vietnamese';
  ok(opts.join() === all, `the Dub part offers ${opts.length} languages (${opts.join(', ')})`);
  ok((await page.textContent('[data-testid="dub-go"]')) === 'Dub into English', 'English stays the first choice');

  // Spanish, from English.
  await page.selectOption('select[aria-label="Language spoken in the clip"]', 'en');
  await page.selectOption('select[aria-label="Language to dub into"]', 'es');
  ok((await page.textContent('[data-testid="dub-go"]')) === 'Dub into Spanish' && (await page.locator('[data-testid="dub"] button[role="switch"][aria-label="Spanish captions"]').count()) === 1, 'picking Spanish names the button and the captions');
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  let calls = await page.evaluate(() => window.__calls);
  ok(calls.listen[0].task === 'transcribe' && calls.translate.map((x) => x.model).join() === 'Xenova/opus-mt-en-es', 'English speech goes through the English-to-Spanish model');
  ok(calls.speak.length === 2 && calls.speak.every((s) => s.lang === 'es' && s.text.startsWith('[es]')), 'and the voice is told to speak Spanish');
  let ls = await lines(id);
  let cs = await caps();
  ok(ls.length === 2 && ls.every((c) => c.name.startsWith('Spanish:')), `two Spanish lines are placed (${ls.map((c) => c.name).join(' / ')})`);
  ok(cs.length >= 2 && cs.every((c) => c.caption.lang === 'es'), 'with Spanish captions');
  ok((await C(id)).dub?.to === 'es' && /Dubbed into Spanish/.test(await page.textContent('[data-testid="dub-info"]')), 'the clip remembers it was dubbed into Spanish');
  ok(/Dubbed into Spanish/.test(await toast()), 'and says so');

  // Portuguese, from English: the Romance model, told which language.
  await page.evaluate(() => { window.__calls = { listen: [], translate: [], speak: [] }; });
  await page.selectOption('select[aria-label="Language to dub into"]', 'pt');
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  calls = await page.evaluate(() => window.__calls);
  ok(calls.translate.length === 1 && calls.translate[0].model === 'Xenova/opus-mt-en-ROMANCE' && calls.translate[0].texts.every((t) => t.startsWith('>>pt_br<< ')), 'Portuguese goes through the Romance model, marked for Brazilian Portuguese');
  ok(calls.speak.every((s) => s.lang === 'pt'), 'and is spoken in Portuguese');
  ls = await lines(id);
  ok(ls.length === 2 && ls.every((c) => c.name.startsWith('Portuguese:')) && (await caps()).every((c) => c.caption.lang === 'pt'), 'Dub again replaces the Spanish with Portuguese, captions too');

  // French, from Spanish: one model straight across.
  await page.evaluate(() => { window.__calls = { listen: [], translate: [], speak: [] }; });
  await page.selectOption('select[aria-label="Language spoken in the clip"]', 'es');
  await page.selectOption('select[aria-label="Language to dub into"]', 'fr');
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  calls = await page.evaluate(() => window.__calls);
  ok(calls.listen[0].lang === 'es' && calls.listen[0].task === 'transcribe' && calls.translate.map((x) => x.model).join() === 'Xenova/opus-mt-es-fr', 'Spanish speech goes straight into French');
  // Japanese into French: through English.
  await page.evaluate(() => { window.__calls = { listen: [], translate: [], speak: [] }; });
  await page.selectOption('select[aria-label="Language spoken in the clip"]', 'ja');
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  calls = await page.evaluate(() => window.__calls);
  ok(calls.translate.map((x) => x.model).join() === 'Xenova/opus-mt-ja-en,Xenova/opus-mt-en-fr', 'Japanese goes through English into French');
  // Found by the speech model, into Portuguese: Whisper writes English, then the Romance model.
  await page.evaluate(() => { window.__calls = { listen: [], translate: [], speak: [] }; });
  await page.selectOption('select[aria-label="Language spoken in the clip"]', 'auto');
  await page.selectOption('select[aria-label="Language to dub into"]', 'pt');
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  calls = await page.evaluate(() => window.__calls);
  ok(calls.listen[0].task === 'translate' && calls.translate.map((x) => x.model).join() === 'Xenova/opus-mt-en-ROMANCE', 'with Find it for me, the speech model writes English and it goes on into Portuguese');

  // The same language in and out.
  await page.selectOption('select[aria-label="Language spoken in the clip"]', 'fr');
  await page.selectOption('select[aria-label="Language to dub into"]', 'fr');
  ok((await page.locator('[data-testid="dub-same"]').count()) === 1 && (await page.locator('[data-testid="dub-go"]').isDisabled()), 'French into French says there is nothing to dub, and waits');

  // Remove, undo; English still works as before.
  await page.click('[data-testid="dub-remove"]');
  await wait(300);
  ok((await lines(id)).length === 0 && (await caps()).length === 0 && !(await C(id)).dub, 'Remove dub takes the lines and captions off');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  await wait(300);
  ok((await lines(id)).length === 2 && (await C(id)).dub?.to === 'pt', 'undo brings the Portuguese dub back');
  await page.evaluate(() => { window.__calls = { listen: [], translate: [], speak: [] }; });
  await openDub(id);
  await page.selectOption('select[aria-label="Language spoken in the clip"]', 'es');
  await page.selectOption('select[aria-label="Language to dub into"]', 'en');
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  calls = await page.evaluate(() => window.__calls);
  ok(calls.translate.map((x) => x.model).join() === 'Xenova/opus-mt-es-en' && calls.speak.every((s) => s.lang === 'en') && !(await C(id)).dub?.to, 'into English it works as before, with the first voice model');
  ok((await lines(id)).every((c) => c.name.startsWith('English:')), 'and its lines are named English');
  ok((await page.locator('[data-testid="dub-big"]').count()) === 0, 'English says nothing about a bigger download');

  // Step 121: German, from English, spoken by the third voice model.
  await page.evaluate(() => { window.__calls = { listen: [], translate: [], speak: [] }; });
  await page.selectOption('select[aria-label="Language spoken in the clip"]', 'en');
  await page.selectOption('select[aria-label="Language to dub into"]', 'de');
  ok((await page.textContent('[data-testid="dub-go"]')) === 'Dub again' && (await page.locator('[data-testid="dub"] button[role="switch"][aria-label="German captions"]').count()) === 1, 'picking German names the captions');
  ok(/German .*about 400 MB/.test((await page.textContent('[data-testid="dub-big"]')) || ''), 'and says its voice is a bigger first download');
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  calls = await page.evaluate(() => window.__calls);
  ok(calls.translate.map((x) => x.model).join() === 'Xenova/opus-mt-en-de' && calls.speak.length === 2 && calls.speak.every((s) => s.lang === 'de'), 'English goes through the English-to-German model and is spoken in German');
  ls = await lines(id);
  ok(ls.length === 2 && ls.every((c) => c.name.startsWith('German:')) && (await caps()).every((c) => c.caption.lang === 'de') && (await C(id)).dub?.to === 'de', 'two German lines with German captions');
  // Hindi from Spanish: through English.
  await page.evaluate(() => { window.__calls = { listen: [], translate: [], speak: [] }; });
  await page.selectOption('select[aria-label="Language spoken in the clip"]', 'es');
  await page.selectOption('select[aria-label="Language to dub into"]', 'hi');
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  calls = await page.evaluate(() => window.__calls);
  ok(calls.translate.map((x) => x.model).join() === 'Xenova/opus-mt-es-en,Xenova/opus-mt-en-hi' && calls.speak.every((s) => s.lang === 'hi'), 'Spanish goes through English into Hindi');
  ok((await lines(id)).every((c) => c.name.startsWith('Hindi:')), 'and its lines are named Hindi');

  // Step 123: Japanese, from English, through the many-language model told both languages.
  await page.evaluate(() => { window.__calls = { listen: [], translate: [], speak: [] }; });
  await page.selectOption('select[aria-label="Language spoken in the clip"]', 'en');
  await page.selectOption('select[aria-label="Language to dub into"]', 'ja');
  ok(/Japanese needs a translation model of about 630 MB and a voice of about 400 MB/.test((await page.textContent('[data-testid="dub-big"]')) || ''), 'picking Japanese says both downloads it needs the first time');
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  calls = await page.evaluate(() => window.__calls);
  ok(calls.translate.map((x) => x.model).join() === 'Xenova/m2m100_418M' && calls.translate[0].texts.every((t) => t.startsWith('<<m2m:en:ja>> ')) && calls.speak.every((s) => s.lang === 'ja'), 'English goes into Japanese through the many-language model, told both languages, and is spoken in Japanese');
  ok((await lines(id)).every((c) => c.name.startsWith('Japanese:')) && (await caps()).every((c) => c.caption.lang === 'ja'), 'with lines named Japanese and Japanese captions');
  // Korean from French: through English first.
  await page.evaluate(() => { window.__calls = { listen: [], translate: [], speak: [] }; });
  await page.selectOption('select[aria-label="Language spoken in the clip"]', 'fr');
  await page.selectOption('select[aria-label="Language to dub into"]', 'ko');
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  calls = await page.evaluate(() => window.__calls);
  ok(calls.translate.map((x) => x.model).join() === 'Xenova/opus-mt-fr-en,Xenova/m2m100_418M' && calls.speak.every((s) => s.lang === 'ko'), 'French goes through English into Korean');
  // Step 124: Polish, one of the ten more, the same way.
  await page.evaluate(() => { window.__calls = { listen: [], translate: [], speak: [] }; });
  await page.selectOption('select[aria-label="Language spoken in the clip"]', 'en');
  await page.selectOption('select[aria-label="Language to dub into"]', 'pl');
  ok(/Polish needs a translation model of about 630 MB/.test((await page.textContent('[data-testid="dub-big"]')) || ''), 'picking Polish says the downloads it needs');
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  calls = await page.evaluate(() => window.__calls);
  ok(calls.translate.map((x) => x.model).join() === 'Xenova/m2m100_418M' && calls.translate[0].texts.every((t) => t.startsWith('<<m2m:en:pl>> ')) && calls.speak.every((s) => s.lang === 'pl') && (await lines(id)).every((c) => c.name.startsWith('Polish:')), 'English goes into Polish through the many-language model and is spoken in Polish');
  // When the model site limits downloads (it answers 429), the note says to try again soon.
  await page.evaluate(() => {
    const d = window.__clipora.dubber;
    window.__realTranslate = d.translate;
    d.translate = async () => { throw new Error('Error (429) occurred while trying to load file: "https://huggingface.co/x/resolve/main/tokenizer.json".'); };
  });
  await page.click('[data-testid="dub-go"]');
  await dubDone();
  ok(/limiting downloads right now\. Try again in a few minutes/.test(await toast()), `a download limit at the model site says to try again in a few minutes (${(await toast()).slice(-90)})`);
  await page.evaluate(() => { window.__clipora.dubber.translate = window.__realTranslate; });
} else {
  // The real models: Whisper hears the English recording, Opus-MT translates, Supertonic 2 speaks.
  await page.click('.asset-tab:has-text("Audio")');
  await importFile(SPEECH, 'speech');
  await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 1, null, { timeout: 10000 });
  await wait(600);
  const id = (await P()).clips[0].id;
  for (const [to, name, want] of [
    ['es', 'Spanish', ['no', 'qué', 'que', 'tu', 'país', 'puede', 'hacer', 'por', 'ti', 'usted', 'pregunte', 'preguntes']],
    ['pt', 'Portuguese', ['não', 'o', 'que', 'seu', 'país', 'pode', 'fazer', 'por', 'você', 'pergunte']],
    ['fr', 'French', ['ne', 'pas', 'ce', 'que', 'votre', 'pays', 'peut', 'faire', 'pour', 'vous', 'demandez']],
    ['de', 'German', ['nicht', 'was', 'ihr', 'dein', 'land', 'kann', 'für', 'sie', 'dich', 'euch', 'fragen', 'frage', 'tun']],
    ['it', 'Italian', ['non', 'cosa', 'che', 'il', 'tuo', 'paese', 'può', 'fare', 'per', 'te', 'voi', 'chiedete', 'chiedi']],
    ['ru', 'Russian', ['не', 'что', 'ваша', 'твоя', 'страна', 'может', 'сделать', 'для', 'вас', 'тебя', 'спрашивайте', 'спроси']],
    ['ja', 'Japanese', ['国', 'あなた', '何', 'でき', '尋ね', '聞', 'ため', '求め']],
    ['ko', 'Korean', ['나라', '국가', '당신', '무엇', '할 수', '묻', '물어', '위해']],
    ['pl', 'Polish', ['nie', 'pytaj', 'co', 'twój', 'twoj', 'kraj', 'może', 'zrobić', 'dla', 'ciebie', 'was', 'pytajcie']],
    ['tr', 'Turkish', ['ülke', 'sor', 'senin', 'sizin', 'için', 'ne', 'yapabilir', 'neler']],
    ['el', 'Greek', ['χώρα', 'μην', 'ρωτ', 'τι', 'μπορεί', 'κάνει', 'για', 'σας', 'σένα']],
  ].filter(([to]) => !process.env.LANGS || process.env.LANGS.split(',').includes(to))) {
    await openDub(id);
    await page.selectOption('select[aria-label="Language spoken in the clip"]', 'en');
    await page.selectOption('select[aria-label="Language to dub into"]', to);
    const t0 = Date.now();
    await page.click('[data-testid="dub-go"]');
    const stages = new Set();
    while ((await page.evaluate(() => window.__clipora.dubJob.get().phase)) !== 'idle') {
      stages.add(await page.evaluate(() => window.__clipora.dubJob.get().label));
      await wait(1000);
      if (Date.now() - t0 > 1500000) break;
    }
    console.log(`${name}: took ${((Date.now() - t0) / 1000).toFixed(0)} s; stages: ${[...stages].join(' / ')}; note: ${await toast()}`);
    const ls = await lines(id);
    const text = (await caps()).map((c) => c.text.content).join(' ');
    console.log(`${name}:`, text);
    ok(ls.length >= 1 && ls.every((c) => c.name.startsWith(name + ':')), `the recording is dubbed into ${name} in ${ls.length} lines`);
    const w = words(text);
    // Japanese and Korean words are looked for in the text itself (Japanese has no spaces between words).
    const cjk = ['ja', 'ko'].includes(to);
    // Turkish and Greek words change their endings, so their stems are looked for in the text too.
    const stems = cjk || ['tr', 'el'].includes(to);
    const hits = want.filter((x) => (stems ? text.toLowerCase().includes(x) : w.includes(x)));
    ok(hits.length >= (to === 'ru' || cjk ? 3 : 4) && !w.includes('country') && !w.includes('ask'), `the lines are in ${name} (${hits.join(', ')})`);
    if (cjk) {
      const shown = (await caps()).map((c) => c.text.content);
      ok(shown.length >= 2 && shown.every((t) => [...t].length <= 26), `the ${name} captions are in short pieces (${shown.map((t) => [...t].length).join(', ')} characters)`);
    }
    const rms = ls.length ? await page.evaluate(async ([ids, a, b]) => { const m = await window.__clipora.mix(a, b, ids); const d = m.getChannelData(0); let s = 0; for (const x of d) s += x * x; return Math.sqrt(s / d.length); }, [ls.map((c) => c.id), ls[0].start, ls[0].start + ls[0].duration]) : 0;
    ok(rms > 0.02, `the ${name} voice is heard (level ${rms.toFixed(3)})`);
    if (['de', 'it', 'ru', 'ja', 'ko', 'pl', 'tr', 'el'].includes(to) && ls.length) {
      // The new voice is listened to again by the speech model: its words should come back.
      const heard = await page.evaluate(async ([ids, a, b, to]) => {
        const m = await window.__clipora.mix(a, b, ids);
        const off = new OfflineAudioContext(1, Math.ceil(m.duration * 16000), 16000);
        const src = off.createBufferSource(); src.buffer = m; src.connect(off.destination); src.start();
        const r = await off.startRendering();
        const ws = await window.__clipora.dubber.listen(r.getChannelData(0).slice(), to, 'transcribe', () => {});
        return ws.map((x) => x.w).join(' ');
      }, [ls.map((c) => c.id), ls[0].start, ls[ls.length - 1].start + ls[ls.length - 1].duration, to]);
      console.log(`${name} heard back:`, heard);
      if (cjk) {
        // Pairs of characters of the dub's text that come back in what the speech model heard.
        const pairs = (t) => { const c = [...t.replace(/[^\p{L}\p{N}]/gu, '')]; return new Set(c.slice(1).map((x, i) => c[i] + x)); };
        const want2 = pairs(text);
        const got2 = pairs(heard);
        const share = want2.size ? [...want2].filter((x) => got2.has(x)).length / want2.size : 0;
        ok(share >= 0.4, `the ${name} voice is understood when heard back (${Math.round(share * 100)}% of its character pairs)`);
      } else {
        const hw = words(heard);
        const back = [...new Set(w)].filter((x) => x.length > 2 && hw.includes(x));
        ok(back.length >= 2, `the ${name} voice is understood when heard back (${back.join(', ')})`);
      }
    }
  }
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
