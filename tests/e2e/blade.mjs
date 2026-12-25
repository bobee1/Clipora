// Step 71 check: the split tool.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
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
const blur = () => page.evaluate(() => document.activeElement?.blur());
const key = async (k, ms = 300) => { await blur(); await page.keyboard.press(k); await wait(ms); };
const T = () => page.evaluate(() => window.__clipora.getPlayhead());
const pressed = (label) => page.getAttribute(`.tl-toolbar button[aria-label="${label}"]`, 'aria-pressed');
// The screen point over a clip at timeline time t.
const pointAt = (id, t) => page.evaluate(({ id, t }) => {
  const sc = document.querySelector('.tl-scroll');
  const r = sc.getBoundingClientRect();
  const z = window.__clipora.editor.get().zoom;
  const box = document.querySelector(`[data-clip="${id}"]`).getBoundingClientRect();
  return { x: r.left + t * z - sc.scrollLeft, y: box.top + box.height / 2 };
}, { id, t });
const bladeT = () => page.evaluate(() => { const el = document.querySelector('[data-testid="blade-line"]'); return el.style.display === 'none' ? null : +el.dataset.t; });

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
let p = await P();
const fps = p.fps;
const mainId = p.tracks.find(t => t.kind === 'main').id;
const mains = () => P().then(p => p.clips.filter(c => c.trackId === mainId).sort((a, b) => a.start - b.start));
let [ocean, second] = await mains();

ok(await pressed('Select tool') === 'true' && await pressed('Split tool') === 'false', 'the timeline starts with the select tool');
await key('b');
ok(await pressed('Split tool') === 'true' && await pressed('Select tool') === 'false', 'B picks the split tool');
ok(await page.locator('.tl-scroll.blade-mode').count() === 1, 'the timeline shows split mode');
ok(/Split tool/.test(await page.textContent('.toast').catch(() => '')), 'a message says how it works');

// the cut line follows the pointer over clips
await page.evaluate(() => window.__clipora.seek(0.2));
await wait(300);
const t1 = ocean.start + 2.37;
// the pointer goes to the middle of t1's frame, so a pointer rounded to whole pixels (Firefox) stays on it
let pt = await pointAt(ocean.id, (Math.floor(t1 * fps + 1e-6) + 0.5) / fps);
await page.mouse.move(pt.x, pt.y);
await wait(150);
const shown = await bladeT();
ok(shown !== null && Math.abs(shown - Math.floor(t1 * fps + 1e-6) / fps) < 1e-6, `the cut line sits on the frame under the pointer (${shown} for ${t1.toFixed(3)})`);
await page.screenshot({ path: out + 'b1-line.png' });
const ruler = await page.locator('.ruler').boundingBox();
await page.mouse.move(pt.x, ruler.y + 5);
await wait(150);
ok(await bladeT() === null, 'the cut line hides away from clips');

// a click cuts that clip only, at that frame, without moving the playhead
const before = await P();
const otherCount = before.clips.filter(c => c.trackId !== mainId).length;
await page.mouse.move(pt.x, pt.y);
await wait(100);
await page.mouse.click(pt.x, pt.y);
await wait(400);
let after = await P();
let m = await mains();
ok(m.length === 3 + 1 || m.length === (await Promise.resolve(before.clips.filter(c => c.trackId === mainId).length)) + 1, `the clicked clip is cut in two (${m.length} main clips)`);
ok(after.clips.filter(c => c.trackId !== mainId).length === otherCount, 'clips on other tracks are not cut');
ok(Math.abs(m[1].start - shown) < 1e-6 && Math.abs(m[0].duration - shown) < 1e-6, `the cut is at ${shown}`);
ok(Math.abs((await T()) - 0.2) < 0.05, 'the playhead stays where it was');
await key('Control+z');
ok((await mains()).length === before.clips.filter(c => c.trackId === mainId).length, 'undo puts the clip back in one piece');

