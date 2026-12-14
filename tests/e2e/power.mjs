// Step 13 check: timeline power tools.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
const doExport = process.env.SKIP_EXPORT !== '1';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.type() + ': ' + m.text()); });
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const S = () => page.evaluate(() => window.__clipora.editor.get().selection);
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const near = (a, b, e = 0.05) => Math.abs(a - b) < e;
const wait = (ms = 200) => page.waitForTimeout(ms);
const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(350); };
const clip = async (id) => (await P()).clips.find(c => c.id === id);
const mainOf = (p) => { const m = p.tracks.find(t => t.kind === 'main').id; return p.clips.filter(c => c.trackId === m).sort((a, b) => a.start - b.start); };
const blur = () => page.evaluate(() => document.activeElement?.blur());
const key = async (k) => { await blur(); await page.keyboard.press(k); await wait(); };
const undo = () => key('Control+z');
const dbg = async (tag) => { if (process.env.DBG) console.log('DBG', tag, JSON.stringify(mainOf(await P()).map(c=>[c.name.slice(0,3),+c.start.toFixed(3),+c.duration.toFixed(3),+c.inPoint.toFixed(3)]))); };
const deselect = () => page.evaluate(() => window.__clipora.editor.set({ selection: [], markerSel: null }));
const rgbAt = (fx, fy, size = 0.02) => page.evaluate(({ fx, fy, size }) => {
  const cv = document.querySelector('.player-frame canvas');
  const s = Math.max(2, Math.floor(cv.height * size));
  const d = cv.getContext('2d').getImageData(Math.floor(cv.width * fx - s / 2), Math.floor(cv.height * fy - s / 2), s, s).data;
  const o = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { o[0] += d[i]; o[1] += d[i + 1]; o[2] += d[i + 2]; }
  return o.map(v => v / (d.length / 4));
}, { fx, fy, size });
const dist = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0);
const PTS = [[0.39, 0.56], [0.52, 0.56], [0.3, 0.2], [0.7, 0.75]];
const look = async () => { const o = []; for (const [x, y] of PTS) o.push(...await rgbAt(x, y)); return o; };

await page.goto(URL);
await page.click('text=Open a sample project');
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
await wait(800);
let p = await P();
const [ocean, sunset, forest] = mainOf(p);
const text = p.clips.find(c => c.kind === 'text');
const music = p.clips.find(c => c.kind === 'audio');
const mediaCount = await page.locator('.media-grid > *').count();

for (const label of ['Delete left', 'Delete right', 'Freeze frame', 'Reverse', 'Add marker', 'Main track magnet']) {
  ok(await page.locator(`.tl-toolbar button[aria-label="${label}"]`).count() === 1, `the toolbar has ${label}`);
}

// ---- selection box ----
const sb = await page.locator('.tl-scroll').boundingBox();
const zoom = await page.evaluate(() => window.__clipora.editor.get().zoom);
const sl = await page.evaluate(() => document.querySelector('.tl-scroll').scrollLeft);
const xAt = (t) => sb.x + t * zoom - sl;
const tb = await page.locator(`[data-clip="${text.id}"]`).boundingBox();
const mb = await page.locator(`[data-clip="${forest.id}"]`).boundingBox();
await page.mouse.move(xAt(13.5), tb.y + tb.height / 2);
await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(xAt(13.5 - (8.9 * i) / 10), tb.y + tb.height / 2 + ((mb.y + mb.height / 2 - tb.y - tb.height / 2) * i) / 10);
ok(await page.locator('[data-testid="marquee"]').count() === 1, 'dragging on an empty part of the timeline draws a selection box');
await page.mouse.up();
await wait();
let sel = await S();
ok(sel.length === 3 && [ocean, sunset, forest].every(c => sel.includes(c.id)) && !sel.includes(text.id), `the box selects the clips it touches (${sel.length})`);
ok(await page.locator('[data-testid="marquee"]').count() === 0, 'the box goes away on release');
await page.click(`[data-clip="${sunset.id}"]`, { position: { x: 30, y: 40 } });
await wait();
sel = await S();
ok(sel.length === 1 && sel[0] === sunset.id, 'a plain click on one of them selects just that clip');
// a click on empty space still moves the playhead and clears the selection
await page.mouse.click(xAt(12), tb.y + tb.height / 2);
await wait();
ok((await S()).length === 0 && near(await page.evaluate(() => window.__clipora.getPlayhead()), 12, 0.1), 'a click on empty space clears the selection and moves the playhead');

