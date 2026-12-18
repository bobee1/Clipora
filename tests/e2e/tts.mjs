// Text to speech (step 24): the Text to speech tab on a text clip, voice samples, speed, making the speech with the
// real voice model, updating it when the words change, reading every text at once, and a round trip through auto
// captions to check the speech says the right words. Needs huggingface.co and its file host to be reachable.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: [...(process.env.CHROMIUM_EXTRA ? process.env.CHROMIUM_EXTRA.split('|') : []), '--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') console.log('[console]', m.text().slice(0, 300)); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const idle = async (limit = 900000) => {
  const t0 = Date.now();
  const stages = new Set();
  for (;;) {
    const j = await page.evaluate(() => window.__clipora.tts.get());
    if (j.phase === 'idle') break;
    stages.add(j.label);
    if (Date.now() - t0 > limit) break;
    await page.waitForTimeout(500);
  }
  return { secs: (Date.now() - t0) / 1000, stages: [...stages] };
};
const toasts = () => page.locator('.toast').allTextContents();
const speechClips = async () => (await P()).clips.filter((c) => c.kind === 'audio' && c.tts);
const level = (id, from, to) =>
  page.evaluate(async ([id, from, to]) => {
    const b = await window.__clipora.mix(from, to, [id]);
    if (!b) return 0;
    const d = b.getChannelData(0);
    let s = 0;
    for (let i = 0; i < d.length; i++) s += d[i] * d[i];
    return Math.sqrt(s / d.length);
  }, [id, from, to]);

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
// One text clip with known words, and no other sound.
const textId = await page.evaluate(() => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  const texts = pr.clips.filter((c) => c.kind === 'text');
  const keep = texts[0];
  pr.clips = pr.clips.filter((c) => c.kind !== 'audio' && (c.kind !== 'text' || c.id === keep.id));
  keep.text.content = "Welcome to the show.\nLet's make something great today";
  keep.start = 1;
  keep.duration = 3;
  e.set({ project: pr });
  return keep.id;
});
await page.evaluate(() => window.__clipora.seek(1.5));
await page.click(`[data-clip="${textId}"]`, { position: { x: 8, y: 20 } });
await page.waitForTimeout(300);
await page.click('.insp-tab:has-text("Text to speech")');
await page.waitForSelector('[data-testid=tts-section]');
ok((await page.locator('.tts-voice').count()) === 10, 'the tab shows ten voices');
ok((await page.locator('.tts-voice[data-voice="F1"]').getAttribute('aria-pressed')) === 'true', 'Nova is picked to start with');
ok(/Nova's voice/.test(await page.locator('[data-testid=tts-hint]').textContent()), 'the note says what will happen');
ok((await page.locator('.tts-go').textContent()) === 'Generate speech', 'the button reads Generate speech');

// Picking a voice plays a sample of it.
const t0 = Date.now();
await page.click('.tts-voice[data-voice="M1"]');
ok((await page.evaluate(() => window.__clipora.ttsPrefs.get().voice)) === 'M1', 'clicking Atlas picks it');
await page.waitForFunction(() => { const j = window.__clipora.tts.get(); return j.playing === 'M1' || (!j.sampling && document.querySelector('.toast')); }, null, { timeout: 900000 });
const sampleNote = (await toasts()).join(' / ');
ok((await page.evaluate(() => window.__clipora.tts.get().playing)) === 'M1', `a sample of Atlas plays (${((Date.now() - t0) / 1000).toFixed(0)} s to make, with the download) ${sampleNote}`);
ok(/Playing/.test(await page.locator('.tts-voice[data-voice="M1"]').textContent()), 'the card shows it is playing');
await page.click('.tts-voice[data-voice="M1"]');
ok((await page.evaluate(() => window.__clipora.tts.get().playing)) === null, 'clicking it again stops the sample');

// Speed.
await page.locator('input[aria-label="Speech speed"]').fill('1.1');
ok(Math.abs((await page.evaluate(() => window.__clipora.ttsPrefs.get().speed)) - 1.1) < 1e-6 && (await page.locator('[data-testid=tts-speed]').textContent()) === '1.10×', 'the speed slider sets 1.10×');

// Make the speech.
await page.click('.tts-go');
await page.waitForTimeout(200);
const sawBar = await page.locator('[data-testid=tts-progress]').count();
const run1 = await idle();
console.log(`speech took ${run1.secs.toFixed(1)} s; stages: ${run1.stages.join(' / ')}; notes: ${(await toasts()).slice(-1)[0] ?? ''}`);
ok(sawBar === 1 || run1.secs < 1, 'a progress bar shows while it reads');
let sc = await speechClips();
ok(sc.length === 1, 'one speech clip is on the timeline');
const s1 = sc[0];
ok(s1?.tts.voice === 'M1' && Math.abs(s1.tts.speed - 1.1) < 1e-6 && s1.tts.from === textId, 'it remembers the voice, the speed and its text');
ok(s1 && Math.abs(s1.start - 1) < 1e-6, `it starts with the text (${s1?.start})`);
ok(s1 && s1.duration > 1.5 && s1.duration < 8, `it is as long as the words take (${s1?.duration.toFixed(2)} s)`);
const hdrRate = s1 ? await page.evaluate(async (id) => new DataView(await (await fetch(window.__clipora.mediaUrl(id))).arrayBuffer()).getUint32(24, true), s1.mediaId) : 0;
ok(hdrRate === 44100, `the speech file is saved at the voice model's own rate, so it plays at the right speed (${hdrRate} Hz)`);
const trackKind = (await P()).tracks.find((t) => t.id === s1?.trackId)?.kind;
ok(trackKind === 'audio', 'it sits on an audio track');
const lv = s1 ? await level(s1.id, s1.start, s1.start + s1.duration) : 0;
ok(lv > 0.05, `the speech can be heard in the mix (level ${lv.toFixed(3)})`);
ok(/Atlas's voice/.test((await toasts()).join(' ')), 'a note says the speech was added');
ok(/on the timeline/.test(await page.locator('[data-testid=tts-hint]').textContent()) && (await page.locator('.tts-go').textContent()) === 'Update speech', 'the tab now offers Update speech');

// Slower speech is longer.
await page.locator('input[aria-label="Speech speed"]').fill('0.85');
await page.click('.tts-go');
await idle();
sc = await speechClips();
ok(sc.length === 1 && sc[0].id !== s1.id && sc[0].duration > s1.duration * 1.12, `updating at 0.85× replaces it with longer speech (${sc[0]?.duration.toFixed(2)} s)`);
ok(sc[0]?.trackId === s1.trackId && Math.abs(sc[0].start - s1.start) < 1e-6, 'in the same place');
await page.keyboard.press('Control+z');
await page.waitForTimeout(300);
sc = await speechClips();
ok(sc.length === 1 && sc[0].id === s1.id, 'undo brings the first speech back');

// Changing the words makes the speech out of date.
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  pr.clips.find((c) => c.id === id).text.content = 'Thanks for watching';
  e.set({ project: pr });
}, textId);
await page.waitForTimeout(200);
ok(/words changed/.test(await page.locator('[data-testid=tts-hint]').textContent()), 'the tab says the words changed');
await page.locator('input[aria-label="Speech speed"]').fill('1');
await page.click('.tts-go');
await idle();
sc = await speechClips();
ok(sc.length === 1 && sc[0].tts.text === 'Thanks for watching.' && sc[0].duration < s1.duration, `updating reads the new words (${sc[0]?.duration.toFixed(2)} s)`);
ok(!/words changed/.test(await page.locator('[data-testid=tts-hint]').textContent()), 'and the note is gone');

