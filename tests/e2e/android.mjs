// Step 140 check: Clipora for Android (Capacitor, mobile/). Two ways to run it:
// - ANDROID=1: the real app on an Android phone or emulator found by adb (the app installed and its WebView
//   debuggable, as in a test build). Saved files are read back from the phone's Downloads > Clipora.
// - otherwise: the built editor in Chromium at a phone's size (URL as the first argument), with a stand-in for the
//   app's bridge (window.Capacitor) that keeps what the page hands over, to check the page's side alone.
// It checks: the app opens the editor from its own files (and notes whether the WebView isolates it); Settings
// says it's the Android app with its version and that it works offline; there's no Install app button; Record offers
// the camera only; the sample plays; an export is saved as an MP4 in Downloads > Clipora; a project is
// saved as a .clipora file; Share hands the video to Android's share sheet; web links leave the app.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const version = JSON.parse(fs.readFileSync(path.join(here, '../../mobile/package.json'), 'utf8')).version;
const DEVICE = process.env.ANDROID === '1';
const PKG = 'app.clipora.editor';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const errs = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let page, device, browser;
const sh = async (cmd) => (await device.shell(cmd)).toString();
if (DEVICE) {
  const [d] = await pw._android.devices();
  if (!d) throw new Error('No Android device found by adb');
  device = d;
  console.log(`device: ${d.model()} (Android ${(await sh('getprop ro.build.version.release')).trim()})`);
  await sh(`rm -rf /sdcard/Download/Clipora`);
  await sh(`am force-stop ${PKG}`);
  await sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
  const wv = await device.webView({ pkg: PKG }, { timeout: 90000 });
  page = await wv.page();
} else {
  const URL = process.argv[2] || 'http://localhost:8869/';
  browser = await pw.chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript((v) => {
    // stands in for the app's bridge and its ClipFiles plugin
    const files = new Map();
    window.__android = { saved: [], shared: [], calls: [] };
    let n = 0;
    window.Capacitor = {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
      nativePromise: async (plugin, method, o = {}) => {
        window.__android.calls.push(`${plugin}.${method}`);
        if (plugin !== 'ClipFiles') throw new Error('no plugin');
        if (method === 'info') return { version: v, android: '14', webview: '131.0', build: 'test' };
        if (method === 'begin') { const id = `0000000${++n}-0000-0000-0000-000000000000`.slice(-36); files.set(id, { name: o.name, parts: [] }); return { id }; }
        const f = files.get(o.id);
        if (!f) throw new Error('That file is gone.');
        if (method === 'append') { f.parts.push(o.data); return { size: 0 }; }
        const bytes = f.parts.map((b) => atob(b)).join('');
        if (method === 'save') { window.__android.saved.push({ name: f.name, mime: o.mime, size: bytes.length, head: bytes.slice(4, 8), sum: [...bytes].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) }); files.delete(o.id); return { folder: 'Download/Clipora' }; }
        if (method === 'share') { window.__android.shared.push({ name: f.name, mime: o.mime, size: bytes.length, title: o.title }); return {}; }
        if (method === 'discard') { files.delete(o.id); return {}; }
        throw new Error('no method ' + method);
      },
    };
  }, version);
  page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
  await page.goto(URL + '?nosw');
}
const shot = (n) => page.screenshot({ path: path.join(out, n) }).catch(() => {});
/** The files in Downloads > Clipora: name and size. */
async function savedFiles() {
  if (!DEVICE) return page.evaluate(() => window.__android.saved.map((f) => ({ name: f.name, size: f.size, head: f.head, mime: f.mime })));
  const ls = await sh("stat -c '%s|%n' /sdcard/Download/Clipora/* 2>/dev/null");
  const list = [];
  for (const line of ls.split('\n')) {
    const m = /^(\d+)\|\/sdcard\/Download\/Clipora\/(.+)$/.exec(line.trim());
    if (m) list.push({ name: m[2], size: Number(m[1]), head: (await sh(`dd if='/sdcard/Download/Clipora/${m[2].replace(/'/g, '')}' bs=1 skip=4 count=4 2>/dev/null`)).slice(0, 4) });
  }
  return list;
}
async function waitSaved(re, ms = 60000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const f = (await savedFiles()).find((x) => re.test(x.name) && x.size > 0);
    if (f) return f;
    await sleep(500);
  }
  return null;
}