// ---- group move ----
await page.click(`[data-clip="${text.id}"]`, { position: { x: 20, y: 10 } });
await page.click(`[data-clip="${forest.id}"]`, { position: { x: 20, y: 40 }, modifiers: ['Control'] });
ok((await S()).length === 2, 'Ctrl+click adds to the selection');
let b = await page.locator(`[data-clip="${text.id}"]`).boundingBox();
await page.mouse.move(b.x + 20, b.y + 10);
await page.mouse.down();
for (let i = 1; i <= 8; i++) await page.mouse.move(b.x + 20 + (2 * zoom * i) / 8, b.y + 10);
await page.mouse.up();
await wait();
p = await P();
ok(near(p.clips.find(c => c.id === text.id).start, 2.5, 0.1) && mainOf(p)[2].id === forest.id && (await S()).length === 2, `dragging one moves the whole selection (text at ${p.clips.find(c => c.id === text.id).start.toFixed(2)} s)`);
await undo();
ok(near((await clip(text.id)).start, 0.5, 0.01), 'one undo puts the group back');

// ---- copy, cut, paste ----
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), text.id);
await key('Control+c');
await seek(8);
await key('Control+v');
p = await P();
let pasted = p.clips.filter(c => c.kind === 'text' && c.id !== text.id);
ok(pasted.length === 1 && near(pasted[0].start, 8, 0.01) && pasted[0].trackId === text.trackId && (await S())[0] === pasted[0].id, 'Ctrl+C then Ctrl+V pastes a copy at the playhead, on the same track, selected');
ok(pasted[0].text.content === text.text.content && pasted[0].duration === text.duration, 'the copy keeps the text and length');
await key('Control+v');
p = await P();
const third = p.clips.filter(c => c.kind === 'text').find(c => c.id !== text.id && c.id !== pasted[0].id);
ok(third && near(third.start, 8, 0.01) && third.trackId !== text.trackId, 'pasting again where there is no room uses another track');
await undo(); await undo();
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), ocean.id);
await key('Control+c');
await seek(10);
await key('Control+v');
p = await P();
let main = mainOf(p);
ok(main.length === 4 && main[0].id === ocean.id && main[1].id === sunset.id && main[3].id === forest.id && main[2].mediaId === ocean.mediaId, 'a main track clip pastes into the main track at the playhead');
await undo();
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), text.id);
await key('Control+x');
ok(!(await clip(text.id)), 'Ctrl+X cuts the clip');
await seek(1);
await key('Control+v');
p = await P();
ok(p.clips.filter(c => c.kind === 'text').length === 1 && near(p.clips.find(c => c.kind === 'text').start, 1, 0.01), 'and Ctrl+V puts it back');
await undo(); await undo();
ok(!!(await clip(text.id)), 'undo restores the original');

// ---- delete left / right ----
await deselect();
await seek(2);
await key('q');
p = await P();
main = mainOf(p);
ok(near(main[0].duration, 3, 0.02) && near(main[0].start, 0) && near(main[0].inPoint, 2, 0.02) && near(main[1].start, 3, 0.02), 'Q deletes the main clip before the playhead and closes the gap');
await undo();
await seek(2);
await page.click('.tl-toolbar button[aria-label="Delete right"]');
await wait();
main = mainOf(await P());
ok(near(main[0].duration, 2, 0.02) && near(main[1].start, 2, 0.02), 'Delete right deletes after the playhead');
await undo();
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), text.id);
await seek(1.5);
await key('w');
let tx = await clip(text.id);
ok(near(tx.duration, 1, 0.02) && near(tx.start, 0.5), 'W works on the selected overlay clip');
await undo();

