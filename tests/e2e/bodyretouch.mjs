// Step 113 check: body retouch. Slim waist, wider shoulders, slim arms and smaller head follow the body the pose
// finder found; slim body and longer legs use it as their guide. A drawn figure with its body points given by hand
// checks each tool exactly; the real pose finder is checked on a photo and a video.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(fileURLToPath(import.meta.url));
const personPng = fs.readFileSync(path.join(here, 'fixtures', 'person.png'));
const framecode = fs.readFileSync(path.join(here, 'fixtures', 'framecode.mp4'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push('console: ' + m.text()));
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = (ms) => page.waitForTimeout(ms);
const P = () => page.evaluate(() => window.__clipora.editor.get().project);
const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
const findIdle = () => page.waitForFunction(() => window.__clipora.faces.get().phase === 'idle', null, { timeout: 240000 });
const select = async (id) => { await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'retouch' }), id); await wait(300); };
const setNum = async (label, v) => {
  const box = page.locator(`.insp-body input[aria-label="${label} value"]`);
  await box.click();
  await box.fill(String(v));
  await box.press('Enter');
  await wait(350);
};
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

// The figure, drawn on a 9:16 picture so it fills a 9:16 frame: its places are shares of the frame too.
const FIG = {
  head: [0.5, 0.14, 0.06], torso: [0.38, 0.22, 0.62, 0.55],
  shoulderLeft: [0.4, 0.24], shoulderRight: [0.6, 0.24], elbowLeft: [0.3, 0.36], elbowRight: [0.7, 0.36],
  wristLeft: [0.26, 0.5], wristRight: [0.74, 0.5], hipLeft: [0.44, 0.54], hipRight: [0.56, 0.54],
  kneeLeft: [0.44, 0.74], kneeRight: [0.56, 0.74], ankleLeft: [0.44, 0.9], ankleRight: [0.56, 0.9],
};
const figurePng = Buffer.from(await (async () => {
  await page.goto(URL);
  return page.evaluate((F) => {
    const W = 540, H = 960;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#808080'; g.fillRect(0, 0, W, H);
    // Legs, torso, arms, head: green, blue, red, skin.
    g.fillStyle = '#20a040';
    g.fillRect(0.4 * W, 0.53 * H, 0.08 * W, 0.4 * H);
    g.fillRect(0.52 * W, 0.53 * H, 0.08 * W, 0.4 * H);
    g.fillStyle = '#2050c0';
    g.fillRect(F.torso[0] * W, F.torso[1] * H, (F.torso[2] - F.torso[0]) * W, (F.torso[3] - F.torso[1]) * H);
    g.strokeStyle = '#d02020'; g.lineCap = 'round'; g.lineWidth = 0.06 * W;
    for (const s of ['Left', 'Right']) {
      g.beginPath();
      g.moveTo(F['shoulder' + s][0] * W, F['shoulder' + s][1] * H);
      g.lineTo(F['elbow' + s][0] * W, F['elbow' + s][1] * H);
      g.lineTo(F['wrist' + s][0] * W, F['wrist' + s][1] * H);
      g.stroke();
    }
    g.fillStyle = '#e8b890';
    g.beginPath(); g.ellipse(F.head[0] * W, F.head[1] * H, F.head[2] * W * 1.6, F.head[2] * W * 2, 0, 0, Math.PI * 2); g.fill();
    return c.toDataURL('image/png').split(',')[1];
  }, FIG);
})(), 'base64');

const near = (p, rgb, tol = 60) => Math.abs(p[0] - rgb[0]) + Math.abs(p[1] - rgb[1]) + Math.abs(p[2] - rgb[2]) < tol;
const BLUE = [32, 80, 192], RED = [208, 32, 32], GREEN = [32, 160, 64], SKIN = [232, 184, 144];
const N = 270;
/** How much of a row (y, a share of the frame) is that colour, as a share of the frame's width. */
const rowShare = async (t, y, rgb) => {
  const pts = Array.from({ length: N }, (_, i) => [(i + 0.5) / N, y]);
  const px = await page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 270, 480), [t, pts]);
  return px.filter((p) => near(p, rgb)).length / N;
};
/** How much of a column (x) is that colour between y0 and y1, as a share of the frame's height. */
const colShare = async (t, x, rgb, y0 = 0, y1 = 1) => {
  const pts = Array.from({ length: N }, (_, i) => [x, y0 + ((i + 0.5) / N) * (y1 - y0)]);
  const px = await page.evaluate(([t, pts]) => window.__clipora.stillPixels(t, pts, 270, 480), [t, pts]);
  return (px.filter((p) => near(p, rgb)).length / N) * (y1 - y0);
};
const pct = (a, b) => `${(a * 100).toFixed(1)}% to ${(b * 100).toFixed(1)}%`;

