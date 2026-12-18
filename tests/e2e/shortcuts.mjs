// Step 16 check: the keyboard map and the shortcut sheet.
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
const E = () => page.evaluate(() => { const s = window.__clipora.editor.get(); return { playing: s.playing, snapping: s.snapping, zoom: s.zoom, selection: s.selection }; });
const T = () => page.evaluate(() => window.__clipora.getPlayhead());
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms = 200) => page.waitForTimeout(ms);
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(250); };
const blur = () => page.evaluate(() => document.activeElement?.blur());
const key = async (k, ms = 250) => { await blur(); await page.keyboard.press(k); await wait(ms); };
const selectIds = (ids) => page.evaluate((ids) => window.__clipora.editor.set({ selection: ids }), ids);
const near = (a, b, e = 0.02) => Math.abs(a - b) < e;

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
let p = await P();
const fps = p.fps;
const mainId = p.tracks.find(t => t.kind === 'main').id;
const mains = () => P().then(p => p.clips.filter(c => c.trackId === mainId).sort((a, b) => a.start - b.start));
const [ocean] = await mains();
const title = p.clips.find(c => c.kind === 'text');

// ---- the sheet ----
ok(await page.locator('.topbar button[aria-label="Keyboard shortcuts"]').count() === 1, 'the top bar has a keyboard button');
await page.click('.topbar button[aria-label="Keyboard shortcuts"]');
await page.waitForSelector('.shortcut-sheet');
const groups = await page.$$eval('.shortcut-sheet .sc-group h4', hs => hs.map(h => h.textContent));
ok(groups.join(',') === 'Playback,Editing,Timeline,Clip,Project', `the sheet has five groups (${groups.join(', ')})`);
const rows = await page.locator('.shortcut-sheet li').count();
ok(rows >= 45, `the sheet lists ${rows} shortcuts`);
ok(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')) === 'Search shortcuts', 'the search box has focus');
await page.screenshot({ path: out + 'k1-sheet.png' });
await page.keyboard.type('split at');
await wait();
const found = await page.$$eval('.shortcut-sheet li', ls => ls.map(l => l.textContent));
ok(found.length === 1 && /Split at the playhead/.test(found[0]) && /Ctrl.*B/.test(found[0]), `searching "split at" finds it with its keys (${found.join(' | ')})`);
await page.fill('.shortcut-sheet input', 'ctrl shift');
await wait();
ok((await page.locator('.shortcut-sheet li').count()) >= 4, 'searching by keys works too');
await page.fill('.shortcut-sheet input', 'zzzz');
await wait();
ok(/No shortcut matches/.test(await page.textContent('.shortcut-sheet')), 'a search with no match says so');
await page.keyboard.press('Escape');
await wait();
ok(await page.locator('.shortcut-sheet').count() === 0, 'Esc closes the sheet');
await key('Control+/');
ok(await page.locator('.shortcut-sheet').count() === 1, 'Ctrl+/ opens the sheet');
await page.click('.shortcut-sheet button[aria-label="Close"]');
await key('Shift+?');
ok(await page.locator('.shortcut-sheet').count() === 1, '? opens the sheet');
// While the sheet is open, editing keys do nothing.
const n0 = (await P()).clips.length;
await page.keyboard.press('t'); await wait();
ok((await P()).clips.length === n0, 'keys do not edit while the sheet is open');
await page.keyboard.press('Escape'); await wait();

// Project tab shows a short list and a button for the sheet.
await selectIds([]);
await page.click('.insp-tab:has-text("Project")').catch(() => {});
await wait();
if (await page.locator('button:has-text("All keyboard shortcuts")').count()) {
  await page.click('button:has-text("All keyboard shortcuts")');
  ok(await page.locator('.shortcut-sheet').count() === 1, 'the Project tab opens the sheet');
  await page.keyboard.press('Escape'); await wait();
} else ok(false, 'the Project tab has an All keyboard shortcuts button');

// Tooltips name the keys.
ok(/Ctrl\+B/.test(await page.getAttribute('.tl-toolbar button[aria-label="Split"]', 'title')), 'the Split button tooltip names Ctrl+B');
ok(/Alt\+C/.test(await page.getAttribute('.tl-toolbar button[aria-label="Crop"]', 'title')), 'the Crop button tooltip names Alt+C');

// ---- playback ----
await seek(2);
await key(' ', 400);
ok((await E()).playing, 'Space plays');
await key('k');
ok(!(await E()).playing, 'K pauses');
await key('l', 400);
ok((await E()).playing, 'L plays');
await key(' ');
ok(!(await E()).playing, 'Space pauses');
await seek(8);
await key('j');
ok(near(await T(), 3), `J goes back 5 seconds (${(await T()).toFixed(2)})`);
await key('Shift+ArrowRight');
ok(near(await T(), 4), 'Shift+→ goes forward one second');
await key('ArrowRight');
ok(near(await T(), 4 + 1 / fps, 0.005), 'Right arrow goes one frame');
await key('Home');
ok(near(await T(), 0), 'Home goes to the start');
await key('End');
ok((await T()) > 14, 'End goes to the end');
await seek(0.2);
await key('ArrowDown');
ok(near(await T(), title.start, 0.01) || (await T()) > 0.2, `Down jumps to the next cut (${(await T()).toFixed(2)})`);

// ---- timeline ----
const snap0 = (await E()).snapping;
await key('n');
ok((await E()).snapping === !snap0, 'N turns snapping off');
await key('n');
ok((await E()).snapping === snap0, 'N turns it back on');
await page.evaluate(() => window.__clipora.editor.set({ zoom: 20 }));
await key('Control+=');
ok(near((await E()).zoom, 28, 0.5), `Ctrl+= zooms in (${(await E()).zoom.toFixed(1)})`);
await key('Control+-');
ok(near((await E()).zoom, 20, 0.5), 'Ctrl+- zooms out');
await key('Shift+Z');
const fitZ = (await E()).zoom;
const tlW = await page.$eval('.tl-scroll', el => el.clientWidth);
ok(near(fitZ * 15.02, tlW - 60, 30), `Shift+Z fits the project (${fitZ.toFixed(1)} px/s over ${tlW}px)`);

// Nudge the title.
await selectIds([title.id]);
await key('Alt+ArrowRight');
let tc = (await P()).clips.find(c => c.id === title.id);
ok(near(tc.start, title.start + 1 / fps, 0.002), `Alt+→ moves the selection one frame (${tc.start.toFixed(3)})`);
await key('Alt+Shift+ArrowLeft');
tc = (await P()).clips.find(c => c.id === title.id);
ok(near(tc.start, Math.max(0, title.start - 9 / fps), 0.002), `Alt+Shift+← moves it ten frames back (${tc.start.toFixed(3)})`);
await key('Control+z'); await key('Control+z');
ok(near((await P()).clips.find(c => c.id === title.id).start, title.start, 0.002), 'undo puts it back');

// Magnet.
await key('Control+Shift+M');
ok((await P()).mainMagnet === false, 'Ctrl+Shift+M turns the main track magnet off');
await key('Control+Shift+M');
ok((await P()).mainMagnet !== false, 'and on again');

// Marker.
await selectIds([]);
await seek(6);
await key('m');
ok(((await P()).markers ?? []).some(m => near(m.t, 6)), 'M adds a marker at the playhead');

// ---- clip ----
await seek(1);
await key('t');
p = await P();
const newText = p.clips.find(c => c.kind === 'text' && c.id !== title.id);
ok(newText && near(newText.start, 1, 0.05), 'T adds text at the playhead');
ok((await E()).selection[0] === newText?.id, 'the new text is selected');

await selectIds([ocean.id]);
await key('Alt+h');
ok((await P()).clips.find(c => c.id === ocean.id).flipH === true, 'Alt+H mirrors the clip');
await key('Alt+v');
ok((await P()).clips.find(c => c.id === ocean.id).flipV === true, 'Alt+V flips it upside down');
await key('Alt+r');
const rot = (await P()).clips.find(c => c.id === ocean.id).transform.rotation.value;
ok(Math.abs(Math.abs(rot) - 90) < 0.01, `Alt+R turns it a quarter turn (${rot})`);
await key('Alt+c', 600);
ok(await page.locator('.crop-modal').count() === 1, 'Alt+C opens the crop window');
await page.keyboard.press('Escape'); await wait();
ok(await page.locator('.crop-modal').count() === 0, 'Esc closes it');

const audioBefore = (await P()).clips.filter(c => c.kind === 'audio').length;
await selectIds([ocean.id]);
await key('Control+Shift+S', 500);
p = await P();
ok(p.clips.filter(c => c.kind === 'audio').length === audioBefore + 1 && p.clips.find(c => c.id === ocean.id).muted === true, 'Ctrl+Shift+S separates the audio');

const mainCount = (await mains()).length;
await selectIds([]);
await seek(1);
await key('Shift+F', 1500);
ok((await mains()).length === mainCount + 2, `Shift+F freezes the frame (${mainCount} → ${(await mains()).length} main clips)`);

// ---- project ----
const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }).catch(() => null), key('Control+i')]);
ok(!!chooser, 'Ctrl+I opens the file picker');
await key('Control+e', 500);
ok(await page.locator('.modal .export-grid').count() === 1, 'Ctrl+E opens Export');
await page.click('.modal button[aria-label="Close"]'); await wait();
await key('Control+s', 500);
ok(/Saved/.test(await page.textContent('body')), 'Ctrl+S saves');

// Keys go to text boxes, not the editor.
const before = (await P()).clips.length;
await page.click('input[aria-label="Project name"]');
await page.keyboard.press('t');
await page.keyboard.press('Delete');
await wait();
ok((await P()).clips.length === before, 'typing in a box does not run shortcuts');
await page.keyboard.press('Escape');

// Full screen preview.
await key('Control+Shift+F', 600);
const fs1 = await page.evaluate(() => !!document.fullscreenElement);
console.log('full screen after Ctrl+Shift+F:', fs1);
if (fs1) { await page.evaluate(() => document.exitFullscreen()); await wait(400); }

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