// ---- ripple delete ----
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), text.id);
await key('Control+c');
await seek(6);
await key('Control+v');
const copyId = (await S())[0];
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), text.id);
await key('Shift+Delete');
ok(!(await clip(text.id)) && near((await clip(copyId)).start, 3, 0.02), `Shift+Delete removes the clip and pulls the next one on its track back (${(await clip(copyId)).start.toFixed(2)} s)`);
ok(near((await clip(forest.id)).start, forest.start, 0.01), `other tracks stay put (${(await clip(forest.id))?.start})`);
await undo();
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), text.id);
await key('Delete');
ok(near((await clip(copyId)).start, 6, 0.02), 'a plain Delete on an overlay leaves the gap');
await undo(); await undo();

// ---- main track magnet ----
await deselect();
await page.click('.tl-toolbar button[aria-label="Main track magnet"]');
await wait();
p = await P();
ok(p.mainMagnet === false && await page.locator('.tl-toolbar button[aria-label="Main track magnet"][aria-pressed="false"]').count() === 1, 'the magnet button turns the main track magnet off');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), sunset.id);
await key('Delete');
main = mainOf(await P());
ok(main.length === 2 && near(main[1].start, forest.start, 0.01), `with the magnet off, deleting leaves a gap on the main track (${main.map(c=>c.start+'+'+c.duration)})`);
await seek(7);
const gap = await rgbAt(0.5, 0.6);
ok(Math.max(...gap) < 20, `the gap plays as black (${gap.map(v => v.toFixed(0))})`);
b = await page.locator(`[data-clip="${forest.id}"]`).boundingBox();
await page.mouse.move(b.x + 30, b.y + 30);
await page.mouse.down();
for (let i = 1; i <= 8; i++) await page.mouse.move(b.x + 30 + (1.5 * zoom * i) / 8, b.y + 30);
await page.mouse.up();
await wait();
ok(near((await clip(forest.id)).start, forest.start + 1.5, 0.1), `main clips can be dragged into empty space (${(await clip(forest.id)).start.toFixed(2)} s)`);
await page.click('.tl-toolbar button[aria-label="Main track magnet"]');
await wait();
main = mainOf(await P());
ok(main.length === 2 && near(main[1].start, ocean.duration, 0.01) && (await P()).mainMagnet === undefined, 'turning the magnet back on closes the gaps');
await undo(); await undo(); await undo(); await undo();
main = mainOf(await P());
ok(main.length === 3 && near(main[2].start, forest.start, 0.01) && (await P()).mainMagnet === undefined, 'undo steps back through all of it');

