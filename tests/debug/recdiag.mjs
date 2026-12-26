// Debug: does a MediaRecorder started 3 s after the microphone opened make a file of the recorded length, and
// where does its sound begin? Tries the stream itself and a clone of its track.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('../e2e/engine.cjs');
const URL = process.argv[2] || process.env.URL || 'http://localhost:8869/';
const b = await chromium.launch();
const ctx = await b.newContext({ permissions: ['microphone'] });
const page = await ctx.newPage();
await page.goto(URL);
await page.waitForTimeout(1500);
for (const mode of ['stream', 'clone']) {
  const r = await page.evaluate(async (mode) => {
    const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    await new Promise((r) => setTimeout(r, 3000));
    const src = mode === 'clone' ? new MediaStream(s.getAudioTracks().map((t) => t.clone())) : s;
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
    const rec = new MediaRecorder(src, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.start(250);
    const t0 = performance.now();
    await new Promise((r) => setTimeout(r, 2000));
    const done = new Promise((r) => (rec.onstop = r));
    rec.stop();
    await done;
    const took = (performance.now() - t0) / 1000;
    s.getTracks().forEach((t) => t.stop());
    src.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunks, { type: rec.mimeType });
    const ac = new AudioContext();
    const buf = await ac.decodeAudioData(await blob.arrayBuffer());
    const d = buf.getChannelData(0);
    let first = -1;
    for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > 0.01) { first = i / buf.sampleRate; break; }
    let last = -1;
    for (let i = d.length - 1; i >= 0; i--) if (Math.abs(d[i]) > 0.01) { last = i / buf.sampleRate; break; }
    return { mode, mime: rec.mimeType, took: took.toFixed(2), bytes: blob.size, decoded: buf.duration.toFixed(2), soundFrom: first.toFixed(2), soundTo: last.toFixed(2) };
  }, mode);
  console.log('rec ' + JSON.stringify(r));
}
console.log('ended ' + JSON.stringify(await page.evaluate(() => {
  const c = document.createElement('canvas'); c.getContext('2d').fillRect(0, 0, 10, 10);
  const st = c.captureStream(30);
  let heard = 0;
  st.getVideoTracks()[0].addEventListener('ended', () => heard++);
  st.getVideoTracks()[0].dispatchEvent(new Event('ended'));
  return { heard, same: st.getVideoTracks()[0] === st.getVideoTracks()[0] };
})));
await b.close();
