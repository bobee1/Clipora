// Step 15 check: export settings — codecs, formats, bit rates, sound-only files, GIF, captions and the cover.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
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
const estimate = () => page.textContent('[data-testid="export-estimate"]');
const mb = (s) => { const m = s.match(/About ([\d.]+) (MB|KB)/); return m ? (+m[1]) * (m[2] === 'MB' ? 1 : 0.001) : NaN; };

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
let p = await P();
const duration = Math.max(...p.clips.map(c => c.start + c.duration));
const textClip = p.clips.find(c => c.kind === 'text');

// ---- the settings window ----
await page.click('button:has-text("Export")');
await page.waitForSelector('.modal .export-grid');
for (const n of ['video', 'sound', 'gif', 'captions']) ok(await page.locator(sw(n)).count() === 1, `there is a ${n} switch`);
ok(await on(sw('video')) && !(await on(sw('sound'))) && !(await on(sw('gif'))), 'video is on by default, the rest off');
for (const r of ['480p', '720p', '1080p', '2K', '4K']) ok(await page.locator(seg('Resolution', r)).count() === 1, `resolution ${r} is offered`);
ok(await on(seg('Resolution', '1080p')), '1080p is the default');
await page.waitForFunction(() => document.querySelectorAll('.modal .seg[aria-label="Codec"] button').length === 4, null, { timeout: 15000 });
await wait(1500); // codec probing
const codecState = await page.$$eval('.modal .seg[aria-label="Codec"] button', bs => bs.map(b => `${b.textContent}:${b.disabled ? 'off' : 'on'}`));
console.log('codecs here:', codecState.join(' '));
ok(codecState.includes('H.264:on') && codecState.includes('VP9:on'), 'H.264 and VP9 can be picked');
const hevc = await page.locator(seg('Codec', 'HEVC'));
if (await hevc.isDisabled()) ok(/can't make HEVC/.test(await hevc.getAttribute('title')), 'an unavailable codec says why');
ok(/^MP4 · 1920×1080 · 30 fps · H\.264 · 7\.\d Mbps/.test(await line()), `the summary line shows the default (${await line()})`);
ok(await page.locator(seg('Format', 'WEBM')).isDisabled(), 'H.264 cannot go in WebM');

// Bit rate levels change the size estimate.
const sizes = {};
for (const l of ['Lower', 'Recommended', 'Higher']) { await page.click(seg('Bit rate', l)); await wait(100); sizes[l] = mb(await estimate()); }
console.log('estimates', sizes);
ok(sizes.Lower < sizes.Recommended && sizes.Recommended < sizes.Higher, 'lower and higher bit rates change the size estimate');
await page.click(seg('Bit rate', 'Custom'));
await page.fill('.modal input[aria-label="Custom bit rate in Mbps"]', '3');
await wait(100);
ok(/· 3\.0 Mbps/.test(await line()), 'a custom bit rate is used');
const est3 = mb(await estimate());
ok(Math.abs(est3 - duration * 3.192 / 8) < 0.6, `the estimate follows the custom rate (${est3} MB)`);
await page.click(seg('Bit rate', 'Recommended'));

// VP9 in WebM at 480p.
await page.click(seg('Codec', 'VP9'));
await page.click(seg('Format', 'WEBM'));
await page.click(seg('Resolution', '480p'));
await wait(100);
ok(/^WEBM · 854×480 · 30 fps · VP9/.test(await line()), `VP9 WebM at 480p (${await line()})`);

// Sound, GIF and captions.
await setSwitch('sound', true);
ok(await page.locator(partSeg('Sound', 'Format', 'WAV')).count() === 1, 'the sound part offers WAV');
const aacOff = await page.locator(partSeg('Sound', 'Format', 'AAC')).isDisabled();
console.log('AAC here:', aacOff ? 'no' : 'yes');
await page.click(partSeg('Sound', 'Format', 'WAV'));
await setSwitch('gif', true);
await page.click(partSeg('GIF', 'Resolution', '240p'));
ok(/426×240 · 10 fps/.test(await page.textContent('.modal .export-part:has(.h4-title:text-is("GIF")) .export-line')), 'the GIF is 426×240 at 10 fps');
await setSwitch('captions', true);
await page.click(partSeg('Captions', 'Format', 'SRT'));

// Cover.
await page.waitForSelector('[data-testid="export-cover"]', { timeout: 15000 });
ok(true, 'the cover picture shows');
await page.click('.modal button:has-text("Edit cover")');
await page.waitForSelector('[data-testid=cover-dialog]');
await page.fill('[data-testid=cover-dialog] input[aria-label="Cover frame value"]', '6');
await page.press('[data-testid=cover-dialog] input[aria-label="Cover frame value"]', 'Enter');
await wait(300);
await page.click('[data-testid=cover-dialog] button:has-text("Done")');
await wait(600);
ok(Math.abs(((await P()).cover?.t ?? 0) - 6) < 0.05, 'choosing a cover frame saves it in the project');
ok(/Cover · 6\.0s/.test(await page.textContent('.export-cover-tag')), 'the cover shows its time');
await page.screenshot({ path: out + 'x1-settings.png' });

// Settings are remembered.
await page.click('.modal button[aria-label="Close"]');
await page.click('button:has-text("Export")');
await page.waitForSelector('.modal .export-grid');
await wait(1500);
ok(await on(seg('Resolution', '480p')) && await on(seg('Codec', 'VP9')) && await on(sw('gif')) && await on(sw('sound')), 'the window remembers the last settings');
ok(Math.abs(((await P()).cover?.t ?? 0) - 6) < 0.05, 'the cover is kept');

// ---- export everything ----
const e0 = Date.now();
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.modal video.export-preview', { timeout: 400000 });
console.log('export', ((Date.now() - e0) / 1000).toFixed(1), 's:', await page.textContent('.modal .muted'));
const names = await page.$$eval('.export-files li .export-file-name', ls => ls.map(l => l.textContent));
console.log('files:', names.join(' | '));
ok(names.length === 5, 'five files: video, sound, GIF, captions and cover');
ok(names.some(n => n.endsWith('.webm')) && names.some(n => n.endsWith('.wav')) && names.some(n => n.endsWith('.gif')) && names.some(n => n.endsWith('.srt')) && names.some(n => n.endsWith('cover.jpg')), 'each file has the right type');
ok(/VP9/.test(await page.textContent('.modal .muted')), 'the summary names VP9');
ok(await page.locator('.export-files button[aria-label^="Save "]').count() === 5, 'each file has a Save button');

const info = await page.evaluate(async (dur) => {
  const v = document.querySelector('.modal video.export-preview');
  const vb = await (await fetch(v.src)).blob();
  if (!v.videoWidth) await new Promise(r => v.addEventListener('loadeddata', r, { once: true }));
  // The WebM's frame at the cover time.
  v.currentTime = 6.05;
  await new Promise(r => v.addEventListener('seeked', r, { once: true }));
  const avg = (src, w, h) => { const c = document.createElement('canvas'); c.width = 64; c.height = 36; const g = c.getContext('2d'); g.drawImage(src, 0, 0, 64, 36); return Array.from(g.getImageData(0, 0, 64, 36).data); };
  const vpx = avg(v);
  return { type: vb.type, size: vb.size, w: v.videoWidth, h: v.videoHeight, vpx };
}, duration);
ok(info.type === 'video/webm' && info.w === 854 && info.h === 480, `the video is a 854×480 WebM (${info.type} ${info.w}×${info.h})`);
fs.writeFileSync(out + 'x2-done.png', await page.screenshot());

// Read each file through its Save button (a download in an ordinary browser tab).
const files = {};
for (const n of names) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), page.click(`.export-files button[aria-label="Save ${n}"]`)]);
  if (dl) { const pth = out + 'x-' + n.replace(/\s/g, '_'); await dl.saveAs(pth); files[n] = fs.readFileSync(pth); }
  await wait(300);
}
ok(Object.keys(files).length === 5, `every file can be saved (${Object.keys(files).length})`);
ok(/Saved /.test(await page.textContent('.modal .note').catch(() => '')), 'saving says so');

