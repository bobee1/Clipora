// Step 70 check: your own keyboard shortcuts.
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
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms = 200) => page.waitForTimeout(ms);
const blur = () => page.evaluate(() => document.activeElement?.blur());
const key = async (k, ms = 300) => { await blur(); await page.keyboard.press(k); await wait(ms); };
const keysOf = (id) => page.$eval(`.shortcut-sheet li[data-shortcut="${id}"] .sc-keys`, el => [...el.querySelectorAll('.sc-combo')].map(c => [...c.querySelectorAll('kbd')].map(k => k.textContent).join(' ')).join(' or ') || el.textContent.trim());
const openSheet = async () => { await page.click('.topbar button[aria-label="Keyboard shortcuts"]'); await page.waitForSelector('.shortcut-sheet'); };
const closeSheet = async () => { await page.keyboard.press('Escape'); await wait(); };
const change = async (label) => { await page.click(`.shortcut-sheet button[aria-label="Change ${label}"]`); await wait(150); };
const clipCount = () => P().then(p => p.clips.length);

await page.goto(URL);
await page.evaluate(() => localStorage.removeItem('clipora.keys'));
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);

// ---- change a key ----
await openSheet();
ok(await page.locator('.shortcut-sheet button:has-text("Change keys")').count() === 1, 'the sheet has a Change keys button');
await page.click('.shortcut-sheet button:has-text("Change keys")');
await wait();
ok(await page.locator('.sc-edit-bar').count() === 1, 'changing shows the help line and Reset all keys');
ok(await page.locator('.sc-edit-bar button:has-text("Reset all keys")').isDisabled(), 'Reset all keys is off while nothing is changed');
ok(await page.locator('.shortcut-sheet li[data-shortcut="zoom-wheel"]').count() === 0, 'mouse actions are not listed for changing');
await change('Split at the playhead');
ok(await page.locator('[data-testid="sc-recording"]').count() === 1, 'Change waits for the new keys');
await page.keyboard.down('Alt');
await wait(100);
ok(await page.locator('[data-testid="sc-recording"]').count() === 1, 'holding only Alt keeps waiting');
await page.keyboard.press('x');
await page.keyboard.up('Alt');
await wait();
ok(/Alt X/.test(await keysOf('split')), `Split is now Alt+X (${await keysOf('split')})`);
ok(await page.locator('.shortcut-sheet li[data-shortcut="split"].own').count() === 1, 'the changed row is marked');
ok(await page.locator('.shortcut-sheet button[aria-label="Reset Split at the playhead"]').count() === 1, 'a changed row has Reset');
ok(/Reset all keys \(1\)/.test(await page.textContent('.sc-edit-bar')), 'Reset all keys counts one change');
await page.screenshot({ path: out + 'km1-changed.png' });
await closeSheet();
ok(await page.locator('.shortcut-sheet').count() === 0, 'Esc closes the sheet when not waiting for keys');

// the new key works and the old one doesn't
const p0 = await P();
const ocean = p0.clips.filter(c => c.trackId === p0.tracks.find(t => t.kind === 'main').id).sort((a, b) => a.start - b.start)[0];
await page.evaluate((t) => window.__clipora.seek(t), ocean.start + ocean.duration / 2);
await wait(300);
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
let n0 = await clipCount();
await key('Control+b');
ok(await clipCount() === n0, 'Ctrl+B no longer splits');
await key('Alt+x');
ok(await clipCount() > n0, `Alt+X splits (${n0} to ${await clipCount()})`);
const tip = await page.getAttribute('button[aria-label="Split"]', 'title');
ok(/Alt\+X/.test(tip), `the Split button's tooltip shows the new key (${tip})`);

