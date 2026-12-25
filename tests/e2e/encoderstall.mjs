// Step 142 check: an H.264 encoder that says it can encode and then gives nothing back (as iOS's web view did on the
// iPhone simulator) no longer leaves Clipora waiting for ever. Here H.264 is made to take frames and stay silent:
// the sample project is still made (with the next codec, VP9); an H.264 export says it stalled and to try another
// codec, and VP9 then works.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8869/';
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.addInitScript(() => {
  const Real = window.VideoEncoder;
  window.__silent = 0;
  window.VideoEncoder = class extends Real {
    constructor(init) {
      let codec = '';
      super({ output: (c, m) => (codec.startsWith('avc1') ? window.__silent++ : init.output(c, m)), error: init.error });
      const configure = this.configure.bind(this);
      this.configure = (c) => { codec = c.codec; configure(c); };
      const flush = this.flush.bind(this);
      this.flush = () => (codec.startsWith('avc1') ? new Promise(() => {}) : flush());
    }
  };
  window.VideoEncoder.isConfigSupported = Real.isConfigSupported.bind(Real);
});
const warns = [];
page.on('console', (m) => m.type() === 'warning' && warns.push(m.text()));
await page.goto(URL + '?nosw');
await page.waitForSelector('text=Create a new video', { timeout: 60000 });
const t0 = Date.now();
await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5 || /Could not/.test(window.__clipora.editor.get().toast?.text || ''), null, { timeout: 300000 });
const st = await page.evaluate(() => ({ n: window.__clipora.editor.get().project.clips.length, toast: window.__clipora.editor.get().toast?.text, silent: window.__silent }));
ok(st.n >= 5, `the sample project is made though H.264 stays silent (${st.n} clips in ${((Date.now() - t0) / 1000).toFixed(0)} s; ${st.silent} H.264 pieces held back)`);
ok(warns.some((w) => /H\.264 encoder stopped responding\..*Trying the next codec/.test(w)), `Clipora noticed and moved on (${warns.find((w) => /stopped responding/.test(w)) || 'no note'})`);
// the export dialog with H.264 asked for: it says so and suggests another codec, which then works
await page.evaluate(() => window.__clipora.editor.set({ toast: null }));
await page.click('.topbar .btn.primary');
await page.waitForSelector('.modal .export-grid');
await page.click('.modal .seg[aria-label="Codec"] button:text-is("H.264")').catch(() => {});
await page.click('.modal .seg[aria-label="Resolution"] button:text-is("480p")').catch(() => {});
await page.click('.modal .btn.primary:has-text("Export")');
const said = await page.waitForFunction(() => /stopped responding\. Try another codec/.test(document.querySelector('.modal')?.textContent || ''), null, { timeout: 120000 }).then(() => true, () => false);
ok(said, 'an H.264 export that stalls says so and suggests another codec');
await page.locator('.modal button', { hasText: /Back|Try again|Change settings/ }).first().click({ timeout: 5000 }).catch(() => {});
await page.waitForSelector('.modal .export-grid', { timeout: 10000 }).catch(() => {});
await page.click('.modal .seg[aria-label="Codec"] button:text-is("VP9")').catch(() => {});
await page.click('.modal .btn.primary:has-text("Export")');
const done = await page.waitForSelector('.export-files li', { timeout: 400000 }).then(() => true, () => false);
ok(done, 'and with VP9 the export finishes');
await browser.close();