const wav = files[names.find(n => n.endsWith('.wav'))];
if (wav) {
  const rate = wav.readUInt32LE(24), ch = wav.readUInt16LE(22), bits = wav.readUInt16LE(34), data = wav.readUInt32LE(40);
  const secs = data / (rate * ch * bits / 8);
  ok(wav.toString('ascii', 0, 4) === 'RIFF' && wav.toString('ascii', 8, 12) === 'WAVE' && rate === 48000 && ch === 2 && bits === 16, 'the WAV is 48 kHz stereo 16-bit');
  ok(Math.abs(secs - duration) < 0.1, `the WAV lasts as long as the timeline (${secs.toFixed(2)} s vs ${duration.toFixed(2)} s)`);
  let peak = 0; for (let i = 44; i < wav.length; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
  ok(peak > 1000, `the WAV has sound (peak ${peak})`);
}
const gif = files[names.find(n => n.endsWith('.gif'))];
if (gif) {
  fs.writeFileSync(out + 'x3.gif', gif);
  let frames = 0; for (let i = 0; i < gif.length - 3; i++) if (gif[i] === 0x21 && gif[i + 1] === 0xf9 && gif[i + 2] === 4) frames++;
  ok(gif.toString('ascii', 0, 6) === 'GIF89a' && gif.readUInt16LE(6) === 426 && gif.readUInt16LE(8) === 240, 'the GIF is a 426×240 GIF89a');
  ok(Math.abs(frames - Math.round(duration * 10)) <= 1, `the GIF has ${frames} frames for ${duration.toFixed(2)} s at 10 fps`);
  ok(gif.includes(Buffer.from('NETSCAPE2.0')), 'the GIF loops');
  // The browser decodes it and its picture matches the timeline.
  const g = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/gif;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; let sum = 0, sq = 0; for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; sum += l; sq += l * l; }
    const n = d.length / 4; return { w: img.naturalWidth, h: img.naturalHeight, mean: sum / n, sd: Math.sqrt(sq / n - (sum / n) ** 2) };
  }, gif.toString('base64'));
  ok(g.w === 426 && g.h === 240 && g.sd > 10, `the browser decodes the GIF with a real picture (mean ${g.mean.toFixed(0)}, spread ${g.sd.toFixed(0)})`);
}
const srt = files[names.find(n => n.endsWith('.srt'))]?.toString('utf8') ?? '';
console.log('srt:', JSON.stringify(srt.slice(0, 120)));
ok(/^1\n\d\d:\d\d:\d\d,\d{3} --> \d\d:\d\d:\d\d,\d{3}\n/.test(srt) && srt.includes(textClip.text.content.trim().split('\n')[0]), 'the SRT has the title with its times');
const cover = files[names.find(n => n.endsWith('cover.jpg'))];
if (cover) {
  const c = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/jpeg;base64,' + b64; await img.decode();
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 36; cv.getContext('2d').drawImage(img, 0, 0, 64, 36);
    return { w: img.naturalWidth, h: img.naturalHeight, px: Array.from(cv.getContext('2d').getImageData(0, 0, 64, 36).data) };
  }, cover.toString('base64'));
  let diff = 0; for (let i = 0; i < c.px.length; i += 4) diff += Math.abs(c.px[i] - info.vpx[i]) + Math.abs(c.px[i + 1] - info.vpx[i + 1]) + Math.abs(c.px[i + 2] - info.vpx[i + 2]);
  diff /= c.px.length / 4 * 3;
  ok(c.w === 854 && c.h === 480, 'the cover is a 854×480 JPEG');
  ok(diff < 12, `the cover matches the video's frame at 6 s (mean difference ${diff.toFixed(1)})`);
  fs.writeFileSync(out + 'x4-cover.jpg', cover);
}