// ---- a key already in use ----
await openSheet();
await page.click('.shortcut-sheet button:has-text("Change keys")');
await change('Delete left of the playhead');
await page.keyboard.press('w');
await wait();
const conflict = await page.textContent('.sc-conflict').catch(() => '');
ok(/W is used by Delete right of the playhead/.test(conflict), `a key in use is named (${conflict.trim()})`);
ok(/^Q$/.test(await keysOf('del-left')), 'nothing changes before choosing');
await page.click('.sc-conflict button:has-text("Use here")');
await wait();
ok(await keysOf('del-left') === 'W', 'Use here puts it on Delete left');
ok(await keysOf('del-right') === 'No key', 'and takes it off Delete right');

await change('Add text at the playhead');
await page.keyboard.press('Space');
await wait();
ok(/Space is used by Play or pause/.test(await page.textContent('.sc-conflict').catch(() => '')), 'Space is named as Play or pause');
await page.click('.sc-conflict button:has-text("Cancel")');
await wait();
ok(await keysOf('text') === 'T' && /Space/.test(await keysOf('play')), 'Cancel keeps both as they were');

// ---- Esc and keys that can't be used ----
await change('Freeze frame');
await page.keyboard.press('Escape');
await wait();
ok(await page.locator('.shortcut-sheet').count() === 1, 'Esc while waiting only stops waiting');
ok(/Shift F/.test(await keysOf('freeze')), 'and the key stays');
await change('Freeze frame');
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', ctrlKey: true, bubbles: true, cancelable: true })));
await wait();
ok(/browser keeps Ctrl\+W/.test(await page.textContent('.sc-problem').catch(() => '')), 'a browser key is refused with a reason');
await page.keyboard.press('Tab');
await wait();
ok(/kept for closing windows/.test(await page.textContent('.sc-problem').catch(() => '')), 'Tab is refused too');
ok(await page.locator('[data-testid="sc-recording"]').count() === 1, 'still waiting for a key that can be used');
await page.keyboard.press('Alt+Shift+F');
await wait();
ok(/Alt Shift F/.test(await keysOf('freeze')), `Freeze frame is now Alt+Shift+F (${await keysOf('freeze')})`);
await page.screenshot({ path: out + 'km2-conflict.png' });
await page.click('.shortcut-sheet button:has-text("Done changing")');
await wait();
ok(/4 shortcuts are on your own keys/.test(await page.textContent('.shortcut-sheet .kf-hint')), 'the sheet says four shortcuts are on your own keys (Delete right counts, it has no key)');
await closeSheet();

// W now deletes left
await page.evaluate((t) => window.__clipora.seek(t), 1.0);
await wait(300);
const before = await P();
await key('w');
const after = await P();
ok(JSON.stringify(after.clips) !== JSON.stringify(before.clips), 'W now deletes left of the playhead');
await key('Control+z');

// ---- kept after a reload ----
await page.reload();
await page.waitForSelector('.project-card');
await page.click('.project-card');
await page.waitForFunction(() => window.__clipora?.editor && !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
await openSheet();
ok(/Alt X/.test(await keysOf('split')) && (await keysOf('del-left')) === 'W' && (await keysOf('del-right')) === 'No key', 'the keys are kept after a reload');
await page.click('.shortcut-sheet button:has-text("Change keys")');
await page.click('.shortcut-sheet button[aria-label="Reset Split at the playhead"]');
await wait();
ok(/Ctrl B/.test(await keysOf('split')), 'Reset puts Split back on Ctrl+B');
ok(/Reset all keys \(3\)/.test(await page.textContent('.sc-edit-bar')), 'three changes are left');
await page.click('.sc-edit-bar button:has-text("Reset all keys")');
await wait();
ok((await keysOf('del-left')) === 'Q' && (await keysOf('del-right')) === 'W' && /Shift F/.test(await keysOf('freeze')), 'Reset all keys puts every key back');
ok(await page.evaluate(() => localStorage.getItem('clipora.keys')) === null, 'nothing is kept once all keys are back');
await closeSheet();
await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
await page.evaluate((t) => window.__clipora.seek(t), 1.5);
await wait(300);
n0 = await clipCount();
await key('Control+b');
ok(await clipCount() > n0, 'Ctrl+B splits again');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
