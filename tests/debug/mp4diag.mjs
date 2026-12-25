// Debug script (not a check): what the browser's H.264 encoder gives, and what Clipora's MP4 export holds.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('../e2e/engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('console', (m) => console.log('console: ' + m.text().slice(0, 300)));
await page.goto(URL);
await page.waitForFunction(() => !!window.__clipora, null, { timeout: 60000 });
const raw = await page.evaluate(async () => {
  const out = [];
  const hex = (b) => Array.from(new Uint8Array(b).subarray(0, 40)).map((x) => x.toString(16).padStart(2, '0')).join('');
  for (const [codec, extra] of [['avc1.42001f', { avc: { format: 'avc' } }], ['avc1.640028', { avc: { format: 'avc' } }], ['avc1.42001f', { avc: { format: 'annexb' } }]]) {
    const cfg = { codec, width: 1280, height: 720, bitrate: 4e6, framerate: 30, ...extra };
    const sup = await VideoEncoder.isConfigSupported(cfg).catch((e) => ({ supported: 'threw ' + e }));
    const r = { codec, extra, supported: sup.supported, chunks: [] };
    if (sup.supported === true) {
      await new Promise((done) => {
        const enc = new VideoEncoder({
          output: (c, m) => {
            const b = new Uint8Array(c.byteLength); c.copyTo(b);
            if (m?.decoderConfig) r.dc = { codec: m.decoderConfig.codec, w: m.decoderConfig.codedWidth, h: m.decoderConfig.codedHeight, dw: m.decoderConfig.displayAspectWidth, desc: m.decoderConfig.description ? hex(m.decoderConfig.description) : null };
            r.chunks.push(`${c.type[0]}${c.timestamp} ${hex(b).slice(0, 16)}`);
          },
          error: (e) => { r.err = String(e); done(); },
        });
        enc.configure(cfg);
        const cv = new OffscreenCanvas(1280, 720); const g = cv.getContext('2d');
        for (let i = 0; i < 6; i++) { g.fillStyle = `hsl(${i * 50},70%,50%)`; g.fillRect(0, 0, 1280, 720); const f = new VideoFrame(cv, { timestamp: i * 33333 }); enc.encode(f, { keyFrame: i === 0 }); f.close(); }
        enc.flush().then(done, (e) => { r.err = String(e); done(); });
      });
    }
    out.push(r);
  }
  return out;
});
for (const r of raw) console.log('raw: ' + JSON.stringify(r));
await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(1000);
await page.click('button:has-text("Export")');
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.modal video.export-preview', { timeout: 400000 });
const res = await page.evaluate(async () => {
  const v = document.querySelector('.modal video');
  const buf = new Uint8Array(await (await fetch(v.src)).arrayBuffer());
  const s = (o, n) => String.fromCharCode(...buf.subarray(o, o + n));
  const u32 = (o) => (buf[o] << 24 | buf[o + 1] << 16 | buf[o + 2] << 8 | buf[o + 3]) >>> 0;
  const boxes = [];
  const walk = (o, end, depth) => {
    while (o + 8 <= end) {
      const size = u32(o), type = s(o + 4, 4);
      if (size < 8) break;
      let info = '';
      if (type === 'tkhd') info = ` w ${u32(o + size - 8) / 65536} h ${u32(o + size - 4) / 65536}`;
      if (type === 'avc1' || type === 'hvc1') { info = ` w ${buf[o + 32] << 8 | buf[o + 33]} h ${buf[o + 34] << 8 | buf[o + 35]}`; walk(o + 86, o + size, depth + 1); }
      if (type === 'avcC') info = ' ' + Array.from(buf.subarray(o + 8, Math.min(o + size, o + 48))).map((x) => x.toString(16).padStart(2, '0')).join('');
      if (type === 'mdat') info = ' first ' + Array.from(buf.subarray(o + 8, o + 16)).map((x) => x.toString(16).padStart(2, '0')).join('');
      boxes.push(`${'  '.repeat(depth)}${type} ${size}${info}`);
      if (['moov', 'trak', 'mdia', 'minf', 'stbl', 'stsd'].includes(type)) walk(o + (type === 'stsd' ? 16 : 8), o + size, depth + 1);
      o += size;
    }
  };
  walk(0, buf.length, 0);
  return { size: buf.length, vw: v.videoWidth, vh: v.videoHeight, dur: v.duration, boxes, text: document.querySelector('.modal')?.textContent?.slice(0, 200) };
});
console.log('export: ' + JSON.stringify({ size: res.size, vw: res.vw, vh: res.vh, dur: res.dur, text: res.text }));
for (const b of res.boxes) console.log('box: ' + b);
await browser.close();