// near the playhead, the cut jumps to it
await page.evaluate((t) => window.__clipora.seek(t), Math.round((ocean.start + 3.2) * fps) / fps);
await wait(300);
const ph = await T();
pt = await pointAt(ocean.id, ph);
await page.mouse.move(pt.x + 4, pt.y);
await wait(150);
ok(Math.abs((await bladeT()) - ph) < 1e-6, `4 px from the playhead the cut line jumps to it (${await bladeT()} vs ${ph})`);
await page.mouse.click(pt.x + 4, pt.y);
await wait(400);
m = await mains();
ok(m.some(c => Math.abs(c.start - ph) < 1e-6), 'the cut lands on the playhead');
await key('Control+z');

// Shift-click cuts every track at that time
p = await P();
const text = p.clips.find(c => c.kind === 'text');
const tAll = Math.floor((text.start + Math.min(1.1, text.duration / 2)) * fps) / fps;
const under = p.clips.filter(c => c.start < tAll - 0.05 && c.start + c.duration > tAll + 0.05).length;
pt = await pointAt(text.id, tAll);
await page.mouse.move(pt.x, pt.y);
await wait(100);
const n0 = p.clips.length;
await page.keyboard.down('Shift');
await page.mouse.click(pt.x, pt.y);
await page.keyboard.up('Shift');
await wait(400);
ok((await P()).clips.length === n0 + under && under >= 2, `Shift-click cuts all ${under} clips under that time`);
await key('Control+z');

// a locked track isn't cut
await page.evaluate((mainId) => {
  const s = window.__clipora.editor.get();
  window.__clipora.editor.set({ project: { ...s.project, tracks: s.project.tracks.map(t => t.id === mainId ? { ...t, locked: true } : t) } });
}, mainId);
await wait(200);
const nl = (await mains()).length;
pt = await pointAt(ocean.id, ocean.start + 1.5);
await page.mouse.click(pt.x, pt.y);
await wait(300);
ok((await mains()).length === nl && /locked/.test(await page.textContent('.toast').catch(() => '')), 'a clip on a locked track is not cut, and a message says why');
await page.evaluate((mainId) => {
  const s = window.__clipora.editor.get();
  window.__clipora.editor.set({ project: { ...s.project, tracks: s.project.tracks.map(t => t.id === mainId ? { ...t, locked: false } : t) } });
}, mainId);
await wait(200);

// dragging with the split tool doesn't move clips
[ocean, second] = await mains();
pt = await pointAt(second.id, second.start + 1);
await page.mouse.move(pt.x, pt.y);
await page.mouse.down();
await page.mouse.move(pt.x + 150, pt.y, { steps: 6 });
await page.mouse.up();
await wait(300);
const moved = (await P()).clips.find(c => c.id === second.id);
ok(moved && Math.abs(moved.start - second.start) < 1e-6, 'dragging with the split tool does not move the clip');
await key('Control+z');

// back to select
await key('Escape');
ok(await pressed('Select tool') === 'true', 'Esc goes back to the select tool');
await key('b');
await key('a');
ok(await pressed('Select tool') === 'true', 'A goes back to the select tool');
const nS = (await P()).clips.length;
[ocean] = await mains();
pt = await pointAt(ocean.id, ocean.start + 1.3);
await page.mouse.click(pt.x, pt.y);
await wait(300);
ok((await P()).clips.length === nS && (await page.evaluate(() => window.__clipora.editor.get().selection)).includes(ocean.id), 'with the select tool a click selects instead of cutting');
await page.click('.tl-toolbar button[aria-label="Split tool"]');
await wait();
ok(await pressed('Split tool') === 'true', 'the toolbar button picks the split tool');
await page.click('.tl-toolbar button[aria-label="Select tool"]');
await wait();
ok(/\(B\)/.test(await page.getAttribute('.tl-toolbar button[aria-label="Split tool"]', 'title')), 'the split tool tooltip names its key');

// the shortcut sheet lists both tools
await page.click('.topbar button[aria-label="Keyboard shortcuts"]');
await page.waitForSelector('.shortcut-sheet');
ok(await page.locator('.shortcut-sheet li[data-shortcut="tool-select"]').count() === 1 && await page.locator('.shortcut-sheet li[data-shortcut="tool-split"]').count() === 1, 'the shortcut sheet lists the select and split tools');
await page.keyboard.press('Escape');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