// 1. It opens the editor from the app's own files.
await page.waitForSelector('text=Create a new video', { timeout: 90000 });
const info = await page.evaluate(() => ({ url: location.href, iso: crossOriginIsolated, cores: navigator.hardwareConcurrency, plat: window.Capacitor?.getPlatform?.(), native: window.Capacitor?.isNativePlatform?.(), sw: !!navigator.serviceWorker?.controller, webcodecs: typeof VideoEncoder === 'function' }));
if (DEVICE) ok(info.url.startsWith('https://localhost/'), `the app opens Clipora from its own files (${info.url})`);
ok(info.plat === 'android' && info.native === true, 'the page knows it is the Android app');
if (DEVICE) {
  const why = await page.evaluate(async () => {
    const r = await fetch(location.href, { cache: 'no-store' }).catch(() => null);
    return { sab: typeof SharedArrayBuffer, coop: r?.headers.get('cross-origin-opener-policy'), coep: r?.headers.get('cross-origin-embedder-policy'), ua: navigator.userAgent };
  });
  console.log(`note: isolation ${info.iso}; SharedArrayBuffer ${why.sab}; the app's headers on its own files: COOP ${why.coop}, COEP ${why.coep}; ${why.ua}`);
  await page.reload();
  await page.waitForSelector('text=Create a new video', { timeout: 90000 });
  const again = await page.evaluate(() => ({ iso: crossOriginIsolated, sab: typeof SharedArrayBuffer }));
  console.log(`note: after a reload, isolation ${again.iso}; SharedArrayBuffer ${again.sab}`);
}
if (DEVICE) console.log(`note: the AI tools run on ${info.iso ? 'every core' : 'one core'} here (${info.cores} cores; Android's WebView ${info.iso ? 'isolates' : "doesn't isolate"} the page)`);
ok(info.webcodecs, 'the WebView can make videos (WebCodecs)');
ok(!info.sw, 'no service worker: the app has its files already');
ok((await page.locator('[data-testid="install-btn"]').count()) === 0, 'there is no Install app button');
await shot('android-home.png');

// 2. A sample project; Settings > App and Offline.
await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora?.editor.get().project.clips.length >= 5, null, { timeout: 120000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 120000 });
await page.locator('.editor').first().waitFor({ timeout: 30000 });
await sleep(1000);
await page.locator('[aria-label="Settings"]').first().click();
await page.locator('[data-testid="install-state"]').waitFor({ timeout: 15000 });
const appText = (await page.locator('[data-testid="install-state"]').textContent()) || '';
ok(new RegExp(`Android app, version ${version.replace(/\./g, '\\.')}`).test(appText) && /Downloads > Clipora/.test(appText), `Settings > App says it's the Android app with its version (${appText.trim()})`);
const upd = (await page.locator('[data-testid="update-line"]').textContent().catch(() => '')) || '';
ok(/test build/.test(upd) && /save the ones you want as project files/.test(upd), `Settings > App says it's a test build and how updating works (${upd.trim().slice(0, 60)}...)`);
ok((await page.locator('[data-testid="offline-ready"]').textContent()).trim() === 'Ready', 'Settings > Offline says it opens without internet');
await shot('android-settings.png');
await page.keyboard.press('Escape');
await page.locator('.modal [aria-label="Close"], .modal button:has-text("Close")').first().click({ timeout: 2000 }).catch(() => {});
await sleep(500);

// 3. Record offers the camera only (an Android WebView can't record the screen).
await page.locator('.phone-tools button', { hasText: 'Media' }).first().click({ timeout: 5000 }).catch(() => {});
await page.locator('.asset-panel nav button, nav button', { hasText: 'Record' }).first().click({ timeout: 5000 }).catch(() => {});
const sources = await page.locator('.rec-sources button').allTextContents().catch(() => []);
ok(sources.length === 1 && sources[0].trim() === 'Camera', `Record offers the camera only (${JSON.stringify(sources)})`);
await shot('android-record.png');

// 4. Play, then export and save to Downloads > Clipora.
const t0 = await page.evaluate(() => window.__clipora.getPlayhead());
await page.evaluate(() => window.__clipora.togglePlay ? window.__clipora.togglePlay() : document.querySelector('[aria-label="Play"]')?.click());
await sleep(2000);
await page.evaluate(() => window.__clipora.togglePlay ? window.__clipora.togglePlay() : document.querySelector('[aria-label="Pause"]')?.click());
const t1 = await page.evaluate(() => window.__clipora.getPlayhead());
ok(t1 > t0 + 0.5, `the sample plays (${t0.toFixed(2)} s to ${t1.toFixed(2)} s)`);
await page.evaluate(() => window.__clipora.editor.set({ toast: null }));
await page.locator('.topbar .btn.primary').first().click();
await page.waitForSelector('.modal .export-grid', { timeout: 20000 });
await sleep(800);
await page.click('.modal .seg[aria-label="Codec"] button:text-is("H.264")').catch(() => {});
await page.click('.modal .seg[aria-label="Resolution"] button:text-is("480p")').catch(() => {});
const e0 = Date.now();
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.export-files li', { timeout: 600000 });
const secs = ((Date.now() - e0) / 1000).toFixed(1);
const made = await page.evaluate(() => window.__clipora.lastExport?.size ?? null).catch(() => null);
await page.click('.modal .btn:has-text("Save video")');
const mp4 = await waitSaved(/\.mp4$/);
ok(!!mp4 && mp4.head === 'ftyp' && mp4.size > 50000 && (made == null || made === mp4.size), `the export is saved as an MP4 in Downloads > Clipora (${mp4 ? `${mp4.name}, ${Math.round(mp4.size / 1024)} KB` : 'none'}, exported in ${secs} s)`);
const note = (await page.locator('.modal').first().textContent().catch(() => '')) || '';
ok(/Saved .*\.mp4 in Downloads > Clipora/.test(note), 'the dialog says where the video went');
await shot('android-export.png');

