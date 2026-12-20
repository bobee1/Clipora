// Fixes from testing the live site (2026-12-20): text to speech where the host answers missing files with the app's
// page (Cloudflare Pages), including a bad copy kept in the browser by the earlier build; clips on whole frames; the
// note when an MP4's sound has to be Opus.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 120000 });

await page.goto(URL);
// What the earlier build could leave behind on such a host: the app's own page kept as a voice file.
const voiceUrl = new globalThis.URL('models/onnx-community/Supertonic-TTS-ONNX/voices/F1.bin', URL).href;
await page.evaluate(async (u) => {
  const c = await caches.open('clipora-voices');
  await c.put(u, new Response('<!doctype html><html><head></head><body>' + 'x'.repeat(1400) + '</body></html>', { headers: { 'content-type': 'text/html' } }));
}, voiceUrl);

await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
await idle();
await page.waitForTimeout(800);

// ---- whole frames ----
let p = await P();
const off = p.clips.filter((c) => Math.abs(c.duration * p.fps - Math.round(c.duration * p.fps)) > 1e-6 || Math.abs(c.start * p.fps - Math.round(c.start * p.fps)) > 1e-6);
ok(off.length === 0, `every clip of the sample starts and ends on a whole frame (${off.map((c) => `${c.name} ${c.start}+${c.duration}`).join(', ') || 'all'})`);
const tc = await page.locator('text=/\\d\\d:\\d\\d:\\d\\d \\/ \\d\\d:\\d\\d:\\d\\d/').first().textContent();
ok(/\/ 00:15:00$/.test(tc.trim()), `the sample is exactly 15 seconds long (${tc.trim()})`);

// ---- text to speech with the bad copy in the cache ----
const textId = p.clips.find((c) => c.kind === 'text').id;
const tStart = p.clips.find((c) => c.id === textId).start;
await page.evaluate((t) => window.__clipora.seek(t + 0.2), tStart);
await page.click(`[data-clip="${textId}"]`, { position: { x: 8, y: 20 } });
await page.waitForTimeout(300);
await page.click('.insp-tab:has-text("Text to speech")');
await page.waitForSelector('[data-testid=tts-section]');
await page.click('.tts-voice[data-voice="F1"]');
await page.click('.tts-go');
await page.waitForFunction(() => window.__clipora.tts.get().phase === 'working', null, { timeout: 10000 }).catch(() => {});
await page.waitForFunction(() => window.__clipora.tts.get().phase === 'idle', null, { timeout: 600000 });
await idle();
p = await P();
const speech = p.clips.find((c) => c.kind === 'audio' && c.tts);
const toast = (await page.locator('.toast').allTextContents()).join(' ');
ok(!!speech && speech.duration > 0.5, `text to speech works with the voice from Hugging Face (${toast || 'no note'})`);
ok(!!speech && Math.abs(speech.duration * p.fps - Math.round(speech.duration * p.fps)) < 1e-6, 'the speech clip is a whole number of frames');
const cached = await page.evaluate(async (u) => {
  const c = await caches.open('clipora-voices');
  const r = await c.match(u);
  return r ? r.headers.get('content-type') : null;
}, voiceUrl);
ok(cached === null, 'the page kept by mistake as a voice file is thrown away');

// ---- the Opus note ----
const aac = await page.evaluate(async () => (await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 })).supported);
await page.click('button:has-text("Export")');
await page.waitForTimeout(400);
await page.locator('[role="radio"]:has-text("480p")').first().click();
await page.locator('.modal button:has-text("Export"), [role="dialog"] button:has-text("Export")').last().click();
await page.waitForSelector('video.export-preview', { timeout: 300000 });
const opus = await page.locator('[data-testid="opus-note"]').count();
ok(aac ? opus === 0 : opus === 1, aac ? 'with AAC available there is no Opus note' : 'this browser has no AAC encoder, so the result says the sound is Opus and where it may not play');

ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
await browser.close();