// ---- markers ----
await deselect();
await seek(4);
await key('m');
p = await P();
ok(p.markers?.length === 1 && near(p.markers[0].t, 4, 0.01), 'M with nothing selected drops a marker at the playhead');
ok(await page.locator('.marker-flag').count() === 1, 'the marker shows on the ruler');
await seek(7);
await page.click('.tl-toolbar button[aria-label="Add marker"]');
await wait();
p = await P();
ok(p.markers?.length === 2 && near(p.markers[1].t, 7, 0.01), 'the Add marker button adds another');
await seek(5.5);
await key('ArrowDown');
ok(near(await page.evaluate(() => window.__clipora.getPlayhead()), 7, 0.01), `the Down arrow jumps to the next marker (${await page.evaluate(() => window.__clipora.getPlayhead())})`);
await seek(0.2);
const m1 = p.markers[0];
await page.click(`.marker-flag[data-marker="${m1.id}"]`);
await wait();
ok(near(await page.evaluate(() => window.__clipora.getPlayhead()), 4, 0.01), 'clicking a marker moves the playhead to it');
const fb = await page.locator(`.marker-flag[data-marker="${m1.id}"]`).boundingBox();
await page.mouse.move(fb.x + 4, fb.y + 6);
await page.mouse.down();
for (let i = 1; i <= 8; i++) await page.mouse.move(fb.x + 4 + (zoom * 1 * i) / 8, fb.y + 6);
await page.mouse.up();
await wait();
ok(near((await P()).markers.find(m => m.id === m1.id).t, 5, 0.12), `dragging a marker moves it (${(await P()).markers.find(m => m.id === m1.id).t.toFixed(2)} s)`);
await page.dblclick(`.marker-flag[data-marker="${m1.id}"]`);
await wait();
ok(await page.locator('.marker-editor').count() === 1, 'double-clicking opens the marker editor');
await page.fill('.marker-editor input[aria-label="Marker note"]', 'Drop here');
await page.press('.marker-editor input[aria-label="Marker note"]', 'Enter');
await wait();
ok((await P()).markers.find(m => m.id === m1.id).label === 'Drop here', 'a note can be written on a marker');
await page.dblclick(`.marker-flag[data-marker="${m1.id}"]`);
await page.click('.marker-editor .marker-swatch:nth-child(3)');
await wait();
ok((await P()).markers.find(m => m.id === m1.id).color === '#ff5c7a', 'and its colour changed');
await page.click('.marker-editor button:has-text("Delete marker")');
await wait();
ok((await P()).markers.length === 1, 'Delete marker removes it');
await page.click('.marker-flag');
await key('Delete');
ok(!(await P()).markers, 'Delete removes the selected marker');
await undo();
ok((await P()).markers?.length === 1, 'undo brings it back');
await page.screenshot({ path: out + 'p0-markers.png' });

// ---- freeze frame ----
await deselect();
await seek(2);
const atFreeze = await look();
await page.click('.tl-toolbar button[aria-label="Freeze frame"]');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.some(c => c.freeze), null, { timeout: 30000 });
await wait(400);
p = await P();
main = mainOf(p);
const fz = main.find(c => c.freeze);
ok(main.length === 5 && main[1].id === fz.id && near(fz.start, 2, 0.02) && near(fz.duration, 3) && fz.kind === 'image', 'Freeze frame splits the clip and puts a 3-second still at the playhead');
ok(near(main[2].start, 5, 0.02) && near(main[2].inPoint, 2, 0.02) && near(main[3].start, sunset.start + 3, 0.02), 'the rest of the clip and the clips after it move along');
await deselect();
await seek(2.5);
const f1 = await look();
await seek(3.7);
const f3 = await look();
await seek(4.9);
const f2 = await look();
ok(dist(f1, atFreeze) < 60 && dist(f2, f3) < 20, `the still shows the frame from the playhead and holds (${dist(f1, atFreeze).toFixed(0)}, ${dist(f2, f1).toFixed(0)})`);
ok(await page.locator(`[data-clip="${fz.id}"] [aria-label="Freeze frame"]`).count() === 1, 'the still carries a freeze badge');
ok(await page.locator('.media-grid > *').count() === mediaCount, 'the frozen picture stays out of the media panel');
await undo();
ok(mainOf(await P()).length === 3, 'undo takes the freeze frame out');

