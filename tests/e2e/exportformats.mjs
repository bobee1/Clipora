// Step 106 check: MOV video, MP3 and FLAC sound.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms = 200) => page.waitForTimeout(ms);
const seg = (label, text) => `.modal .seg[aria-label="${label}"] button:text-is("${text}")`;
const partSeg = (part, label, text) => `.modal .export-part:has(.h4-title:text-is("${part}")) .seg[aria-label="${label}"] button:text-is("${text}")`;
const sw = (name) => `.modal button[role="switch"][aria-label="Export ${name}"]`;
const on = (sel) => page.getAttribute(sel, 'aria-checked').then(v => v === 'true');
const setSwitch = async (name, want) => { if ((await on(sw(name))) !== want) await page.click(sw(name)); await wait(100); };
const line = () => page.textContent('[data-testid="export-video-line"]');
const names = () => page.$$eval('.export-files li .export-file-name', ls => ls.map(l => l.textContent));
const save = async (n) => {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }).catch(() => null), page.click(`.export-files button[aria-label="Save ${n}"]`)]);
  if (!dl) return null;
  const pth = out + 'f-' + n.replace(/\s/g, '_'); await dl.saveAs(pth); return fs.readFileSync(pth);
};
// Decodes a sound file in the page; returns its length and a 2 kHz mono copy.
const decode = (buf) => page.evaluate(async (b64) => {
  const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const ab = await new OfflineAudioContext(2, 48000, 48000).decodeAudioData(u.buffer);
  const L = ab.getChannelData(0), R = ab.numberOfChannels > 1 ? ab.getChannelData(1) : L;
  const step = 24, low = []; for (let i = 0; i + step <= L.length; i += step) { let s = 0; for (let j = 0; j < step; j++) s += (L[i + j] + R[i + j]) / 2; low.push(s / step); }
  let peak = 0; for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]));
  return { secs: ab.duration, ch: ab.numberOfChannels, rate: ab.sampleRate, peak, low, raw: Array.from(L.subarray(48000, 48000 + 4800)) };
}, buf.toString('base64'));
// Best match between two 2 kHz copies, allowing up to 60 ms of shift.
const match = (a, b) => {
  let best = { r: -1, lag: 0 };
  for (let lag = -120; lag <= 120; lag++) {
    let sab = 0, saa = 0, sbb = 0;
    for (let i = 200; i < Math.min(a.length, b.length) - 200; i++) { const x = a[i], y = b[i + lag] ?? 0; sab += x * y; saa += x * x; sbb += y * y; }
    const r = sab / Math.sqrt(saa * sbb || 1); if (r > best.r) best = { r, lag };
  }
  return best;
};

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
const p = await P();
const duration = Math.max(...p.clips.map(c => c.start + c.duration));

// ---- the settings window ----
await page.click('button:has-text("Export")');
await page.waitForSelector('.modal .export-grid');
await page.waitForFunction(() => document.querySelectorAll('.modal .seg[aria-label="Codec"] button').length === 4, null, { timeout: 15000 });
await wait(1500);
ok(await page.locator(seg('Format', 'MOV')).count() === 1, 'MOV is offered as a video format');
await page.click(seg('Codec', 'VP9'));
await wait(100);
ok(await page.locator(seg('Format', 'MOV')).isDisabled(), 'VP9 cannot go in a MOV');
await page.click(seg('Codec', 'H.264'));
await page.click(seg('Format', 'MOV'));
await page.click(seg('Resolution', '480p'));
await wait(100);
ok(/^MOV · 854×480 · 30 fps · H\.264/.test(await line()), `H.264 in a MOV at 480p (${await line()})`);
await setSwitch('sound', true);
for (const f of ['WAV', 'MP3', 'FLAC']) ok(!(await page.locator(partSeg('Sound', 'Format', f)).isDisabled()), `the sound part offers ${f}`);
ok(/Plays everywhere/.test(await page.getAttribute(partSeg('Sound', 'Format', 'MP3'), 'title') || ''), 'MP3 says what it is for');
await page.click(partSeg('Sound', 'Format', 'WAV'));

// ---- MOV with sound, plus a WAV for comparing ----
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.export-files li', { timeout: 400000 });
await wait(500);
let ns = await names();
console.log('files:', ns.join(' | '), '·', await page.textContent('.modal .muted'));
const movName = ns.find(n => n.endsWith('.mov')), wavName = ns.find(n => n.endsWith('.wav'));
ok(!!movName && !!wavName, 'the export makes a .mov and a .wav');
const pcm = await page.locator('[data-testid="pcm-note"]').count() === 1;
console.log('MOV sound:', pcm ? 'PCM' : 'AAC');
ok(/H\.264/.test(await page.textContent('.modal .muted')), 'the summary names H.264');
const mov = await save(movName), wav = await save(wavName);
ok(!!mov && !!wav, 'both files can be saved');
fs.writeFileSync(out + 'f1-done.png', await page.screenshot());