// The speech clip's Audio tab leads back to its text.
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'audio' }), sc[0].id);
await page.waitForSelector('[data-testid=speech-source]');
ok(/Atlas's voice at 1.00×/.test(await page.locator('[data-testid=speech-source]').textContent()), "the speech clip's Audio tab says how it was made");
await page.click('[data-testid=speech-source] button:has-text("Change voice or words")');
await page.waitForTimeout(200);
ok((await page.evaluate(() => window.__clipora.editor.get().selection[0])) === textId && (await page.locator('[data-testid=tts-section]').count()) === 1, 'and its button opens the text on this tab');

// Every text at once, each text as long as its speech.
const second = await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  const a = pr.clips.find((c) => c.id === id);
  const b = structuredClone(a);
  b.id = 'c_tts_second';
  b.start = 7;
  b.duration = 6;
  b.text.content = 'See you next time';
  pr.clips.push(b);
  a.text.content = "Welcome to the show. Let's make something great today";
  e.set({ project: pr });
  return b.id;
}, textId);
await page.waitForTimeout(200);
await page.click('.tts-voice[data-voice="F2"]');
await page.waitForTimeout(100);
await page.click('.tts-voice[data-voice="F2"]'); // stop the sample if it started
await page.waitForFunction(() => !window.__clipora.tts.get().sampling, null, { timeout: 600000 });
await page.evaluate(() => window.__clipora.tts.set({ playing: null }));
await page.check('.tts-check:has-text("Apply to all text") input');
await page.check('.tts-check:has-text("as long as its speech") input');
ok((await page.locator('.tts-go').textContent()) === 'Read all 2 texts', 'Apply to all offers to read both texts');
await page.click('.tts-go');
await idle();
let p = await P();
sc = p.clips.filter((c) => c.kind === 'audio' && c.tts);
const forSecond = sc.find((c) => c.tts.from === second);
const forFirst = sc.find((c) => c.tts.from === textId);
ok(sc.length === 2 && /^Welcome/.test(forFirst?.tts.text) && forFirst?.tts.voice === 'F2' && forSecond?.tts.voice === 'F2', 'both texts get speech in Iris\'s voice, the old one replaced');
ok(forSecond && Math.abs(forSecond.start - 7) < 1e-6, 'the second speech starts with its text');
const tb = p.clips.find((c) => c.id === second);
ok(forSecond && Math.abs(tb.duration - forSecond.duration) < 1e-3, `the text now lasts as long as its speech (${tb.duration.toFixed(2)} s)`);
await page.uncheck('.tts-check:has-text("Apply to all text") input');
await page.uncheck('.tts-check:has-text("as long as its speech") input');