// ---- reverse ----
await seek(sunset.start + 0.2);
const fwdStart = await look();
await seek(sunset.start + 4.8);
const fwdEnd = await look();
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), sunset.id);
const t0 = Date.now();
await page.click('.tl-toolbar button[aria-label="Reverse"]');
await page.waitForSelector(`[data-clip="${sunset.id}"] .rev-progress`, { timeout: 10000 }).then(() => ok(true, 'the clip shows how far reversing has got')).catch(() => ok(false, 'the clip shows how far reversing has got'));
await page.waitForFunction((id) => !!window.__clipora.editor.get().project.clips.find(c => c.id === id)?.reversed, sunset.id, { timeout: 120000 });
const took = (Date.now() - t0) / 1000;
await wait(600);
let rv = await clip(sunset.id);
ok(rv.reversed.mediaId === sunset.mediaId && rv.mediaId !== sunset.mediaId && rv.inPoint === 0 && near(rv.duration, sunset.duration, 1e-6), `Reverse makes a backwards copy and keeps the clip's place (${took.toFixed(1)} s)`);
ok(await page.locator(`[data-clip="${sunset.id}"] [aria-label="Reversed"]`).count() === 1 && await page.locator('.tl-toolbar button[aria-label="Play forwards"]').count() === 1, 'the clip shows a Reversed badge and the button turns into Play forwards');
await deselect();
await seek(sunset.start + 0.2);
const revStart = await look();
await seek(sunset.start + 4.8);
const revEnd = await look();
ok(dist(revStart, fwdEnd) < dist(revStart, fwdStart) && dist(revEnd, fwdStart) < dist(revEnd, fwdEnd), `the reversed clip starts with the old ending (${dist(revStart, fwdEnd).toFixed(0)} vs ${dist(revStart, fwdStart).toFixed(0)}) and ends with the old start`);
ok(await page.locator('.media-grid > *').count() === mediaCount, 'the reversed copy stays out of the media panel');
await page.screenshot({ path: out + 'p1-reversed.png' });
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), sunset.id);
await page.click('.tl-toolbar button[aria-label="Play forwards"]');
await wait();
rv = await clip(sunset.id);
ok(!rv.reversed && rv.mediaId === sunset.mediaId && near(rv.inPoint, 0, 0.01), 'Play forwards goes back to the original');
const t1 = Date.now();
await page.click('.tl-toolbar button[aria-label="Reverse"]');
await page.waitForFunction((id) => !!window.__clipora.editor.get().project.clips.find(c => c.id === id)?.reversed, sunset.id, { timeout: 120000 });
ok(Date.now() - t1 < 1500, 'reversing the same clip again is instant');
await undo();
ok(!(await clip(sunset.id)).reversed, 'undo goes back too');
await page.click('.tl-toolbar button[aria-label="Reverse"]');
await page.waitForFunction((id) => !!window.__clipora.editor.get().project.clips.find(c => c.id === id)?.reversed, sunset.id, { timeout: 120000 });

if (doExport) {
  await deselect();
  await page.click('button:has-text("Export")');
  await page.click('.modal .seg button:has-text("720p")');
  const e0 = Date.now();
  await page.click('.modal .btn.primary:has-text("Export")');
  await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
  console.log('export', ((Date.now() - e0) / 1000).toFixed(1), 's:', await page.textContent('.modal .muted'));
  const ex = await page.evaluate(async ({ t, pts }) => {
    const v = document.querySelector('.modal video');
    if (!v.videoWidth) await new Promise(r => v.addEventListener('loadeddata', r, { once: true }));
    v.currentTime = t;
    await new Promise(r => v.addEventListener('seeked', r, { once: true }));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d'); g.drawImage(v, 0, 0);
    window.__exportFrame = c.toDataURL('image/png');
    const o = [];
    for (const [fx, fy] of pts) { const s = 12; const d = g.getImageData(c.width * fx - s / 2, c.height * fy - s / 2, s, s).data; const a = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { a[0] += d[i]; a[1] += d[i + 1]; a[2] += d[i + 2]; } o.push(...a.map(x => x / (d.length / 4))); }
    return o;
  }, { t: sunset.start + 0.2, pts: PTS });
  fs.writeFileSync(out + 'p2-export-frame.png', Buffer.from((await page.evaluate(() => window.__exportFrame)).split(',')[1], 'base64'));
  ok(dist(ex, fwdEnd) < dist(ex, fwdStart), `the export plays the clip backwards (${dist(ex, fwdEnd).toFixed(0)} vs ${dist(ex, fwdStart).toFixed(0)})`);
  await page.click('.modal button[aria-label="Close"]');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
