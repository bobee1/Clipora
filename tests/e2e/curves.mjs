// Step 28 check: the keyframe curve editor — presets, dragging and nudging handles, typed numbers, Hold, using one
// curve on every keyframe, the last-key hint, a cut keeping a curved move on its path, masks and colour keys, undo.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const near = (a, b, e = 0.002) => Math.abs(a - b) <= e;
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await page.waitForTimeout(250); };
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await page.waitForTimeout(250); };
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const btn = page.locator('.kf-curve-btn').first();
const editorBox = page.locator('[data-testid="curve-editor"]').first();
const preset = (name) => editorBox.locator(`.curve-preset[title="${name}"]`);
const openEd = async () => { if (!(await editorBox.count())) await btn.click(); await editorBox.waitFor({ timeout: 3000 }); };
const readX = async () => Number(await page.locator('input[aria-label="Position X value"]').inputValue());
// the panel follows the playhead on the next tick, which can lag on a busy machine: wait for it to settle
const posX = async () => { let a = await readX(); for (let i = 0; i < 20; i++) { await page.waitForTimeout(100); const b = await readX(); if (b === a) return b; a = b; } return a; };

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await page.waitForTimeout(800);
let p = await P();
const W = p.width;
const text = p.clips.find((c) => c.kind === 'text');
// A move across the frame: from 30% left to 30% right over two seconds.
await page.evaluate((id) => {
  const ed = window.__clipora.editor;
  const pr = structuredClone(ed.get().project);
  const c = pr.clips.find((x) => x.id === id);
  c.duration = 3;
  c.transform.x = { value: 0, keys: [{ t: 0, v: -0.3, ease: 'linear' }, { t: 2, v: 0.3, ease: 'linear' }] };
  ed.set({ project: pr, selection: [id] });
}, text.id);
await seek(text.start);
await page.click('.insp-tabs button:has-text("Basic")');
await page.waitForTimeout(200);

// ---------- the curve button ----------
ok((await btn.getAttribute('aria-label')) === 'Curve: Linear', 'on a keyframe the inspector shows its curve, Linear');
await seek(text.start + 0.5);
// A slow machine may take a moment to redraw the inspector
await page.waitForFunction(() => !document.querySelector('.kf-curve-btn'), null, { timeout: 2000 }).catch(() => {});
ok((await page.locator('.kf-curve-btn').count()) === 0, `between keyframes there is no curve to pick (${await page.locator('.kf-curve-btn').count()} shown${await page.locator('.kf-curve-btn').count() ? ' by ' + (await page.locator('.kf-curve-btn').first().evaluate((b) => b.closest('[class*=row], label, .insp-row')?.textContent?.slice(0, 40) ?? '')) : ''} at ${(await page.evaluate(() => window.__clipora.getPlayhead())).toFixed(3)} s)`);
await seek(text.start + 0.5);
const linear05 = await posX();
ok(near(linear05 / W, -0.15, 0.003), `a linear move is a quarter of the way at a quarter of the time (${(linear05 / W).toFixed(3)})`);
await seek(text.start);
await btn.click();
ok((await editorBox.count()) === 1, 'pressing it opens the curve editor');
ok((await editorBox.locator('.curve-preset').count()) === 14, 'with 14 preset curves');
ok((await preset('Linear').getAttribute('aria-pressed')) === 'true', 'Linear is marked as the current one');
ok((await editorBox.locator('.curve-handle').count()) === 2, 'the graph has two handles');
await page.screenshot({ path: out + 'c0-editor.png' });

// ---------- presets ----------
await preset('Rush out').click();
await page.waitForTimeout(200);
let k0 = (await clip(text.id)).transform.x.keys[0];
ok(k0.ease === 'custom' && k0.curve.join() === '0.16,1,0.3,1', 'Rush out gives the key its curve');
ok((await btn.getAttribute('aria-label')) === 'Curve: Rush out' && (await preset('Rush out').getAttribute('aria-pressed')) === 'true', 'the button and the tile show Rush out');
await seek(text.start + 0.5);
const rush05 = await posX();
ok(rush05 / W > 0.15, `the move now covers most of the way early (${(rush05 / W).toFixed(3)} against ${(linear05 / W).toFixed(3)})`);
await seek(text.start + 2);
ok(near((await posX()) / W, 0.3, 0.003), 'and still ends in the same place');
await seek(text.start);
await openEd();
await preset('Ease in').click();
await page.waitForTimeout(150);
k0 = (await clip(text.id)).transform.x.keys[0];
ok(k0.ease === 'easeIn' && !k0.curve, 'a built-in ease is stored by name with no custom curve');

// ---------- dragging a handle ----------
await preset('Smooth').click();
await page.waitForTimeout(150);
await editorBox.locator('.curve-graph').scrollIntoViewIfNeeded();
const h = editorBox.locator('.curve-handle[data-handle="0"]');
const hb = await h.boundingBox();
const gb = await editorBox.locator('.curve-graph').boundingBox();
await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
await page.mouse.down();
await page.mouse.move(hb.x + hb.width / 2 + gb.width * 0.2, hb.y + hb.height / 2 - gb.height * 0.2, { steps: 6 });
ok(((await clip(text.id)).transform.x.keys[0].curve.join()) === '0.25,0.1,0.25,1', 'while dragging, nothing is saved yet');
await page.mouse.up();
await page.waitForTimeout(200);
k0 = (await clip(text.id)).transform.x.keys[0];
ok(k0.ease === 'custom' && k0.curve[0] > 0.4 && k0.curve[1] > 0.4, `letting go saves the new handle (${k0.curve.join(', ')})`);
ok((await btn.getAttribute('aria-label')) === 'Curve: Custom', 'the curve is now called Custom');
await undo();
ok((await clip(text.id)).transform.x.keys[0].curve.join() === '0.25,0.1,0.25,1', 'one undo puts the handle back');

