// Polish pass, speed: sample clips kept after the first time, long timelines that draw only what is near view,
// edits that keep unchanged clips as they were, and the home screen picture made without stalling editing.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };

const openSample = async () => {
  const seen = new Set();
  const t0 = Date.now();
  await page.click('text=Open a sample project');
  // watch the busy line while the clips are made
  for (;;) {
    const s = await page.evaluate(() => ({ busy: window.__clipora.app.get().busy, n: window.__clipora.editor.get().project?.clips?.length ?? 0, screen: window.__clipora.app.get().screen }));
    if (s.busy) seen.add(s.busy);
    if (!s.busy && s.screen === 'editor' && s.n >= 5) break;
    if (Date.now() - t0 > 180000) break;
    await page.waitForTimeout(100);
  }
  return { ms: Date.now() - t0, seen: [...seen] };
};
// keeps the project's clip and track objects on the page, to compare after the next change
const remember = () => page.evaluate(() => {
  const p = window.__clipora.editor.get().project;
  window.__before = { p, clips: new Map(p.clips.map(c => [c.id, c])), tracks: new Map(p.tracks.map(t => [t.id, t])) };
});
const compare = () => page.evaluate(() => {
  const b = window.__before;
  const now = window.__clipora.editor.get().project;
  let kept = 0, fresh = 0;
  for (const c of now.clips) (b.clips.get(c.id) === c ? kept++ : fresh++);
  return { kept, fresh, n: now.clips.length, changed: now !== b.p, tracksKept: now.tracks.every(t => b.tracks.get(t.id) === t), start: now.clips.find(c => c.id === 'big3')?.start };
});

await page.goto(URL);
await page.waitForSelector('text=Create a new video');
await page.evaluate(async () => { if ('caches' in window) await caches.delete('clipora-samples-v1'); });

// ---- the first sample project makes its clips and shows how far it has got
const first = await openSample();
ok(first.seen.some(s => /\d+%/.test(s)), `making the sample clips shows a percentage (${first.seen.slice(0, 3).join(' | ')})`);
const kept = await page.evaluate(async () => {
  const c = await caches.open('clipora-samples-v1');
  return (await c.keys()).map(r => decodeURIComponent(new URL(r.url).pathname));
});
ok(kept.length === 4, `the sample clips are kept for next time (${kept.join(', ')})`);

// ---- back home: the project has its picture
await page.click('button[aria-label="Back to projects"]');
await page.waitForSelector('.project-card');
const bg = await page.locator('.project-card .project-thumb').first().evaluate(e => e.style.backgroundImage);
ok(bg.startsWith('url("data:image/jpeg'), 'closing the project saves its picture for the home screen');

// ---- the second sample project opens from the kept clips
const second = await openSample();
ok(second.ms < first.ms / 2, `the second sample project opens faster (${second.ms} ms against ${first.ms} ms)`);
ok(!second.seen.some(s => /\d+%/.test(s)), 'and has no clips to make');
const kinds = await page.evaluate(() => [...new Set(window.__clipora.editor.get().project.clips.map(c => c.kind))].sort().join(','));
ok(/video/.test(kinds) && /audio/.test(kinds), `it has the same kinds of clip (${kinds})`);
await page.waitForTimeout(1500);

// ---- a long timeline draws only the clips near view
await page.evaluate(() => {
  const ed = window.__clipora.editor;
  const proj = structuredClone(ed.get().project);
  const base = proj.clips.find(x => x.kind === 'text');
  for (let i = 0; i < 400; i++) { const k = structuredClone(base); k.id = 'big' + i; k.start = 4 + i * 0.5; k.duration = 0.4; proj.clips.push(k); }
  ed.set({ project: proj, zoom: 80, selection: [] });
});
await page.waitForTimeout(400);
const count0 = await page.locator('.clip').count();
ok(count0 > 5 && count0 < 200, `with 400 more clips, only ${count0} are drawn`);
const has = async id => (await page.locator(`.clip[data-clip="${id}"]`).count()) > 0;
ok(await has('big0'), 'the first clip in view is drawn');
ok(!(await has('big399')), 'a clip far off to the right is not');
await page.locator('.tl-scroll').evaluate(e => { e.scrollLeft = e.scrollWidth; e.dispatchEvent(new Event('scroll')); });
await page.waitForTimeout(400);
ok(await has('big399'), 'scrolling to the end draws it');
ok(!(await has('big0')), 'and drops the first one');
// a selected clip stays drawn wherever it is
await page.evaluate(() => window.__clipora.editor.set({ selection: ['big0'] }));
await page.waitForTimeout(200);
ok(await has('big0'), 'a selected clip off screen is still drawn');
await page.locator('.tl-scroll').evaluate(e => { e.scrollLeft = 0; e.dispatchEvent(new Event('scroll')); });
await page.waitForTimeout(400);

// ---- an edit keeps the clips it did not touch as the very same objects
await page.evaluate(() => window.__clipora.editor.set({ selection: ['big3'] }));
const start0 = await page.evaluate(() => window.__clipora.editor.get().project.clips.find(c => c.id === 'big3').start);
await remember();
await page.keyboard.press('Alt+ArrowRight');
await page.waitForTimeout(200);
const a = await compare();
ok(a.start > start0, `nudging moves the clip (${start0} to ${a.start?.toFixed(3)})`);
ok(a.changed && a.fresh === 1 && a.kept === a.n - 1, `after a nudge, only the moved clip is new (${a.fresh} new, ${a.kept} kept)`);
ok(a.tracksKept, 'and every track is kept');
await remember();
await page.keyboard.press('Control+Z');
await page.waitForTimeout(200);
const u = await compare();
ok(Math.abs(u.start - start0) < 1e-6, `undo puts the clip back (${u.start})`);
ok(u.fresh === 1 && u.kept === u.n - 1, `undo keeps the other clips too (${u.kept} of ${u.n})`);
await remember();
await page.keyboard.press('Control+Shift+Z');
await page.waitForTimeout(200);
const r = await compare();
ok(r.start > start0 && r.fresh === 1 && r.kept === r.n - 1, `and so does redo (${r.kept} of ${r.n})`);

// ---- editing a long project stays quick
const t0 = await page.evaluate(() => performance.now());
for (let i = 0; i < 10; i++) await page.keyboard.press('Alt+ArrowRight');
await page.evaluate(() => new Promise(res => requestAnimationFrame(() => setTimeout(res, 0))));
const t1 = await page.evaluate(() => performance.now());
ok(t1 - t0 < 4000, `ten nudges on a 400-clip timeline take ${Math.round(t1 - t0)} ms`);
const zoomMs = await page.evaluate(async () => {
  const ed = window.__clipora.editor; const frame = () => new Promise(res => requestAnimationFrame(() => setTimeout(res, 0)));
  const t = performance.now(); for (let i = 0; i < 5; i++) { ed.set({ zoom: 30 + i * 20 }); await frame(); } return (performance.now() - t) / 5;
});
ok(zoomMs < 400, `a zoom step on a 400-clip timeline takes ${Math.round(zoomMs)} ms`);

await page.screenshot({ path: out + 'perf-timeline.png' });
ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