// 5. Share hands the video to Android's share sheet.
const shareBtn = page.locator('.modal button:has-text("Share video")').first();
const canShareBtn = (await shareBtn.count()) > 0;
ok(canShareBtn, 'the export offers Share video');
if (canShareBtn) {
  await shareBtn.click();
  if (DEVICE) {
    let top = '';
    for (let i = 0; i < 20 && !/chooser|Resolver|intentresolver/i.test(top); i++) {
      await sleep(500);
      top = await sh('dumpsys activity activities | grep -iE "topResumedActivity|mResumedActivity" | head -2');
    }
    ok(/chooser|Resolver|intentresolver/i.test(top), `Android's share sheet opens (${top.trim().split('\n')[0]?.trim().slice(0, 120)})`);
    await device.screenshot({ path: path.join(out, 'android-share.png') }).catch(() => {});
    await sh('input keyevent KEYCODE_BACK'); // closes the share sheet (a second Back would leave the app)
    await sleep(2000);
    const back = await sh('dumpsys activity activities | grep -m1 topResumedActivity');
    ok(back.includes(`${PKG}/.MainActivity`), 'Back from the share sheet returns to Clipora');
    // the test tool's link to the page can drop while another app is in front: find the page again
    if (page.isClosed()) page = await (await device.webView({ pkg: PKG }, { timeout: 30000 })).page();
    await page.evaluate(() => 1).catch(async () => { page = await (await device.webView({ pkg: PKG }, { timeout: 30000 })).page(); });
  } else {
    await page.waitForFunction(() => window.__android.shared.length > 0, null, { timeout: 30000 }).catch(() => {});
    const shared = await page.evaluate(() => window.__android.shared);
    ok(shared.length === 1 && /\.mp4$/.test(shared[0].name) && shared[0].mime === 'video/mp4' && shared[0].size === mp4?.size, `the video goes to the share sheet whole (${JSON.stringify(shared)})`);
  }
}
await page.keyboard.press('Escape').catch(() => {});
await page.locator('.modal [aria-label="Close"], .modal button:has-text("Close")').first().click({ timeout: 2000 }).catch(() => {});
await sleep(500);

// 6. Save the project as a .clipora file.
await page.evaluate(() => { const c = window.Capacitor; if (!c || c.__watched) return; c.__watched = true; window.__androidCalls = []; const np = c.nativePromise.bind(c); c.nativePromise = (p, m, o) => { window.__androidCalls.push(`${p}.${m}`); return np(p, m, o).then((r) => r, (e) => { window.__androidCalls.push(`failed: ${e?.message || e}`); throw e; }); }; });
console.log(`note: before Save project file: ${JSON.stringify(await page.evaluate(() => ({ modal: !!document.querySelector('.modal'), btn: document.querySelectorAll('button[aria-label="Save project file"]').length })))}`);
await page.locator('button[aria-label="Save project file"]').first().click({ timeout: 10000 }).catch(() => page.evaluate(() => document.querySelector('button[aria-label="Save project file"]')?.click()));
const proj = await waitSaved(/\.clipora$/, 240000);
if (!proj) console.log(`note: in Downloads > Clipora: ${JSON.stringify(await savedFiles())}`);
if (!proj) console.log(`note: after Save project file: ${JSON.stringify(await page.evaluate(() => ({ toast: window.__clipora.editor.get().toast, modal: !!document.querySelector('.modal'), btn: document.querySelectorAll('button[aria-label="Save project file"]').length, busy: window.__clipora.app.get().busy, calls: (window.__androidCalls || []).slice(-5) })).catch((e) => String(e)))}`);
ok(!!proj && proj.size > 1000, `the project is saved as a .clipora file in Downloads > Clipora (${proj ? proj.name : 'none'})`);

// 7. Web links leave the app; the app stays on Clipora.
if (DEVICE) {
  await page.evaluate(() => window.open('https://example.com/', '_blank')).catch(() => {});
  await sleep(2500);
  const stay = await page.evaluate(() => location.href).catch(() => '');
  ok(stay.startsWith('https://localhost/'), `a web link opens outside the app, which stays on Clipora (${stay})`);
  await sh(`am start -n ${PKG}/.MainActivity`).catch(() => {});
  await sleep(1500);
}
ok(errs.length === 0, `no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
if (DEVICE) await device.close();
else await browser.close();