// ---- sound only ----
await page.click('.modal button:has-text("Change settings")');
await page.waitForSelector('.modal .export-grid');
await setSwitch('video', false); await setSwitch('gif', false); await setSwitch('captions', false);
const opusOk = !(await page.locator(partSeg('Sound', 'Format', 'Opus')).isDisabled());
await page.click(partSeg('Sound', 'Format', opusOk ? 'Opus' : 'WAV'));
await setSwitch('sound', false);
ok(/Turn on at least one/.test(await estimate()) && await page.locator('.modal .btn.primary:has-text("Export")').isDisabled(), 'with everything off, Export waits for a choice');
await setSwitch('sound', true);
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.modal audio.export-preview-audio', { timeout: 120000 });
const only = await page.$$eval('.export-files li .export-file-name', ls => ls.map(l => l.textContent));
ok(only.length === 1 && only[0].endsWith(opusOk ? '.webm' : '.wav'), `sound alone makes one file (${only.join(', ')})`);
ok(await page.locator('.modal .btn.primary:has-text("Save sound")').count() === 1, 'the main button saves the sound');
const dec = await page.evaluate(async () => {
  const a = document.querySelector('.modal audio');
  const buf = await (await fetch(a.src)).arrayBuffer();
  const ctx = new OfflineAudioContext(2, 48000, 48000);
  const ab = await ctx.decodeAudioData(buf);
  let peak = 0; const d = ab.getChannelData(0); for (let i = 0; i < d.length; i += 7) peak = Math.max(peak, Math.abs(d[i]));
  return { secs: ab.duration, peak };
});
ok(Math.abs(dec.secs - duration) < 0.2 && dec.peak > 0.03, `the ${opusOk ? 'Opus' : 'WAV'} file decodes to the whole timeline with sound (${dec.secs.toFixed(2)} s, peak ${dec.peak.toFixed(2)})`);

// ---- H.264 MP4 still works, with the default settings back ----
await page.click('.modal button:has-text("Change settings")');
await page.waitForSelector('.modal .export-grid');
await setSwitch('video', true); await setSwitch('sound', false);
await page.click(seg('Codec', 'H.264'));
await wait(100);
ok(/^MP4 · 854×480 · 30 fps · H\.264/.test(await line()), 'switching back to H.264 goes back to MP4');
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
const mp4 = await page.evaluate(async () => { const v = document.querySelector('.modal video'); const b = await (await fetch(v.src)).blob(); if (!v.videoWidth) await new Promise(r => v.addEventListener('loadeddata', r, { once: true })); return { type: b.type, w: v.videoWidth, d: v.duration }; });
ok(mp4.type === 'video/mp4' && mp4.w === 854 && Math.abs(mp4.d - duration) < 0.2, `the H.264 MP4 plays (${mp4.w} wide, ${mp4.d.toFixed(2)} s)`);
ok(/H\.264/.test(await page.textContent('.modal .muted')), 'its summary names H.264');
await page.click('.modal button[aria-label="Close"]');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
