// Step 3 check: text styling.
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
page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const sel = () => page.evaluate(() => window.__clipora.editor.get().selection);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(150); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const center = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
async function dragBy(from, dx, dy, opts = {}) {
  if (opts.shift) await page.keyboard.down('Shift');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (dx * i) / 8, from.y + (dy * i) / 8);
  await page.mouse.up();
  if (opts.shift) await page.keyboard.up('Shift');
}

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 90000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const text = p.clips.find(c => c.kind === 'text');
const T = async () => (await clip(text.id)).text;
const blur = () => page.evaluate(() => document.activeElement && document.activeElement.blur());
const setNum = async (label, v) => {
  const box = page.locator(`input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await page.waitForTimeout(100);
};
const boxSize = async () => { const b = await page.locator('.cv-box').boundingBox(); return { w: b.width, h: b.height }; };
/** Share of the preview canvas pixels close to a colour. */
const share = (rgb) => page.evaluate((rgb) => {
  const cv = document.querySelector('.player-frame canvas');
  const ctx = cv.getContext('2d');
  const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 16) if (Math.abs(d[i] - rgb[0]) < 24 && Math.abs(d[i + 1] - rgb[1]) < 24 && Math.abs(d[i + 2] - rgb[2]) < 24) n++;
  return n / (d.length / 16);
}, rgb);

await seek(text.start + 1);
await page.click(`[data-clip="${text.id}"]`, { position: { x: 8, y: 20 } });
await seek(text.start + 1);
await page.waitForTimeout(300);
ok(await page.locator('.look-btn').count() >= 12, 'text panel shows the looks');
ok(await page.locator('button[role="switch"]').count() === 4, 'outline, background, shadow and glow have switches');

// typing shows on the clip at once, is kept when another clip is clicked, and is one undo step
const typedBefore = (await T()).content;
await page.locator('textarea[aria-label="Text"]').click();
await page.keyboard.press('Control+a');
await page.keyboard.type('Live words', { delay: 10 });
ok((await T()).content === 'Live words', 'typed words reach the clip while typing, before leaving the box');
const otherId = await page.evaluate((tid) => window.__clipora.editor.get().project.clips.find((c) => c.kind === 'video' && c.id !== tid)?.id, text.id);
await page.click(`[data-clip="${otherId}"]`, { position: { x: 30, y: 20 } });
await page.waitForTimeout(200);
ok((await T()).content === 'Live words', 'clicking another clip keeps what was typed');
await page.keyboard.press('Control+z');
ok((await T()).content === typedBefore, 'one undo takes the whole typing back');
await seek(text.start + 1);
await page.click(`[data-clip="${text.id}"]`, { position: { x: 8, y: 20 } });
await seek(text.start + 1);
await page.waitForTimeout(300);

// case
const w0 = (await boxSize()).w;
await page.click('button[aria-label="All capitals"]');
ok((await T()).textCase === 'upper' && (await T()).content === text.text.content, 'All capitals changes how text shows, not what was typed');
ok((await boxSize()).w > w0, 'capitals make the text wider on the preview');

// outline
await page.click('button[role="switch"][aria-label="Outline"]');
ok((await T()).strokeWidth === 4, 'outline switch turns the outline on');
await setNum('Thickness', 10);
ok((await T()).strokeWidth === 10, 'outline thickness can be typed in');

// background box
await page.click('button[role="switch"][aria-label="Background"]');
let s = await T();
ok(s.background === '#000000' && Math.abs(s.bgOpacity - 0.6) < 1e-6, 'background switch adds a see-through black box');
await setNum('Roundness', 100);
ok((await T()).bgRadius === 1, 'box roundness set to 100%');
const hBox = (await boxSize()).h;
await setNum('Box height', 80);
ok((await boxSize()).h > hBox + 5, 'taller box padding makes the box taller on the preview');

// shadow
await setNum('Angle', 45);
ok((await T()).shadowAngle === 45, 'shadow angle can be set');

// glow
await page.click('button[role="switch"][aria-label="Glow"]');
ok((await T()).glow === 0.3, 'glow switch turns glow on');

// curve
const before = await boxSize();
await setNum('Bend', 60);
const after = await boxSize();
ok((await T()).curve === 60 && after.h > before.h + 10, `curving the text makes it taller on the preview (${before.h.toFixed(0)} -> ${after.h.toFixed(0)} px)`);
await blur();
await page.screenshot({ path: out + 'text-1.png' });

// looks and undo
await page.click('button[aria-label="Look: Red box"]');
s = await T();
ok(s.background === '#e23b3b' && s.glow === 0 && s.strokeWidth === 0, 'a look replaces colours, box, outline and glow');
await page.waitForTimeout(250);
ok(await share([226, 59, 59]) > 0.01, 'the red box is drawn on the preview');
await blur();
await page.keyboard.press('Control+z');
await page.waitForTimeout(150);
s = await T();
ok(s.background === '#000000' && s.glow === 0.3, 'undo brings the earlier style back');

// apply to all text
await page.keyboard.press('Control+d');
await page.waitForTimeout(200);
p = await P();
const copies = p.clips.filter(c => c.kind === 'text');
ok(copies.length === 2, 'duplicate makes a second text clip');
const other = copies.find(c => c.id !== text.id);
await page.click(`[data-clip="${text.id}"]`, { position: { x: 8, y: 20 } });
await page.waitForTimeout(200);
await page.click('button[aria-label="Look: Label"]');
await page.click('text=Use this style on all text');
await page.waitForTimeout(150);
const o = (await clip(other.id)).text;
ok(o.background === '#ffe14d' && o.content === other.text.content, 'style copied to the other text, words kept');

// curved text in a straight line again
await page.click('text=Straighten');
ok((await T()).curve === 0, 'Straighten sets the curve back to 0');
await seek(text.start + 1);
await blur();
await page.screenshot({ path: out + 'text-2.png' });

console.log('errors:', errs.length ? errs.join('\n') : 'none');
await browser.close();
