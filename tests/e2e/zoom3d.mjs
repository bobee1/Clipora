// Step 102 check: 3D zoom for photos. A photo whose red rises from left to right and green from top to bottom shows,
// in the export, which point of it lands where. A known depth map is put in place (the middle near, the rest far),
// so the parallax can be measured: on Slide left the near middle and the far edge drift opposite ways, and with a
// flat depth nothing drifts; on Push in the near part grows and the far part stays. Strength, Steady, a split, undo,
// Off, the switch with pan and zoom, 3D zoom all photos, the preview, an exported video and a reload (the depth is
// kept) all work. With MODEL=1 the real depth model also runs on a photo of a person.
import zlib from 'zlib';
import fs from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';

function png(w, h, fn) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(fn(x, y), y * (w * 3 + 1) + 1 + x * 3);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PW = 1280, PH = 720;
const ramp = png(PW, PH, (x, y) => [Math.round((x / (PW - 1)) * 255), Math.round((y / (PH - 1)) * 255), 60]);
const plain = png(320, 180, () => [90, 90, 90]);
// The depth put in place: 64 x 36, the middle half near (255), the rest far (0).
const DW = 64, DH = 36;
const nearMiddle = Array.from({ length: DW * DH }, (_, i) => {
  const x = (i % DW + 0.5) / DW, y = (Math.floor(i / DW) + 0.5) / DH;
  return x > 0.25 && x < 0.75 && y > 0.25 && y < 0.75 ? 255 : 0;
});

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
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const clip = async (id) => (await P()).clips.find((c) => c.id === id);
const importFile = async (name, mimeType, buffer) => {
  await page.click('.asset-tab:has-text("Media")').catch(() => {});
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
  await fc.setFiles({ name, mimeType, buffer });
  const add = page.locator(`button[aria-label="Add ${name.replace(/\.[^.]+$/, '')} to the timeline"]`);
  await add.waitFor({ state: 'attached', timeout: 30000 });
  await idle();
  await wait(400);
  return add;
};
/** Export pixels (red, green) at points of the frame, at time t. */
const at = (t, pts) => page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 640, 360), [t, pts]);
const red = async (t, x, y = 0.5) => (await at(t, [[x, y]]))[0][0];
const near = (a, b, d = 7) => Math.abs(a - b) <= d;
const Z = page.locator('[data-testid=zoom3d]');
const move = async (id) => { await Z.locator(`[data-move="${id}"]`).click(); await wait(500); };
const strength = async (pct) => {
  const box = Z.locator('input[aria-label="Strength value"]');
  await box.fill(String(pct));
  await box.press('Enter');
  await wait(400);
};
const putDepth = (id, w, h, data) => page.evaluate(([id, w, h, data]) => void window.__clipora.zoom3d.put(id, w, h, data), [id, w, h, data]);

await page.goto(URL);
await page.locator('.ratio-pick').first().click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await (await importFile('ramp.png', 'image/png', ramp)).evaluate((b) => b.click());
await wait(800);
const pic = (await P()).clips.find((c) => c.kind === 'image');
ok(!!pic && pic.start === 0, `the photo is on the timeline (${pic?.duration} s)`);
const D = pic.duration, END = D - 0.02;
console.log('INFO warp on the GPU here:', await page.evaluate(() => window.__clipora.zoom3d.gpu()));
await putDepth(pic.mediaId, DW, DH, nearMiddle);
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'video' }), pic.id);
await Z.waitFor({ timeout: 8000 });
ok((await Z.locator('[data-move=off]').getAttribute('aria-pressed')) === 'true', 'the photo’s settings have 3D zoom, off');
ok((await Z.locator('[data-move]').count()) === 7, 'it offers six moves and Off');
ok(near(await red(D / 2, 0.15), 0.15 * 255, 4), 'without it the photo fills the frame as it is');

// 1. Slide left: the near middle and the far edge drift opposite ways.
await move('left');
let c = await clip(pic.id);
ok(c.zoom3d?.move === 'left' && c.zoom3d.strength === 0.6, 'Slide left is set at 60%');
await strength(100);
ok((await clip(pic.id)).zoom3d.strength === 1, 'strength goes to 100%');
const m0 = await red(0.01, 0.5), m1 = await red(END, 0.5), e0 = await red(0.01, 0.15), e1 = await red(END, 0.15);
// From zoom3d.ts: slide 0.07 at full strength, zoom 0.105; near k = 1.185, far k = 1.08.
ok(near(m0, 0.4705 * 255, 6) && near(m1, 0.5295 * 255, 6), `the near middle drifts one way (red ${m0} to ${m1}, about 120 to 135)`);
ok(near(e0, 0.2083 * 255, 6) && near(e1, 0.1435 * 255, 6), `the far edge drifts the other way (red ${e0} to ${e1}, about 53 to 37)`);
ok(m1 - m0 > 8 && e0 - e1 > 8, 'so near and far move apart, as in a real camera move');
const g = (await at(D / 2, [[0.5, 0.5]]))[0][1];
ok(near(g, 128, 6), `it stays level (green ${g} half way)`);

