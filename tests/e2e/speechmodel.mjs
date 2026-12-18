// Real speech model check for auto captions: downloads Whisper from Hugging Face and captions a known recording.
// Needs huggingface.co and its file host to be reachable, so it runs on its own, not in the regular regression.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const FIX = new globalThis.URL('./fixtures/captions/', import.meta.url).pathname;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: [...(process.env.CHROMIUM_EXTRA ? process.env.CHROMIUM_EXTRA.split('|') : []), '--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
// Only the recording: take out the sample music.
await page.evaluate(() => {
  const e = window.__clipora.editor;
  const pr = structuredClone(e.get().project);
  pr.clips = pr.clips.filter((c) => c.kind !== 'audio');
  e.set({ project: pr });
});
await page.evaluate(() => window.__clipora.seek(0));
await page.click('.asset-tab:has-text("Audio")');
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
await chooser.setFiles(FIX + 'speech.wav');
const add = page.locator('button[aria-label="Add speech"]');
await add.waitFor({ state: 'attached', timeout: 20000 });
await add.click();
await page.waitForTimeout(400);
const sp = (await P()).clips.find((c) => c.kind === 'audio');
ok(!!sp && Math.abs(sp.duration - 11) < 0.1, 'the 11-second recording is on the timeline');

await page.click('.asset-tab:has-text("Text")');
await page.click('nav[aria-label="Text sections"] button:has-text("Captions")');
await page.waitForSelector('.captions-asset');
await page.selectOption('select[aria-label="Caption source"]', 'audio');
await page.selectOption('select[aria-label="Spoken language"]', 'en');
const t0 = Date.now();
await page.click('.captions-asset button:has-text("Generate captions")');
let maxDl = 0;
const stages = new Set();
for (;;) {
  const j = await page.evaluate(() => window.__clipora.captions.get());
  if (j.phase === 'idle') break;
  stages.add(j.label);
  if (Date.now() - t0 > 900000) break;
  await page.waitForTimeout(1000);
}
const secs = ((Date.now() - t0) / 1000).toFixed(0);
const toasts = await page.locator('.toast').allTextContents();
console.log(`took ${secs} s; stages: ${[...stages].join(' / ')}; last note: ${toasts.slice(-1)[0] ?? ''}`);
const caps = (await P()).clips.filter((c) => c.caption).sort((a, b) => a.start - b.start);
const text = caps.map((c) => c.text.content).join(' ');
console.log('heard:', text);
const words = text.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean);
const want = 'and so my fellow americans ask not what your country can do for you ask what you can do for your country'.split(' ');
const hit = want.filter((w, i) => words.includes(w)).length;
ok(caps.length > 0 && caps.every((c) => c.caption.source === 'auto'), `the speech model makes captions (${caps.length})`);
ok(hit >= want.length - 2, `it hears the words right (${hit} of ${want.length})`);
const ask = caps.find((c) => /ask not/i.test(c.text.content));
ok(!!ask && ask.start > 2 && ask.start < 7, `the words sit at the right time ("ask not" at ${ask?.start.toFixed(2)} s)`);
const w = caps.flatMap((c) => c.caption.words ?? []);
ok(w.length >= want.length - 4 && caps.every((c) => (c.caption.words ?? []).every((x, i, a) => x.t1 >= x.t0 && (i === 0 || x.t0 >= a[i - 1].t0 - 1e-6))), `each word has its own time, in order (${w.length} words)`);
ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
await browser.close();
