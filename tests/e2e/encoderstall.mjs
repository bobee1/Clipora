// Step 142 check: a video encoder that says it can encode and then gives nothing back (as iOS's web view did with
// H.264 on the iPhone simulator) no longer leaves Clipora waiting for ever.
// 1. As on iOS: H.264 in its usual form stays silent, while raw H.264 (Annex B) works. The sample project is made
//    and an H.264 export finishes, both with raw H.264 rewritten into the MP4, which then opens in the editor.
// 2. Every form of H.264 stays silent: the sample project is made with the next codec (VP9), an H.264 export says
//    the encoder stopped and to try another codec, and VP9 then works.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8869/';
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function open(silentRaw) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.addInitScript((silentRaw) => {
    const Real = window.VideoEncoder;
    window.__silent = 0;
    window.__raw = 0;
    const silent = (c) => c.codec.startsWith('avc1') && (silentRaw || c.avc?.format !== 'annexb');
    window.VideoEncoder = class extends Real {
      constructor(init) {
        let cfg = { codec: '' };
        super({ output: (c, m) => (silent(cfg) ? window.__silent++ : (cfg.avc?.format === 'annexb' && window.__raw++, init.output(c, m))), error: init.error });
        const configure = this.configure.bind(this);
        this.configure = (c) => { cfg = c; configure(c); };
        const flush = this.flush.bind(this);
        this.flush = () => (silent(cfg) ? new Promise(() => {}) : flush());
      }
    };
    window.VideoEncoder.isConfigSupported = Real.isConfigSupported.bind(Real);
  }, silentRaw);
  const warns = [];
  page.on('console', (m) => m.type() === 'warning' && warns.push(m.text()));
  page.on('pageerror', (e) => warns.push('pageerror: ' + e.message));
  await page.goto(URL + '?nosw');
  await page.waitForSelector('text=Create a new video', { timeout: 60000 });
  return { page, warns };
}
async function sample(page) {
  const t0 = Date.now();
  await page.click('text=Open a sample project');
  await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5 || /Could not/.test(window.__clipora.editor.get().toast?.text || ''), null, { timeout: 300000 });
  const st = await page.evaluate(() => ({ n: window.__clipora.editor.get().project.clips.length, videos: window.__clipora.editor.get().project.clips.filter((c) => c.kind === 'video').length, silent: window.__silent, raw: window.__raw }));
  return { ...st, secs: Math.round((Date.now() - t0) / 1000) };
}
async function exportWith(page, codec) {
  await page.evaluate(() => window.__clipora.editor.set({ toast: null }));
  if (!(await page.locator('.modal .export-grid').count())) {
    await page.click('.topbar .btn.primary');
    await page.waitForSelector('.modal .export-grid');
  }
  await page.click(`.modal .seg[aria-label="Codec"] button:text-is("${codec}")`).catch(() => {});
  await page.click('.modal .seg[aria-label="Resolution"] button:text-is("480p")').catch(() => {});
  await page.click('.modal .btn.primary:has-text("Export")');
  return page
    .waitForFunction(() => (document.querySelector('.export-files li') ? 'done' : /stopped responding\. Try another codec/.test(document.querySelector('.modal')?.textContent || '') ? 'stalled' : null), null, { timeout: 400000 })
    .then((h) => h.jsonValue(), () => 'timed out');
}

// 1. As on iOS.
{
  const { page, warns } = await open(false);
  const s = await sample(page);
  ok(s.videos === 3 && s.raw > 0, `as on iOS, the sample project is made with raw H.264 (${s.videos} videos of ${s.n} clips in ${s.secs} s; ${s.raw} raw pieces, ${s.silent} held back)`);
  ok(warns.some((w) => /H\.264 encoder \(avc1[^)]*\) gave nothing back in a quick try/.test(w)), `Clipora noticed in a quick try and moved on (${warns.find((w) => /quick try/.test(w)) || 'no note'})`);
  const before = await page.evaluate(() => window.__raw);
  const e = await exportWith(page, 'H.264');
  const after = await page.evaluate(() => window.__raw);
  ok(e === 'done' && after > before, `an H.264 export finishes with raw H.264 straight away (${e}; ${after - before} raw pieces)`);
  ok(!warns.some((w) => /pageerror/.test(w)), 'no page errors');
  await page.close();
}
// 2. Every form of H.264 silent.
{
  const { page, warns } = await open(true);
  const s = await sample(page);
  ok(s.videos === 3 && s.raw === 0, `with H.264 silent in every form, the sample project is made with the next codec (${s.videos} videos in ${s.secs} s)`);
  ok(warns.filter((w) => /quick try/.test(w) && / raw /.test(w)).length > 0, 'Clipora tried raw H.264 too before the next codec');
  const e = await exportWith(page, 'H.264');
  ok(e === 'stalled', `an H.264 export says the encoder stopped and to try another codec (${e})`);
  await page.locator('.modal .btn.primary', { hasText: 'Try again' }).click().catch(() => {});
  await page.waitForSelector('.modal .export-grid', { timeout: 10000 }).catch(() => {});
  ok((await exportWith(page, 'VP9')) === 'done', 'and with VP9 the export finishes');
  await page.close();
}
await browser.close();