// Round trip: auto captions hear the words the speech says.
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await page.click('.asset-tab:has-text("Text")');
await page.click('nav[aria-label="Text sections"] button:has-text("Captions")');
await page.waitForSelector('.captions-asset');
await page.selectOption('select[aria-label="Caption source"]', 'audio');
await page.selectOption('select[aria-label="Spoken language"]', 'en');
await page.click('.captions-asset button:has-text("Generate captions")');
for (let i = 0; i < 900; i++) {
  if ((await page.evaluate(() => window.__clipora.captions.get().phase)) === 'idle') break;
  await page.waitForTimeout(1000);
}
p = await P();
const heard = p.clips.filter((c) => c.caption).sort((a, b) => a.start - b.start).map((c) => c.text.content).join(' ');
console.log('captions heard:', heard);
const words = heard.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/);
const want = ['welcome', 'show', 'make', 'something', 'great', 'today', 'see', 'you', 'next', 'time'];
const hit = want.filter((w) => words.includes(w)).length;
ok(hit >= 7, `auto captions hear what the speech says (${hit} of ${want.length} words)`);
const late = p.clips.find((c) => c.caption && /next|time|see/i.test(c.text.content));
ok(!!late && late.start > 6.5, `and the second line is heard where its speech is (${late?.start.toFixed(2)} s)`);
ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
await browser.close();
