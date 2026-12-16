// Polish pass, bugs: a long run of random edits made the way a person makes them (keys and selection), with undo
// and redo along the way. After every step the project must still make sense; every so often undo then redo must
// land back on the same project; and at the end the page must not have grown without bound.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
const STEPS = Number(process.env.FUZZ_STEPS || 260);
const SEED = Number(process.env.FUZZ_SEED || 20261216);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required','--js-flags=--expose-gc','--enable-precise-memory-info'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };

// a small seeded random source, so a failing run can be played again
let s = SEED >>> 0;
const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];

await page.goto(URL);
await page.waitForSelector('text=Create a new video');
await page.click('text=Open a sample project');
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length >= 5, null, { timeout: 180000 });
await page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 180000 });
await page.waitForTimeout(1500);

const heap = () => page.evaluate(async () => { window.gc?.(); await new Promise(r => setTimeout(r, 50)); window.gc?.(); return { mb: (performance.memory?.usedJSHeapSize ?? 0) / 1048576, nodes: document.getElementsByTagName('*').length, media: window.__clipora.mediaCount() }; });
const startHeap = await heap();

// what must always hold
const check = () => page.evaluate(() => {
  const p = window.__clipora.editor.get().project;
  const bad = [];
  const tracks = new Set(p.tracks.map(t => t.id));
  const ids = new Set();
  for (const c of p.clips) {
    if (ids.has(c.id)) bad.push('two clips share the id ' + c.id);
    ids.add(c.id);
    if (!tracks.has(c.trackId)) bad.push(c.id + ' is on a missing track');
    if (!(c.duration > 0) || !Number.isFinite(c.duration)) bad.push(c.id + ' has duration ' + c.duration);
    if (!(c.start >= -1e-6) || !Number.isFinite(c.start)) bad.push(c.id + ' starts at ' + c.start);
  }
  for (const t of p.tracks) {
    const cs = p.clips.filter(c => c.trackId === t.id).sort((a, b) => a.start - b.start);
    for (let i = 1; i < cs.length; i++) if (cs[i].start < cs[i - 1].start + cs[i - 1].duration - 1e-4) bad.push(`${cs[i - 1].id} and ${cs[i].id} overlap on ${t.id}`);
  }
  const sel = window.__clipora.editor.get().selection;
  for (const id of sel) if (!ids.has(id)) bad.push('selection holds a missing clip ' + id);
  return bad;
});
const plain = () => page.evaluate(() => { const p = structuredClone(window.__clipora.editor.get().project); delete p.updatedAt; return JSON.stringify(p); });
const ready = () => page.evaluate(() => { const a = document.activeElement; if (a && a !== document.body && /INPUT|TEXTAREA|SELECT/.test(a.tagName) || a?.isContentEditable) a.blur(); });
const key = async k => { await ready(); await page.keyboard.press(k); await page.waitForTimeout(40); };