// 2. A flat depth: nothing drifts.
await putDepth(pic.mediaId, 1, 1, [128]);
const f0 = await red(0.01, 0.5), f1 = await red(END, 0.5), fe0 = await red(0.01, 0.15), fe1 = await red(END, 0.15);
ok(near(f0, f1, 2) && near(fe0, fe1, 2), `with a flat depth nothing slides (${f0}/${f1}, ${fe0}/${fe1})`);
await putDepth(pic.mediaId, DW, DH, nearMiddle);

// 3. Push in: the near part grows, the far part stays.
await move('push');
const n0 = await red(0.01, 0.74), n1 = await red(END, 0.74), r0 = await red(0.01, 0.9), r1 = await red(END, 0.9);
ok(near(n0, 0.7376 * 255, 6) && near(n1, 0.6832 * 255, 6), `the near part grows toward the camera (red ${n0} to ${n1}, about 188 to 174)`);
ok(near(r0, r1, 3) && near(r0, 0.896 * 255, 6), `the far part stays where it is (red ${r0} to ${r1})`);
ok(near(await red(END, 0.5), 128, 4), 'the middle stays in the middle');
const q = await red(D / 4, 0.74);
ok(q > n0 - (n0 - n1) / 2 + 1, `Smooth starts gently (red ${q} a quarter of the way)`);
await Z.locator('.seg button:has-text("Steady")').click();
await wait(400);
const qs = await red(D / 4, 0.74);
ok((await clip(pic.id)).zoom3d.ease === 'steady' && qs < q, `Steady moves at one speed (red ${qs} a quarter of the way)`);
await undo();
ok(!(await clip(pic.id)).zoom3d.ease, 'undo puts Smooth back');

// 4. Pull out runs the other way.
await move('pull');
ok(near(await red(0.01, 0.74), n1, 4) && near(await red(END, 0.74), n0, 4), 'Pull out starts close and pulls back');

// 5. A split keeps the move going.
await move('push');
const cutAt = Math.round(D * 0.4 * 30) / 30;
const pre = await red(cutAt - 0.034, 0.74), post = await red(cutAt + 0.034, 0.74), last = await red(END, 0.74);
await page.evaluate((t) => window.__clipora.seek(t), cutAt);
await wait(200);
await blur();
await page.keyboard.press('Control+b');
await wait(500);
const parts = (await P()).clips.filter((x) => x.kind === 'image').sort((a, b) => a.start - b.start);
ok(parts.length === 2 && parts.every((x) => x.zoom3d?.move === 'push') && parts[0].zoom3d.span?.[1] === parts[1].zoom3d.span?.[0], 'the photo is split in two, each half with its part of the move');
const pre2 = await red(cutAt - 0.034, 0.74), post2 = await red(cutAt + 0.034, 0.74), last2 = await red(END, 0.74);
ok(near(pre2, pre, 3) && near(post2, post, 3) && near(last2, last, 3), `the move carries on across the cut as before (${pre2}, ${post2}, ${last2})`);
await undo();
ok((await P()).clips.filter((x) => x.kind === 'image').length === 1, 'undo joins it again');

// 6. Preview: the player draws the same frame.
await page.evaluate((t) => window.__clipora.seek(t), END);
await wait(800);
const pv = await page.evaluate(() => {
  const cv = document.querySelector('.player-frame canvas');
  return Array.from(cv.getContext('2d').getImageData(Math.round(cv.width * 0.74), Math.round(cv.height / 2), 1, 1).data);
});
ok(near(pv[0], n1, 9), `the preview shows the same frame (red ${pv[0]}, export ${n1})`);

// 7. An exported video moves too.
const frames = await page.evaluate(() => window.__clipora.exportFirstFrames?.()).catch((e) => 'error: ' + e.message);
ok(frames && !(typeof frames === 'string'), 'the photo exports as a video' + (typeof frames === 'string' ? ' (' + frames + ')' : ''));

