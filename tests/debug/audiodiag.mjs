// Debug script (not a check): whether the browser's sound runs here (AudioContext clock, an <audio> element).
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('../e2e/engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
await page.goto(URL);
await page.waitForFunction(() => !!window.__clipora, null, { timeout: 60000 });
await page.click('body');
const r = await page.evaluate(async () => {
  const out = {};
  for (const opts of [{}, { sampleRate: 48000 }, { latencyHint: 'interactive', sampleRate: 48000 }]) {
    const ac = new AudioContext(opts);
    const s0 = ac.state;
    await Promise.race([ac.resume(), new Promise((r) => setTimeout(r, 1500))]);
    const t0 = ac.currentTime;
    await new Promise((r) => setTimeout(r, 1000));
    out[JSON.stringify(opts)] = { s0, s1: ac.state, t0, t1: ac.currentTime, rate: ac.sampleRate, out: ac.destination.maxChannelCount };
    await ac.close();
  }
  const sr = 44100, n = sr * 3, b = new ArrayBuffer(44 + n * 2), v = new DataView(b);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin(i / 10) * 8000, true);
  const a = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' })));
  let err = null;
  await a.play().catch((e) => (err = String(e)));
  await new Promise((r) => setTimeout(r, 1200));
  out.audioElement = { err, t: a.currentTime, paused: a.paused, ready: a.readyState };
  return out;
});
console.log('audio: ' + JSON.stringify(r));
await browser.close();