// ---------- keyboard and numbers ----------
await editorBox.locator('.curve-handle[data-handle="1"]').focus();
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(150);
ok(near((await clip(text.id)).transform.x.keys[0].curve[3], 0.98, 1e-6), 'arrow keys nudge a handle');
const outChange = editorBox.locator('input[aria-label="Out change"]');
await outChange.fill('150');
await outChange.press('Enter');
await page.waitForTimeout(200);
k0 = (await clip(text.id)).transform.x.keys[0];
ok(near(k0.curve[1], 1.5, 1e-6), 'typing a number sets a handle');
const lineBox = await editorBox.locator('[data-testid="curve-line"]').boundingBox();
const box = await editorBox.locator('.curve-box').boundingBox();
ok(lineBox.y < box.y - 2, 'a handle above the top makes the curve overshoot on the graph');
await seek(text.start + 1);
const mid = (await posX()) / W;
await seek(text.start);
ok(mid > 0.3, `and the clip goes past its end point mid-move (${mid.toFixed(3)})`);
await outChange.fill('900');
await outChange.press('Enter');
await page.waitForTimeout(150);
ok(near((await clip(text.id)).transform.x.keys[0].curve[1], 1.7, 1e-6), 'numbers past the edge of the graph are kept in range');
await editorBox.locator('.curve-numbers').scrollIntoViewIfNeeded();
await page.screenshot({ path: out + 'c1-overshoot.png' });

// ---------- hold ----------
await preset('Hold').click();
await page.waitForTimeout(150);
ok((await clip(text.id)).transform.x.keys[0].ease === 'hold', 'Hold keeps the value until the next keyframe');
ok((await editorBox.locator('.curve-handle').count()) === 0 && (await editorBox.locator('.curve-numbers').count()) === 0, 'a held key has no handles to drag');
await seek(text.start + 1.9);
ok(near((await posX()) / W, -0.3, 0.003), 'the clip stays put until the next key');
await seek(text.start);

// ---------- every keyframe, last-key hint ----------
await page.evaluate((id) => {
  const ed = window.__clipora.editor;
  const pr = structuredClone(ed.get().project);
  const c = pr.clips.find((x) => x.id === id);
  c.transform.x.keys.push({ t: 2.8, v: 0, ease: 'linear' });
  ed.set({ project: pr });
}, text.id);
await page.waitForTimeout(150);
await openEd();
await preset('Spring').click();
await editorBox.locator('button:has-text("Use on every keyframe here")').click();
await page.waitForTimeout(150);
let ks = (await clip(text.id)).transform.x.keys;
ok(ks.length === 3 && ks.every((k) => k.ease === 'custom' && k.curve.join() === '0.68,-0.6,0.32,1.6'), 'Use on every keyframe here gives all three keys the Spring curve');
await seek(text.start + 2.8);
await openEd();
ok((await editorBox.locator('text=This is the last keyframe').count()) === 1, 'on the last key it explains there is no move after it to shape');

// ---------- a cut keeps the move ----------
await seek(text.start);
await openEd();
await preset('Overshoot').click();
await page.waitForTimeout(150);
const samples = [0.4, 0.9, 1.3, 1.7];
const before = [];
for (const s of samples) { await seek(text.start + s); before.push((await posX()) / W); }
await seek(text.start + 1.1);
await blur();
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), text.id);
await page.click('button[aria-label="Split"]');
await page.waitForTimeout(250);
p = await P();
const pieces = p.clips.filter((c) => c.kind === 'text').sort((a, b) => a.start - b.start);
ok(pieces.length === 2, 'the clip is split in two');
const after = [];
for (const s of samples) {
  const piece = s < 1.1 ? pieces[0] : pieces[1];
  await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), piece.id);
  await seek(text.start + s);
  after.push((await posX()) / W);
}
ok(after.every((v, i) => near(v, before[i], 0.002)), `the curved move stays on the same path across the cut (${before.map((v) => v.toFixed(3)).join(' ')} / ${after.map((v) => v.toFixed(3)).join(' ')})`);
const rk = pieces[1].transform.x.keys[0];
ok(rk.ease === 'custom' && Array.isArray(rk.curve), 'the second piece starts with the rest of the curve');
await undo();

// ---------- other keyframed sections ----------
const v1 = p.clips.find((c) => c.kind === 'video');
await page.evaluate((id) => {
  const ed = window.__clipora.editor;
  const pr = structuredClone(ed.get().project);
  const c = pr.clips.find((x) => x.id === id);
  c.adjust = { ...(c.adjust ?? {}), brightness: { value: 0, keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 1, v: 0.5, ease: 'linear' }] } };
  ed.set({ project: pr, selection: [id] });
}, v1.id);
await seek(v1.start);
await page.click('.insp-tabs button:has-text("Adjust")');
await page.waitForTimeout(200);
const adjBtn = page.locator('.grade-section .kf-curve-btn');
ok((await adjBtn.count()) === 1, 'colour adjustments with keyframes get the same curve control');
await adjBtn.click();
await page.locator('.grade-section .curve-preset[title="Gentle out"]').click();
await page.waitForTimeout(150);
const bk = (await clip(v1.id)).adjust.brightness.keys[0];
ok(bk.ease === 'custom' && bk.curve.join() === '0,0,0.58,1', 'and picking a curve there shapes the colour change');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