// ---------- a drawn figure, its body given by hand ----------
await page.locator('.ratio-pick:has-text("9:16")').click();
await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
await wait(400);
await (await importFile('figure.png', 'image/png', figurePng)).evaluate((b) => b.click());
await page.waitForFunction(() => window.__clipora.editor.get().project.clips.length === 1, null, { timeout: 10000 });
await wait(500);
let fig = (await P()).clips[0];
await page.evaluate(([id, F]) => {
  const pts = { nose: [0.5, 0.15, 0.99], earLeft: [0.45, 0.14, 0.99], earRight: [0.55, 0.14, 0.99] };
  for (const [k, v] of Object.entries(F)) if (k !== 'head' && k !== 'torso') pts[k] = [v[0], v[1], 0.99];
  window.__clipora.putBody(id, pts);
}, [fig.mediaId, FIG]);
await select(fig.id);
const labels = await page.locator('.insp-section[data-group="body"] .field-label, .insp-section[data-group="body"] label').allTextContents();
const body = await page.locator('.insp-section[data-group="body"]').textContent();
ok(['Slim body', 'Slim waist', 'Wider shoulders', 'Slim arms', 'Smaller head', 'Longer legs'].every((l) => body.includes(l)), 'the Retouch tab’s Body part has slim body, slim waist, wider shoulders, slim arms, smaller head and longer legs');
ok(/each person/.test(body), 'it says it follows each person it finds');
const T = 1;
const base = {
  waist: await rowShare(T, 0.45, BLUE), shoulders: await rowShare(T, 0.27, BLUE), chest: await rowShare(T, 0.33, BLUE),
  arm: await rowShare(T, 0.43, RED), head: await colShare(T, 0.5, SKIN, 0, 0.22), legs: await colShare(T, 0.44, GREEN, 0.5, 1),
  feet: await rowShare(T, 0.96, GREEN),
};
ok(base.waist > 0.2 && base.arm > 0.05 && base.head > 0.1 && base.legs > 0.35, `the figure is drawn as expected (waist ${(base.waist * 100).toFixed(0)}% wide, head ${(base.head * 100).toFixed(0)}% tall)`);

await setNum('Slim waist', 100);
ok((await P()).clips[0].retouch?.waist === 100, 'Slim waist is kept with the clip');
let w = await rowShare(T, 0.45, BLUE), s = await rowShare(T, 0.27, BLUE);
ok(w < base.waist * 0.88, `slim waist narrows the waist (${pct(base.waist, w)} of the width)`);
ok(Math.abs(s - base.shoulders) < 0.015, `and leaves the shoulders as they were (${pct(base.shoulders, s)})`);
ok((await page.locator('[data-testid="face-progress"]').count()) === 0, 'with the body already known, nothing is looked for');
await setNum('Slim waist', 0);

await setNum('Wider shoulders', 100);
s = await rowShare(T, 0.27, BLUE); w = await rowShare(T, 0.45, BLUE);
ok(s > base.shoulders * 1.08, `wider shoulders widens the shoulders (${pct(base.shoulders, s)})`);
ok(Math.abs(w - base.waist) < 0.015, `and leaves the waist as it was (${pct(base.waist, w)})`);
ok(Math.abs((await colShare(T, 0.5, SKIN, 0, 0.22)) - base.head) < 0.01, 'and leaves the head as it was');
await setNum('Wider shoulders', 0);

await setNum('Slim arms', 100);
const arm = await rowShare(T, 0.43, RED);
ok(arm < base.arm * 0.85, `slim arms makes the arms thinner (${pct(base.arm, arm)} of a row across both arms)`);
ok(Math.abs((await rowShare(T, 0.45, BLUE)) - base.waist) < 0.015, 'and leaves the body between them as it was');
await setNum('Slim arms', 0);

await setNum('Smaller head', 100);
const head = await colShare(T, 0.5, SKIN, 0, 0.22);
ok(head < base.head * 0.88, `smaller head shrinks the head (${pct(base.head, head)} of the height)`);
ok(Math.abs((await rowShare(T, 0.45, BLUE)) - base.waist) < 0.01, 'and leaves the body below as it was');
await setNum('Smaller head', 0);

