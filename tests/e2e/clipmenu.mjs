// Step 50 check: the right-click menu on the timeline, and copy and paste attributes between clips.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const sel = () => page.evaluate(() => window.__clipora.editor.get().selection);
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(250); };
const menu = page.locator('.clip-menu');
const item = (id) => page.locator(`.clip-menu button[data-item="${id}"]`);
const rightClick = async (id, x = 30) => { await page.click(`[data-clip="${id}"]`, { button: 'right', position: { x, y: 18 } }); await wait(150); };
const setNum = async (label, v) => {
  const box = page.locator(`.insp-body input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await wait(150);
};

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
let p = await P();
const mainId = p.tracks.find((t) => t.kind === 'main').id;
const [c1, c2] = p.clips.filter((c) => c.trackId === mainId).sort((a, b) => a.start - b.start);
const textClip = p.clips.find((c) => c.kind === 'text');
ok(!!c1 && !!c2 && !!textClip, 'the sample project has two main clips and a text clip');

// give the first clip a filter and a bigger size
await seek(c1.start + 0.5);
await page.click(`[data-clip="${c1.id}"]`, { position: { x: 30, y: 18 } });
await page.click('.asset-tab:has-text("Filters")');
await page.click('.look-tile[data-look="noir"]');
await wait(200);
await page.click('.insp-tabs button:has-text("Video"), [role=tab]:has-text("Video")').catch(() => {});
await setNum('Scale', 150);
let a = await clip(c1.id);
ok(a.filter?.id === 'noir' && Math.abs(a.transform.scale.value - 1.5) < 1e-6, 'the first clip has the Noir filter and 150% size');

// ---------- the menu on a clip ----------
await rightClick(c1.id);
ok(await menu.isVisible(), 'right-clicking a clip opens its menu');
ok((await menu.getAttribute('aria-label')) === `${a.name} menu`, 'the menu names the clip');
const labels = await page.locator('.clip-menu button').allInnerTexts();
for (const want of ['Cut', 'Copy', 'Duplicate', 'Delete', 'Split at the playhead', 'Copy attributes', 'Paste attributes…']) ok(labels.some((l) => l.startsWith(want)), `the menu has ${want}`);
ok(await item('paste-attrs').isDisabled(), 'Paste attributes waits until something is copied');
ok((await item('copy').innerText()).includes('Ctrl+C'), 'items show their keys');
await page.keyboard.press('Escape');
await wait(100);
ok(!(await menu.isVisible()), 'Escape closes the menu');
await rightClick(c1.id);
await page.mouse.click(700, 120);
await wait(100);
ok(!(await menu.isVisible()), 'a click elsewhere closes the menu');

// ---------- copy, then paste with a choice ----------
await rightClick(c1.id);
await item('copy-attrs').click();
await wait(200);
ok((await page.locator('.toast').innerText()).includes('Attributes copied'), 'Copy attributes says so');
await rightClick(c2.id, 40);
ok((await sel()).length === 1 && (await sel())[0] === c2.id, 'right-clicking another clip picks it');
ok(!(await item('paste-attrs').isDisabled()), 'Paste attributes is ready on the other clip');
await item('paste-attrs').click();
await wait(150);
const dlg = page.locator('.modal.paste-attrs');
ok(await dlg.isVisible(), 'Paste attributes opens a choice');
const boxes = await dlg.locator('input[type=checkbox]').evaluateAll((els) => els.map((e) => [e.getAttribute('aria-label'), e.checked]));
ok(boxes.length === 2 && boxes.every(([, on]) => on), `it offers what the copied clip has, all ticked (${boxes.map(([l]) => l).join(', ')})`);
await dlg.locator('input[aria-label="Position, size, crop and blend"]').uncheck();
await dlg.locator('button:has-text("Paste")').click();
await wait(200);
let b = await clip(c2.id);
ok(b.filter?.id === 'noir' && b.filter.intensity.value === a.filter.intensity.value, 'the filter is pasted');
ok(Math.abs(b.transform.scale.value - c2.transform.scale.value) < 1e-6, 'the unticked size is left as it was');
ok(b.mediaId === c2.mediaId && b.start === c2.start && b.duration === c2.duration, 'the clip keeps its own media and timing');
ok(!(await dlg.isVisible()), 'the choice closes after pasting');
await page.keyboard.press('Control+z');
await wait(150);
b = await clip(c2.id);
ok(!b.filter || b.filter.id !== 'noir', 'one undo takes the paste back');

// ---------- keys, and pasting onto several kinds at once ----------
await page.click(`[data-clip="${c2.id}"]`, { position: { x: 40, y: 18 } });
await page.click(`[data-clip="${textClip.id}"]`, { position: { x: 20, y: 14 }, modifiers: ['Shift'] });
ok((await sel()).length === 2, 'two clips picked');
await page.keyboard.press('Control+Alt+v');
await wait(150);
ok(await dlg.isVisible(), 'Ctrl+Alt+V opens Paste attributes for the selection');
ok((await dlg.innerText()).includes('onto 2 clips'), 'it says how many clips it pastes onto');
await dlg.locator('input[aria-label="Position, size, crop and blend"]').check();
await dlg.locator('button:has-text("Paste")').click();
await wait(200);
b = await clip(c2.id);
const t = await clip(textClip.id);
ok(b.filter?.id === 'noir' && Math.abs(b.transform.scale.value - 1.5) < 1e-6, 'the video clip takes the filter and the size');
ok(!t.filter && Math.abs(t.transform.scale.value - 1.5) < 1e-6 && t.text.content === textClip.text.content, 'the text takes the size, not the filter, and keeps its words');
await page.keyboard.press('Escape');
await page.click(`[data-clip="${textClip.id}"]`, { position: { x: 20, y: 14 } });
await page.keyboard.press('Control+Alt+c');
await wait(150);
ok((await page.locator('.toast').innerText()).includes(textClip.name), 'Ctrl+Alt+C copies the picked clip');
await page.keyboard.press('Control+Alt+v');
await wait(150);
ok(!(await dlg.isVisible()), 'nothing opens when the only picked clip is the one copied');

// ---------- menu actions ----------
const n0 = (await P()).clips.length;
await seek(c1.start + c1.duration / 2);
await rightClick(c1.id);
await item('split').click();
await wait(200);
p = await P();
const fps = p.fps;
const parts = p.clips.filter((c) => c.trackId === mainId && c.mediaId === c1.mediaId).sort((x, y) => x.start - y.start);
ok(p.clips.length === n0 + 1 && parts.length >= 2, 'Split from the menu cuts the clip at the playhead');
ok(parts.every((c) => Math.abs(c.start * fps - Math.round(c.start * fps)) < 1e-6), 'and the cut is on a whole frame');
await rightClick(parts[1].id);
await item('delete').click();
await wait(200);
ok((await P()).clips.length === n0, 'Delete from the menu removes the clip');
await page.keyboard.press('Control+z');
await wait(150);

// the empty timeline has its own menu
const sc = await page.locator('.tl-scroll').boundingBox();
await page.mouse.click(sc.x + sc.width - 60, sc.y + sc.height - 20, { button: 'right' });
await wait(150);
ok(await menu.isVisible() && (await menu.getAttribute('aria-label')) === 'Timeline menu', 'right-clicking empty timeline opens the timeline menu');
const box = await menu.boundingBox();
ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 1440 && box.y + box.height <= 900, 'the menu stays inside the window near its edge');
const texts = (await P()).clips.filter((c) => c.kind === 'text').length;
await item('text').click();
await wait(250);
ok((await P()).clips.filter((c) => c.kind === 'text').length === texts + 1, 'Add text from the timeline menu adds a text clip');
ok(!(await page.evaluate(() => document.querySelector('.clip-menu'))), 'the menu closes after an action');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await page.screenshot({ path: out + 'clipmenu.png' });
await browser.close();