const actions = {
  select: async () => {
    const ids = await page.evaluate(() => window.__clipora.editor.get().project.clips.map(c => c.id));
    if (ids.length) await page.evaluate(id => window.__clipora.editor.set({ selection: [id] }), pick(ids));
  },
  selectTwo: async () => {
    const ids = await page.evaluate(() => window.__clipora.editor.get().project.clips.filter(c => c.kind !== 'audio').map(c => c.id));
    if (ids.length > 1) { const a = pick(ids); const b = pick(ids.filter(x => x !== a)); await page.evaluate(sel => window.__clipora.editor.set({ selection: sel }), [a, b]); }
  },
  seek: async () => {
    const d = await page.evaluate(() => Math.max(...window.__clipora.editor.get().project.clips.map(c => c.start + c.duration), 1));
    await page.evaluate(t => window.__clipora.seek(t), rnd() * d);
    await page.waitForTimeout(30);
  },
  split: () => key('Control+B'),
  del: () => key('Delete'),
  ripple: () => key('Shift+Delete'),
  dup: () => key('Control+D'),
  copyPaste: async () => { await key('Control+C'); await key('Control+V'); },
  cutPaste: async () => { await key('Control+X'); await key('Control+V'); },
  nudge: () => key(pick(['Alt+ArrowRight', 'Alt+ArrowLeft', 'Alt+Shift+ArrowRight', 'Alt+Shift+ArrowLeft'])),
  text: () => key('T'),
  delLeft: () => key('Q'),
  delRight: () => key('W'),
  turn: () => key(pick(['Alt+R', 'Alt+H', 'Alt+V'])),
  compound: () => key('Alt+G'),
  uncompound: () => key('Alt+Shift+G'),
  undo: () => key('Control+Z'),
  redo: () => key('Control+Shift+Z'),
  zoom: () => key(pick(['Control+=', 'Control+-', 'Shift+Z'])),
  selectAll: async () => { await key('Control+A'); await key('Escape'); },
  marker: () => key('M'),
  play: () => key('Space'),
  frame: () => key(pick(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'])),
  // with the mouse: move a clip along or across tracks
  drag: async () => {
    const box = await visibleClip();
    if (!box) return;
    const x = box.x + box.width * (0.3 + rnd() * 0.4), y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    const dx = (rnd() - 0.5) * 300, dy = pick([0, 0, -44, 44, 88]);
    for (let k = 1; k <= 6; k++) { await page.mouse.move(x + (dx * k) / 6, y + (dy * k) / 6); await page.waitForTimeout(16); }
    await page.mouse.up();
    await page.waitForTimeout(60);
  },
  // drag a trim handle of the selected clip
  trim: async () => {
    const box = await visibleClip(true);
    if (!box) return;
    const h = page.locator('.clip.sel .handle.' + pick(['l', 'r'])).first();
    const hb = await h.boundingBox().catch(() => null);
    if (!hb) return;
    const x = hb.x + hb.width / 2, y = hb.y + hb.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    const dx = (rnd() - 0.5) * 240;
    for (let k = 1; k <= 5; k++) { await page.mouse.move(x + (dx * k) / 5, y); await page.waitForTimeout(16); }
    await page.mouse.up();
    await page.waitForTimeout(60);
  },
  // type a number into a field of the inspector
  field: async () => {
    const boxes = page.locator('.insp-body input[aria-label$=" value"]:visible');
    const n = await boxes.count();
    if (!n) return;
    const b = boxes.nth(Math.floor(rnd() * n));
    await b.click().catch(() => {});
    await b.fill(String(Math.round((rnd() * 500 - 100) * 10) / 10)).catch(() => {});
    await b.press('Enter').catch(() => {});
    await page.waitForTimeout(40);
  },
  // open a compound clip, and come back out
  openCompound: async () => {
    const id = await page.evaluate(() => window.__clipora.editor.get().project.clips.find(c => c.compound)?.id);
    if (!id) return;
    const el = page.locator(`.clip[data-clip="${id}"]`).first();
    if (!(await el.count())) return;
    await el.dblclick().catch(() => {});
    await page.waitForTimeout(80);
  },
  closeCompound: async () => {
    const back = page.locator('[data-testid="compound-back"]');
    if (await back.count()) { await back.click().catch(() => {}); await page.waitForTimeout(80); }
  },
};
// the box of a clip that can be seen in the timeline, selecting it first when asked
const visibleClip = async (select = false) => {
  const sc = await page.locator('.tl-scroll').boundingBox();
  const all = page.locator('.clip');
  const n = await all.count();
  const seen = [];
  for (let k = 0; k < n; k++) {
    const b = await all.nth(k).boundingBox().catch(() => null);
    if (b && b.width > 24 && b.x > sc.x + 4 && b.x + b.width < sc.x + sc.width - 4 && b.y > sc.y && b.y + b.height < sc.y + sc.height) seen.push([k, b]);
  }
  if (!seen.length) return null;
  const [k, b] = pick(seen);
  if (select) {
    const id = await all.nth(k).getAttribute('data-clip');
    await page.evaluate(id => window.__clipora.editor.set({ selection: [id] }), id);
    await page.waitForTimeout(60);
    return (await page.locator(`.clip[data-clip="${id}"]`).boundingBox()) ?? b;
  }
  return b;
};
// weights: selection and moving about often, big changes less often
const bag = [];
for (const [k, w] of Object.entries({ select: 6, selectTwo: 2, seek: 4, split: 4, del: 2, ripple: 1, dup: 3, copyPaste: 2, cutPaste: 1, nudge: 4, text: 2, delLeft: 1, delRight: 1, turn: 2, compound: 1, uncompound: 1, undo: 5, redo: 3, zoom: 2, selectAll: 1, marker: 1, frame: 3, drag: 4, trim: 3, field: 3, openCompound: 1, closeCompound: 1, play: 3 })) for (let i = 0; i < w; i++) bag.push(k);

const done = [];
let firstBad = null, roundTripBad = null, roundTrips = 0, clipMax = 0;
for (let i = 0; i < STEPS; i++) {
  const a = pick(bag);
  done.push(a);
  await actions[a]();
  const bad = await check();
  if (bad.length && !firstBad) firstBad = `step ${i} (${a}): ${bad.slice(0, 3).join('; ')}; last steps ${done.slice(-6).join(' ')}`;
  if (errs.length) break;
  clipMax = Math.max(clipMax, await page.evaluate(() => window.__clipora.editor.get().project.clips.length));
  // every 40 steps: undo a few times, redo the same, and the project must be just as it was
  if (i % 40 === 39 && !roundTripBad) {
    const before = await plain();
    let n = 0;
    for (let k = 0; k < 8; k++) { if (!(await page.evaluate(() => window.__clipora.editor.get().canUndo))) break; await key('Control+Z'); n++; }
    for (let k = 0; k < n; k++) await key('Control+Shift+Z');
    const after = await plain();
    roundTrips++;
    if (after !== before) roundTripBad = `at step ${i}, ${n} undos then ${n} redos changed the project; last steps ${done.slice(-6).join(' ')}`;
  }
}
const counts = {};
for (const a of done) counts[a] = (counts[a] ?? 0) + 1;
console.log('steps', done.length, JSON.stringify(counts));
ok(done.length === STEPS, `${STEPS} random edits ran to the end (seed ${SEED})`);
ok(!firstBad, 'the project made sense after every edit' + (firstBad ? ': ' + firstBad : ''));
ok(roundTrips > 0 && !roundTripBad, `undo then redo landed on the same project each time (${roundTrips} checks)` + (roundTripBad ? ': ' + roundTripBad : ''));
ok(clipMax > 8, `the run really changed the project (up to ${clipMax} clips)`);

// the preview and player still work after all that
const t = await page.evaluate(() => Math.max(...window.__clipora.editor.get().project.clips.map(c => c.start + c.duration), 0) / 2);
await page.evaluate(t => window.__clipora.seek(t), t);
await page.waitForTimeout(300);
await page.screenshot({ path: out + 'fuzz-end.png' });

// undo all the way back as far as it goes, then the page should not hold on to much more than at the start
for (let k = 0; k < 400; k++) { if (!(await page.evaluate(() => window.__clipora.editor.get().canUndo))) break; await page.evaluate(() => document.activeElement?.blur?.()); await page.keyboard.press('Control+Z'); }
ok(!(await page.evaluate(() => window.__clipora.editor.get().canUndo)), 'undo goes all the way back');
const bad2 = await check();
ok(bad2.length === 0, 'the project still makes sense there' + (bad2.length ? ': ' + bad2.slice(0, 3).join('; ') : ''));
await page.waitForTimeout(500);
const endHeap = await heap();
console.log('heap', JSON.stringify({ start: startHeap, end: endHeap }));
ok(endHeap.mb - startHeap.mb < 60, `memory in use grew by ${(endHeap.mb - startHeap.mb).toFixed(1)} MB over the run`);
ok(endHeap.nodes < startHeap.nodes * 2 + 500, `the page has ${endHeap.nodes} elements against ${startHeap.nodes} at the start`);
ok(endHeap.media === startHeap.media || endHeap.media <= startHeap.media + 3, `media files held: ${endHeap.media} against ${startHeap.media}`);
ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') + ' (last steps ' + done.slice(-8).join(' ') + ')' : ''));
await browser.close();