await setNum('Longer legs', 100);
const legs = await colShare(T, 0.44, GREEN, 0.5, 1), feet = await rowShare(T, 0.96, GREEN);
ok(legs > base.legs * 1.05 && feet > base.feet + 0.05, `longer legs starts at the hips the body finder gives and stretches the legs (${pct(base.legs, legs)} of the height, reaching ${(feet * 100).toFixed(0)}% of the bottom row)`);
ok(Math.abs((await rowShare(T, 0.45, BLUE)) - base.waist) < 0.015, 'and leaves the waist above the hips as it was');
await setNum('Longer legs', 0);

await setNum('Slim body', 100);
w = await rowShare(T, 0.45, BLUE);
ok(w < base.waist * 0.95, `slim body follows the body too (${pct(base.waist, w)})`);
await setNum('Slim body', 0);

await page.click('.retouch-looks[aria-label="Retouch looks"] button:has-text("Figure")');
await wait(400);
fig = (await P()).clips[0];
ok(fig.retouch?.waist === 40 && fig.retouch.legs === 30 && fig.retouch.arms === 25 && fig.retouch.shoulders === 20 && fig.retouch.body === 20, 'the Figure look sets a slimmer waist and arms, wider shoulders and longer legs in one tap');
const fw = await rowShare(T, 0.45, BLUE);
ok(fw < base.waist * 0.95, `and the figure changes with it (waist ${pct(base.waist, fw)})`);
await page.evaluate((t) => window.__clipora.seek(t), T);
await wait(500);
await page.screenshot({ path: out + 'body1-figure.png' });

// ---- the export matches: every body tool at full, so the change is plain to see ----
for (const l of ['Slim body', 'Slim waist', 'Wider shoulders', 'Slim arms', 'Smaller head', 'Longer legs']) await setNum(l, 100);
const GRID = [];
for (let gy = 0; gy < 18; gy++) for (let gx = 0; gx < 32; gx++) GRID.push([(gx * 5 + 2.5) / 160, (gy * 5 + 2.5) / 90]);
await page.evaluate(() => document.activeElement?.blur());
await page.click('button:has-text("Export")');
await page.waitForSelector('.modal .export-grid');
await page.waitForFunction(() => document.querySelectorAll('.modal .seg[aria-label="Codec"] button').length === 4, null, { timeout: 15000 });
await wait(1500);
await page.click('.modal .seg[aria-label="Codec"] button:text-is("H.264")');
await page.click('.modal .seg[aria-label="Resolution"] button:text-is("480p")');
await page.click('.modal .btn.primary:has-text("Export")');
await page.waitForSelector('.export-files li', { timeout: 400000 });
await wait(500);
const back = await page.evaluate(async () => {
  const v = document.querySelector('.modal video.export-preview, .modal video');
  const b = await (await fetch(v.src)).blob();
  return window.__clipora.debug.readMedia(b, 1.0);
}).catch((e) => ({ error: String(e) }));
await page.click('.modal button[aria-label="Close"]');
const shown = await page.evaluate(([pts]) => window.__clipora.stillPixels(1.0, pts, 90, 160), [GRID]);
await page.click('.retouch-looks[aria-label="Retouch looks"] button:has-text("None")');
await wait(400);
const plain = await page.evaluate(([pts]) => window.__clipora.stillPixels(1.0, pts, 90, 160), [GRID]);
const dist = (a, b) => a.filter((p, i) => Math.abs(p[0] - b[i][0]) + Math.abs(p[1] - b[i][1]) + Math.abs(p[2] - b[i][2]) > 60).length / a.length;
// (Firefox's video encoder leaves more of its own error in the frame, so the preview is matched less closely there)
ok(!back.error && back.grid && dist(back.grid, plain) > 0.03 && dist(back.grid, shown) < dist(back.grid, plain) * (chromium.name() === 'chromium' ? 1 / 3 : 0.8), `the exported frame is the retouched figure (${back.error ?? ((dist(back.grid, shown) * 100).toFixed(1) + '% off the preview, ' + (dist(back.grid, plain) * 100).toFixed(1) + '% off the plain figure')})`);