// The MOV's boxes, read here.
const boxes = (buf, from, to) => { const r = []; for (let i = from; i + 8 <= to;) { let sz = buf.readUInt32BE(i); const t = buf.toString('latin1', i + 4, i + 8); if (sz === 1) sz = Number(buf.readBigUInt64BE(i + 8)); if (sz < 8) break; r.push({ t, at: i, sz }); i += sz; } return r; };
const top = boxes(mov, 0, mov.length);
console.log('MOV boxes:', top.map(b => b.t).join(' '));
ok(top[0]?.t === 'ftyp' && mov.toString('latin1', 8, 12) === 'qt  ', 'the file is a QuickTime MOV (brand qt)');
const moovAt = top.findIndex(b => b.t === 'moov'), mdatAt = top.findIndex(b => b.t === 'mdat');
ok(moovAt > 0 && mdatAt > moovAt, 'its index comes before the media, so it starts playing at once');
const moov = top[moovAt];
const traks = boxes(mov, moov.at + 8, moov.at + moov.sz).filter(b => b.t === 'trak');
const kinds = traks.map(t => { const s = mov.toString('latin1', t.at, t.at + t.sz); return s.includes('vide') && s.includes('avc1') ? 'avc1' : s.includes('soun') ? (s.includes('mp4a') ? 'mp4a' : s.includes('sowt') || s.includes('lpcm') || s.includes('ipcm') || s.includes('twos') ? 'pcm' : 'sound?') : '?'; });
console.log('tracks:', kinds.join(' '));
ok(kinds.includes('avc1'), 'it has an H.264 video track');
ok(kinds.includes(pcm ? 'pcm' : 'mp4a'), `it has a ${pcm ? 'PCM' : 'AAC'} sound track`);
const mvhd = mov.indexOf('mvhd', moov.at);
const scale = mov.readUInt32BE(mvhd + 16), dur = mov.readUInt32BE(mvhd + 20);
ok(Math.abs(dur / scale - duration) < 0.15, `it lasts as long as the timeline (${(dur / scale).toFixed(2)} s vs ${duration.toFixed(2)} s)`);

// The browser decodes its pictures and its sound: the MOV is read back with the app's own reader.
const back = await page.evaluate(async (b64) => {
  const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return await window.__clipora.debug.readMedia(new Blob([u], { type: 'video/quicktime' }), 6);
}, mov.toString('base64')).catch(e => ({ error: String(e) }));
console.log('read back:', JSON.stringify({ ...back, low: undefined }).slice(0, 300));
ok(!back.error && back.w === 854 && back.h === 480, `the MOV's pictures decode at 854×480 (${back.w}×${back.h})`);
ok(back.sd > 10, `its frame at 6 s is a real picture (spread ${back.sd?.toFixed(0)})`);
ok(back.frames >= Math.round(duration * 30) - 2, `it holds every frame (${back.frames} for ${duration.toFixed(2)} s at 30 fps)`);
const w = await decode(wav);
if (back.low) {
  const m = match(w.low, back.low);
  ok(m.r > 0.98 && Math.abs(m.lag) <= 2, `its sound matches the WAV (likeness ${m.r.toFixed(3)}, shift ${m.lag / 2} ms)`);
}

// ---- MP3 and FLAC alone ----
const soundOnly = async (fmt) => {
  await page.click('.modal button:has-text("Change settings")');
  await page.waitForSelector('.modal .export-grid');
  await setSwitch('video', false);
  await page.click(partSeg('Sound', 'Format', fmt));
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal audio.export-preview-audio', { timeout: 200000 });
  await wait(300);
  const n = await names();
  return { n, file: await save(n[0]) };
};
const t0 = Date.now();
const mp3 = await soundOnly('MP3');
console.log('mp3 took', ((Date.now() - t0) / 1000).toFixed(1), 's');
ok(mp3.n.length === 1 && mp3.n[0].endsWith('.mp3'), `sound as MP3 makes one .mp3 (${mp3.n.join(', ')})`);
const b = mp3.file;
ok(!!b && (b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)), 'the file is an MP3');
const m3 = await decode(b);
ok(Math.abs(m3.secs - w.secs) < 0.08, `the MP3 lasts as long as the WAV (${m3.secs.toFixed(3)} s vs ${w.secs.toFixed(3)} s)`);
const mm = match(w.low, m3.low);
ok(mm.r > 0.97 && Math.abs(mm.lag) <= 4, `the MP3 sounds like the WAV (likeness ${mm.r.toFixed(3)}, shift ${mm.lag / 2} ms)`);
const kbps = b.length * 8 / m3.secs / 1000;
ok(kbps > 150 && kbps < 230, `the MP3 is about 192 kbps (${kbps.toFixed(0)})`);
ok(m3.ch === 2, 'the MP3 is stereo');

const flac = await soundOnly('FLAC');
ok(flac.n.length === 1 && flac.n[0].endsWith('.flac'), `sound as FLAC makes one .flac (${flac.n.join(', ')})`);
const fb = flac.file;
ok(!!fb && fb.toString('latin1', 0, 4) === 'fLaC', 'the file is a FLAC');
const fl = await decode(fb);
ok(Math.abs(fl.secs - w.secs) < 0.01, `the FLAC lasts exactly as long as the WAV (${fl.secs.toFixed(4)} s vs ${w.secs.toFixed(4)} s)`);
let maxd = 0; for (let i = 0; i < w.raw.length; i++) maxd = Math.max(maxd, Math.abs(w.raw[i] - fl.raw[i]));
ok(maxd <= 2 / 32768, `the FLAC keeps every sample of the WAV (largest difference ${(maxd * 32768).toFixed(2)} steps)`);
ok(fb.length < wav.length * 0.9, `the FLAC is smaller than the WAV (${(fb.length / 1e6).toFixed(2)} MB vs ${(wav.length / 1e6).toFixed(2)} MB)`);
ok(fl.ch === 2 && fl.rate === 48000, 'the FLAC is 48 kHz stereo');

// The choices are remembered.
await page.click('.modal button[aria-label="Close"]');
await page.click('button:has-text("Export")');
await page.waitForSelector('.modal .export-grid');
await wait(1500);
ok(await on(partSeg('Sound', 'Format', 'FLAC')), 'the window remembers FLAC');
await setSwitch('video', true);
await wait(100);
ok(/^MOV/.test(await line()), `and MOV (${await line()})`);
await page.click('.modal button[aria-label="Close"]');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
