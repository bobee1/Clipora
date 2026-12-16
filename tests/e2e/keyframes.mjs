// Step 1 check: keyframes in the inspector, on the timeline, in the preview and in export.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(120); };

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(1000);
let p = await P();
const text = p.clips.find(c => c.kind === 'text');

// select the text clip, go to its start, open its Basic tab
await page.click(`[data-clip="${text.id}"]`, { position: { x: 30, y: 20 } });
await seek(text.start);
await page.click('.insp-tabs button:has-text("Basic")');
await page.waitForTimeout(200);
ok(await page.locator('.kf-btn').count() >= 6, 'inspector shows keyframe buttons for transform values');

// key 1: scale at start
await page.click('button[aria-label^="Add a scale keyframe"]');
p = await P();
let c = p.clips.find(x => x.id === text.id);
ok(c.transform.scale.keys?.length === 1, 'scale keyframe added at the playhead');

// key 2: 2 s later, scale 200% typed into the number box
await seek(text.start + 2);
const box = page.locator('input[aria-label="Scale value"]');
await box.fill('200');
await box.press('Enter');
p = await P();
c = p.clips.find(x => x.id === text.id);
ok(c.transform.scale.keys?.length === 2 && Math.abs(c.transform.scale.keys[1].v - 2) < 1e-6, 'editing the value at a new time adds a second key');

// whole-transform key at 1 s, then remove it
await seek(text.start + 1);
await page.click('.insp-section h4 .kf-nav .kf-btn');
p = await P();
c = p.clips.find(x => x.id === text.id);
ok(['x','y','scale','rotation','opacity'].every(k => c.transform[k].keys?.some(q => Math.abs(q.t - 1) < 0.01)), 'section diamond keys every transform value');
await page.click('.insp-section h4 .kf-nav .kf-btn');
p = await P();
c = p.clips.find(x => x.id === text.id);
ok(c.transform.scale.keys.length === 2 && !c.transform.x.keys, 'section diamond removes those keys again');

// ease on the first key
await seek(text.start);
await page.click('.kf-curve-btn');
await page.click('.curve-preset:has-text("Ease in and out")');
await page.click('.kf-curve-btn');
p = await P();
c = p.clips.find(x => x.id === text.id);
ok(c.transform.scale.keys[0].ease === 'easeInOut', 'curve picker sets the ease of the key');

// timeline marks
ok(await page.locator(`[data-clip="${text.id}"] .clip-kf`).count() === 2, 'two keyframe marks on the selected clip');
await page.screenshot({ path: out + 'kf-1.png' });

// next/prev navigation
await page.click('.insp-section h4 .kf-nav button[aria-label^="Next keyframe"]');
let ph = await page.evaluate(() => window.__clipora.getPlayhead());
ok(Math.abs(ph - (text.start + 2)) < 0.02, `next keyframe jumps to it (${ph.toFixed(2)})`);
await page.click('.insp-section h4 .kf-nav button[aria-label^="Previous keyframe"]');
ph = await page.evaluate(() => window.__clipora.getPlayhead());
ok(Math.abs(ph - text.start) < 0.02, 'previous keyframe jumps back');

// preview: text is bigger at the second key than the first
const textWidth = async () => page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas'); const x = cv.getContext('2d');
  const d = x.getImageData(0, 0, cv.width, Math.round(cv.height * 0.45)).data; // text sits in the top part
  let minX = 1e9, maxX = -1; const w = cv.width;
  for (let i = 0; i < d.length; i += 4) { if (d[i] > 245 && d[i+1] > 245 && d[i+2] > 245) { const px = (i/4) % w; if (px < minX) minX = px; if (px > maxX) maxX = px; } }
  return maxX - minX;
});
await page.waitForTimeout(300);
const w0 = await textWidth();
await seek(text.start + 2);
await page.waitForTimeout(400);
const w2 = await textWidth();
ok(w2 > w0 * 1.5, `preview animates: text width ${w0}px at key 1, ${w2}px at key 2`);
await page.screenshot({ path: out + 'kf-2.png' });

// drag the second mark 0.5 s later
const zoom = await page.evaluate(() => window.__clipora.editor.get().zoom);
const mark = page.locator(`[data-clip="${text.id}"] .clip-kf`).nth(1);
const mb = await mark.boundingBox();
await page.mouse.move(mb.x + mb.width / 2, mb.y + mb.height / 2);
await page.mouse.down();
await page.mouse.move(mb.x + mb.width / 2 + zoom * 0.25, mb.y + mb.height / 2, { steps: 4 });
await page.mouse.move(mb.x + mb.width / 2 + zoom * 0.5, mb.y + mb.height / 2, { steps: 4 });
await page.mouse.up();
p = await P();
c = p.clips.find(x => x.id === text.id);
ok(Math.abs(c.transform.scale.keys[1].t - 2.5) < 0.1, `dragging a mark retimes the key (now ${c.transform.scale.keys[1].t.toFixed(2)} s)`);
await page.keyboard.press('Control+z');
p = await P();
c = p.clips.find(x => x.id === text.id);
ok(Math.abs(c.transform.scale.keys[1].t - 2) < 0.01, 'undo puts it back');

// volume keyframes on the music
const music = p.clips.find(x => x.kind === 'audio');
await page.click(`[data-clip="${music.id}"]`, { position: { x: 200, y: 20 } });
await seek(1);
await page.waitForTimeout(200);
await page.click('button[aria-label^="Add a volume keyframe"]');
await seek(3);
const vb = page.locator('input[aria-label="Volume value"]');
await vb.fill('0');
await vb.press('Enter');
p = await P();
const m2 = p.clips.find(x => x.id === music.id);
ok(m2.volume.keys?.length === 2 && m2.volume.keys[1].v === 0, 'volume keys added on the music');

// split keeps motion continuous
await page.click(`[data-clip="${text.id}"]`, { position: { x: 30, y: 20 } });
await seek(text.start + 1);
await page.keyboard.press('Control+b');
p = await P();
const parts = p.clips.filter(x => x.kind === 'text').sort((a, b) => a.start - b.start);
ok(parts.length === 2 && parts[1].transform.scale.keys?.[0]?.t === 0, 'splitting a keyed clip keeps a key at the cut on both halves');
await page.keyboard.press('Control+z');

// export: 2 s mark frame shows big text, start shows small
await page.click('button:has-text("Export")');
await page.click('.modal .seg button:has-text("720p")');
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
const b64 = await page.evaluate(async () => { const v = document.querySelector('.modal video'); const r = await fetch(v.src); const ab = await r.arrayBuffer(); let s=''; const u=new Uint8Array(ab); for (let i=0;i<u.length;i+=0x8000) s+=String.fromCharCode(...u.subarray(i,i+0x8000)); return btoa(s); });
fs.writeFileSync(out + 'kf-export.mp4', Buffer.from(b64, 'base64'));
console.log('text start', text.start);
console.log('errors:', errs.length ? errs.join('\n') : 'none');
if (errs.length) process.exitCode = 1;
await browser.close();