// ---------- the real body finder on a photo ----------
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), fig.id);
await page.keyboard.press('Delete');
await wait(300);
await (await importFile('person.png', 'image/png', personPng)).evaluate((b) => b.click());
await wait(600);
const ph = (await P()).clips.find((c) => c.kind === 'image');
await select(ph.id);
const t0 = Date.now();
await page.evaluate(() => {
  window.__seenWork = [];
  const f = window.__clipora.faces;
  const tick = () => { const s = f.get(); if (s.phase === 'working') window.__seenWork.push(document.querySelector('[data-testid="face-progress"]')?.textContent ?? ''); if (window.__seenWork.length < 50) requestAnimationFrame(tick); };
  tick();
});
await setNum('Wider shoulders', 60);
await page.waitForFunction(() => window.__seenWork.some((x) => x), null, { timeout: 60000 }).catch(() => {});
const label = await page.evaluate(() => window.__seenWork.find((x) => x) ?? '');
// Since step 120 each body is looked for round its face, so the faces are found too.
ok(/Finding (the body|faces and the body)/.test(label), `setting a body tool looks for the body by itself (“${label.trim().replace(/\s+/g, ' ')}”)`);
await findIdle();
const found = await page.evaluate((m) => window.__clipora.bodyPoints(m), ph.mediaId);
const seen = found ? Object.entries(found).filter(([, v]) => v[2] >= 0.5).map(([k]) => k) : [];
ok(!!found && ['nose', 'shoulderLeft', 'shoulderRight'].every((k) => seen.includes(k)), `the body finder finds her nose and shoulders in ${((Date.now() - t0) / 1000).toFixed(1)} s (seen: ${seen.join(', ')})`);
if (found) {
  const sl = found.shoulderLeft, sr = found.shoulderRight;
  ok((sl[1] + sr[1]) / 2 > 0.35 && (sl[1] + sr[1]) / 2 < 0.7 && Math.abs(sr[0] - sl[0]) > 0.25 && Math.abs((sl[0] + sr[0]) / 2 - 0.5) < 0.12, `in the right places (shoulders at ${(((sl[1] + sr[1]) / 2) * 100).toFixed(0)}% down, ${(Math.abs(sr[0] - sl[0]) * 100).toFixed(0)}% apart)`);
  ok(!seen.includes('ankleLeft') && !seen.includes('ankleRight'), 'and knows her ankles are out of the picture');
}
// The square photo sits in the middle of the 9:16 frame.
const shY = found ? 0.5 + ((found.shoulderLeft[1] + found.shoulderRight[1]) / 2 - 0.5) * (9 / 16) : 0.47;
const pts = Array.from({ length: 90 }, (_, i) => [0.02 + (i / 89) * 0.96, shY + 0.02]);
const wide = await page.evaluate(([pts]) => window.__clipora.stillPixels(0.5, pts, 270, 480), [pts]);
await setNum('Wider shoulders', 0);
const narrow = await page.evaluate(([pts]) => window.__clipora.stillPixels(0.5, pts, 270, 480), [pts]);
ok(dist(wide, narrow) > 0.08, `wider shoulders changes the photo at shoulder height (${(dist(wide, narrow) * 100).toFixed(0)}% of a row)`);

// ---- kept after a reload, not looked for again ----
await wait(1500);
await page.reload();
await page.waitForSelector('.ratio-pick, .editor', { timeout: 20000 });
if (await page.locator('.ratio-pick').count()) {
  await page.locator('.projects .project-card').first().click();
  await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
}
await wait(1500);
const again = await page.evaluate((m) => window.__clipora.bodyPoints(m), ph.mediaId);
ok(!!again && Math.abs(again.shoulderLeft[0] - found.shoulderLeft[0]) < 1e-4, 'the body found is kept after a reload');
await select(ph.id);
await setNum('Smaller head', 50);
await wait(800);
ok((await page.locator('[data-testid="face-progress"]').count()) === 0, 'so a new body tool on the same photo uses it at once');

// ---------- a video with nobody in it ----------
await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), ph.id);
await page.keyboard.press('Delete');
await wait(300);
await (await importFile('framecode.mp4', 'video/mp4', framecode)).evaluate((b) => b.click());
await wait(600);
const vid = (await P()).clips.find((c) => c.kind === 'video');
await select(vid.id);
await page.evaluate((id) => window.__clipora.editor.get(), vid.id);
await setNum('Slim arms', 50);
await page.waitForFunction(() => window.__clipora.faces.get().phase === 'working', null, { timeout: 20000 }).catch(() => {});
await findIdle();
const vs = await page.evaluate((m) => window.__clipora.bodyStats(m), vid.mediaId);
ok(vs.frames >= 10 && vs.withBody === 0, `a video is looked through frame by frame (${vs.frames} frames, ${vs.withBody} with a body)`);
await wait(300);
ok((await page.locator('[data-testid="no-body"]').count()) === 1, 'and with no one in it, the tab says the body tools have nothing to work on');

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
