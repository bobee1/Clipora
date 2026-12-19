// Step 86 check: copying and pasting keyframes. Text A grows from 100% to 200% between 0.5 s and 1.5 s (easing
// out) and sits a fifth of the width right of centre (one key). Its keyframes are copied from the clip menu and pasted onto text B at the playhead
// with Ctrl+Shift+V: B now grows the same way from that point, which the export shows. Pasting near the end leaves
// out what falls past it. Shift-clicking a keyframe mark copies only that one. Undo, pasting onto two clips and the
// shortcuts list work.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const undo = async () => { await blur(); await page.keyboard.press('Control+z'); await wait(400); };
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(250); };
const select = async (ids) => { await page.evaluate((ids) => window.__clipora.editor.set({ selection: ids }), ids); await wait(250); };
const toastText = async () => (await page.locator('.toast').last().innerText().catch(() => '')).trim();
/** Width of the white text in the export frame at t, in pixels of a 480-wide frame. */
const inkWidth = (t) => page.evaluate(async (t) => {
  const W = 480, H = 270, pts = [];
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x++) pts.push([x / (W - 1), y / (H - 1)]);
  const px = await window.__clipora.stillPixels(t, pts, W, H);
  let x0 = 1e9, x1 = -1;
  px.forEach((p, i) => { if (Math.min(p[0], p[1], p[2]) > 200) { const x = i % W; x0 = Math.min(x0, x); x1 = Math.max(x1, x); } });
  return x1 >= 0 ? { w: x1 - x0, mid: (x0 + x1) / 2 } : { w: 0, mid: null };
}, t);
const menu = async (id) => { await page.click(`[data-clip="${id}"]`, { button: 'right', position: { x: 20, y: 18 } }); await wait(200); };

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await page.click('.asset-tab:has-text("Text")');
const addText = page.locator('.asset-content .btn.primary:has-text("Add text")');
await seek(0);
await addText.click();
await wait(400);
await seek(4);
await addText.click();
await wait(400);
const [A, B] = (await P()).clips.filter((c) => c.kind === 'text').sort((a, b) => a.start - b.start);
const S = B.start;
ok(A && B && S >= 2.5, `two texts, the second later on (${S})`);
// A grows from 100% to 200% between 0.5 s and 1.5 s, easing out, and sits a fifth of the width right of centre (one key).
await page.evaluate((id) => {
  const e = window.__clipora.editor;
  const p = structuredClone(e.get().project);
  const c = p.clips.find((x) => x.id === id);
  c.transform.scale = { value: 1, keys: [{ t: 0.5, v: 1, ease: 'linear' }, { t: 1.5, v: 2, ease: 'easeOut' }] };
  c.transform.x = { value: 0, keys: [{ t: 1.5, v: 0.2, ease: 'linear' }] };
  e.set({ project: p });
}, A.id);
await wait(300);

// 1. The clip menu: paste is off until something is copied.
await select([A.id]);
await menu(A.id);
const copyItem = page.locator('[role=menuitem]:has-text("Copy keyframes")');
const pasteItem = page.locator('[role=menuitem]:has-text("Paste keyframes")');
ok(await copyItem.isEnabled() && !(await pasteItem.isEnabled()), 'the clip menu has Copy keyframes, and Paste keyframes waits for a copy');
await copyItem.click();
await wait(300);
ok((await toastText()).includes('Copied 2 keyframes'), `copying says what it took (${await toastText()})`);
await select([B.id]);
await menu(B.id);
ok(!(await page.locator('[role=menuitem]:has-text("Copy keyframes")').isEnabled()), 'a clip with no keyframes has nothing to copy');
await page.keyboard.press('Escape');
await wait(200);

// 2. Paste on B at the playhead.
await seek(S + 0.5);
await blur();
await page.keyboard.press('Control+Shift+V');
await wait(400);
let b = await clip(B.id);
ok(JSON.stringify(b.transform.scale.keys?.map((k) => [k.t, k.v, k.ease])) === JSON.stringify([[0.5, 1, 'linear'], [1.5, 2, 'easeOut']]), `B gets the size keys from the playhead on, easing included (${JSON.stringify(b.transform.scale.keys?.map((k) => [k.t, k.v]))})`);
ok(b.transform.x.keys?.length === 1 && b.transform.x.keys[0].t === 1.5 && b.transform.x.keys[0].v === 0.2, 'and the move to the right');
ok((await toastText()).includes('Pasted 2 keyframes at 0.50 s'), `pasting says where (${await toastText()})`);
const w0 = await inkWidth(S + 0.4), w1 = await inkWidth(S + 1.6);
ok(w0.w > 20 && w1.w > w0.w * 1.8, `the export shows B growing to twice the width (${w0.w} to ${w1.w} px)`);
ok(Math.abs(w0.mid - 336) < 8 && Math.abs(w1.mid - 336) < 8, `and sitting a fifth of the width right of centre, as A does (${w0.mid?.toFixed(0)}, ${w1.mid?.toFixed(0)})`);
ok((await page.locator(`[data-clip="${B.id}"] .clip-kf`).count()) === 2, 'its keyframe marks show on the timeline');

// 3. Near the end, what falls past it is left out.
await seek(S + B.duration - 0.4);
await page.keyboard.press('Control+Shift+V');
await wait(400);
ok((await toastText()).includes('Pasted 1 keyframe') && (await toastText()).includes('fell past the end'), `pasting near the end says one fell past it (${await toastText()})`);
await undo();
b = await clip(B.id);
ok(b.transform.scale.keys.length === 2, 'undo takes that paste back');

// 4. Shift-click a mark to copy only that one.
await select([A.id]);
await wait(200);
const marks = page.locator(`[data-clip="${A.id}"] .clip-kf`);
ok((await marks.count()) === 2, 'A shows its two keyframe marks');
await marks.nth(1).click({ modifiers: ['Shift'] });
await wait(200);
ok((await marks.nth(1).getAttribute('aria-pressed')) === 'true' && (await marks.nth(0).getAttribute('aria-pressed')) === 'false', 'Shift-click chooses one mark');
await blur();
await page.keyboard.press('Control+Shift+C');
await wait(300);
ok((await toastText()).includes('Copied 1 keyframe'), `copying takes only the chosen mark (${await toastText()})`);
await select([B.id]);
await seek(S + 0.2);
await page.keyboard.press('Control+Shift+V');
await wait(400);
b = await clip(B.id);
ok(b.transform.scale.keys.some((k) => Math.abs(k.t - 0.2) < 1e-6 && k.v === 2) && b.transform.scale.keys.length === 3, `the chosen key lands at the playhead on B (${JSON.stringify(b.transform.scale.keys.map((k) => [k.t, k.v]))})`);

// 5. Onto two clips at once.
await select([A.id, B.id]);
await seek(0);
await page.keyboard.press('Control+Shift+V');
await wait(400);
ok((await toastText()).includes('on 2 clips'), `pasting onto two clips at once (${await toastText()})`);
const a = await clip(A.id);
ok(a.transform.scale.keys.some((k) => Math.abs(k.t) < 1e-6 && k.v === 2), 'A gets it at the playhead');
b = await clip(B.id);
ok(b.transform.scale.keys.some((k) => Math.abs(k.t) < 1e-6 && k.v === 2), 'and B, whose start is past the playhead, at its start');

// 6. The shortcuts list.
await blur();
await page.keyboard.press('Shift+?');
await wait(400);
const sheet = await page.locator('body').innerText();
ok(/Copy keyframes/.test(sheet) && /Paste keyframes at the playhead/.test(sheet), 'the shortcuts list names both');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