// 8. Pan and zoom and 3D zoom take each other's place.
await page.locator('[data-testid=panzoom] [data-move="zoom-in"]').click();
await wait(400);
c = await clip(pic.id);
ok(!!c.panZoom && !c.zoom3d, 'choosing a pan and zoom move turns 3D zoom off');
ok((await Z.locator('[data-move=off]').getAttribute('aria-pressed')) === 'true', 'and the 3D zoom section shows Off');
await move('orbit');
c = await clip(pic.id);
ok(c.zoom3d?.move === 'orbit' && !c.panZoom, 'choosing 3D zoom turns pan and zoom off');
ok((await page.locator('[data-testid=panzoom] .retouch-look:has-text("Off")').getAttribute('aria-pressed')) === 'true', 'and pan and zoom shows Off');
await strength(100);
const [o0] = await at(0.01, [[0.5, 0.5]]), [oq] = await at(D / 4, [[0.5, 0.5]]), [oh] = await at(D / 2, [[0.5, 0.5]]), [o1] = await at(END, [[0.5, 0.5]]);
ok(near(o0[0], o1[0], 3) && near(o0[1], o1[1], 3) && Math.abs(oq[0] - o0[0]) > 3 && Math.abs(oh[1] - o0[1]) > 4, `Orbit goes round and comes back (middle ${o0.slice(0, 2)}, ${oq.slice(0, 2)}, ${oh.slice(0, 2)}, ${o1.slice(0, 2)})`);

// 9. 3D zoom all photos.
await (await importFile('plain.png', 'image/png', plain)).evaluate((b) => b.click());
await wait(800);
const other = (await P()).clips.find((x) => x.kind === 'image' && x.id !== pic.id);
await putDepth(other.mediaId, 1, 1, [128]);
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'video' }), pic.id);
await Z.waitFor();
await Z.locator('[data-testid=zoom3d-all]').click();
await wait(500);
const photos = (await P()).clips.filter((x) => x.kind === 'image').sort((a, b) => a.start - b.start);
ok(photos.length === 2 && photos.every((x) => x.zoom3d?.move) && photos[0].zoom3d.move !== photos[1].zoom3d.move, `3D zoom all photos gives each its own move (${photos.map((x) => x.zoom3d?.move)})`);
await undo();
ok((await P()).clips.filter((x) => x.zoom3d).length === 1, 'one undo takes it back');

// 10. Reload: the move and the depth are kept.
await move('left');
await strength(100);
const pid = (await P()).id;
await wait(1500);
await page.reload();
await page.waitForSelector('.project-card', { timeout: 20000 });
await page.locator('.project-card').first().click();
await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
await idle();
await wait(1200);
ok((await clip(pic.id))?.zoom3d?.move === 'left', 'a reload keeps the move');
const kept = await page.evaluate((id) => window.__clipora.zoom3d.ensure(id), pic.mediaId);
ok(kept && kept.w === DW && kept.h === DH, `and the depth of the photo, without finding it again (${JSON.stringify(kept)})`);
ok(near(await red(END, 0.5), m1, 4) && near(await red(END, 0.15), e1, 4), 'so it plays the same');
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'video' }), pic.id);
await Z.waitFor();
ok(/Depth found/.test(await Z.locator('[data-testid=zoom3d-note]').textContent()), 'the section says the depth is found');
await move('off');
ok(!(await clip(pic.id)).zoom3d && near(await red(END, 0.15), 0.15 * 255, 4), 'Off shows the photo as it is again');

// 11. The real depth model, on a photo of a person (MODEL=1; it downloads about 27 MB the first time).
if (process.env.MODEL === '1') {
  const person = fs.readFileSync(new globalThis.URL('./fixtures/person.png', import.meta.url));
  await (await importFile('person.png', 'image/png', person)).evaluate((b) => b.click());
  await wait(800);
  const pc = (await P()).clips.find((x) => x.kind === 'image' && x.mediaId !== pic.mediaId && x.mediaId !== other.mediaId);
  await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'video' }), pc.id);
  await Z.waitFor();
  const t0 = Date.now();
  await move('push');
  const r = await page.evaluate((id) => window.__clipora.zoom3d.ensure(id), pc.mediaId);
  ok(!!r && r.w > 100 && r.h > 50, `the depth model finds the photo's depth (${JSON.stringify(r)}, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  const d = await page.evaluate((id) => { const m = window.__clipora.zoom3d.get(id); let lo = 255, hi = 0, s = 0; for (const v of m.data) { lo = Math.min(lo, v); hi = Math.max(hi, v); s += v; } return { lo, hi, mean: s / m.data.length, mid: m.data[Math.floor(m.h / 2) * m.w + Math.floor(m.w / 2)], corner: m.data[2 * m.w + 2] }; }, pc.mediaId);
  ok(d.hi - d.lo > 150, `it spans near and far (${JSON.stringify(d)})`);
  ok(d.mid > d.corner, `the person in the middle is nearer than the corner (${d.mid} > ${d.corner})`);
  ok(/Depth found/.test(await Z.locator('[data-testid=zoom3d-note]').textContent()), 'the section says the depth is found');
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close();
