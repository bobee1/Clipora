// Step 21 check: retouch (skin, face shape, body), with and without the face finder.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const URL = process.argv[2] || 'http://localhost:8767/';
const out = process.env.OUT_DIR || './e2e-out/';
const doExport = process.env.SKIP_EXPORT !== '1';
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(fileURLToPath(import.meta.url));
const personPng = fs.readFileSync(path.join(here, 'fixtures', 'person.png'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };

async function openPage(blockFaces = false) {
  // The face finder is blocked below with a route, which a service worker would answer first.
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    // With the face finder's files held back on purpose, the browser reports the failed loads.
    if (blockFaces && /Failed to load resource|face_mesh/.test(m.text())) return;
    errs.push(m.type() + ': ' + m.text());
  });
  if (blockFaces) await page.route(/face_mesh/, (r) => r.abort());
  return { page, errs };
}

function helpers(page) {
  const wait = (ms) => page.waitForTimeout(ms);
  const P = () => page.evaluate(() => window.__clipora.editor.get().project);
  const idle = () => page.waitForFunction(() => !window.__clipora.app.get().busy, null, { timeout: 90000 });
  const seek = async (t) => { await page.evaluate((t) => window.__clipora.seek(t), t); await wait(400); };
  const facesIdle = () => page.waitForFunction(() => window.__clipora.faces.get().phase === 'idle', null, { timeout: 240000 });
  const setNum = async (label, v) => {
    const box = page.locator(`.insp-body input[aria-label="${label} value"]`);
    await box.click();
    await box.fill(String(v));
    await box.press('Enter');
    await wait(300);
  };
  const select = async (id) => {
    await page.evaluate((id) => window.__clipora.editor.set({ selection: [id], inspectorTab: 'retouch' }), id);
    await wait(250);
  };
  const importFile = async (name, mimeType, buffer) => {
    await page.click('.asset-tab:has-text("Media")').catch(() => {});
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.import-box .btn.primary')]);
    await fc.setFiles({ name, mimeType, buffer });
    const stem = name.replace(/\.[^.]+$/, '');
    const add = page.locator(`button[aria-label="Add ${stem} to the timeline"]`);
    await add.waitFor({ state: 'attached', timeout: 30000 });
    await idle();
    await wait(500);
    return add;
  };
  // The photo is square, centred on a 16:9 frame: a point on it, as shares of the frame.
  const onPic = ([ix, iy]) => [0.5 + (ix - 0.5) * (9 / 16), iy];
  /** Pixels of a square patch of the preview around a point on the photo; size is a share of the frame height. */
  const patch = (pt, size = 0.03) => page.evaluate(({ fx, fy, size }) => {
    const cv = document.querySelector('.player-frame canvas');
    const s = Math.max(3, Math.floor(cv.height * size));
    return Array.from(cv.getContext('2d').getImageData(Math.floor(cv.width * fx - s / 2), Math.floor(cv.height * fy - s / 2), s, s).data);
  }, { fx: onPic(pt)[0], fy: onPic(pt)[1], size });
  const newPhotoProject = async () => {
    await page.goto(URL);
    await page.locator('.ratio-pick').first().click();
    await page.waitForFunction(() => window.__clipora.app.get().screen === 'editor', null, { timeout: 20000 });
    await wait(400);
    await (await importFile('person.png', 'image/png', personPng)).evaluate((b) => b.click());
    await wait(600);
    await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
    await wait(150);
    await page.click('.insp-body .seg button:has-text("Color")');
    await wait(200);
    return (await P()).clips.find((c) => c.kind === 'image');
  };
  return { wait, P, idle, seek, facesIdle, setNum, select, importFile, onPic, patch, newPhotoProject };
}

const lum = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
const stats = (d) => {
  let s = 0, s2 = 0, sat = 0;
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    const l = lum(d, i);
    s += l; s2 += l * l;
    sat += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
  }
  const mean = s / n;
  return { mean, std: Math.sqrt(Math.max(0, s2 / n - mean * mean)), sat: sat / n };
};
/** Mean absolute change per channel between two patches. */
const change = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) if (i % 4 !== 3) s += Math.abs(a[i] - b[i]); return s / (a.length * 0.75); };
/** Fine grain: how far each pixel's brightness is from the average of its four neighbours. */
const rough = (d) => {
  const s = Math.round(Math.sqrt(d.length / 4));
  const L = (x, y) => lum(d, (y * s + x) * 4);
  let t = 0, n = 0;
  for (let y = 1; y < s - 1; y++) for (let x = 1; x < s - 1; x++) { t += Math.abs(L(x, y) - (L(x - 1, y) + L(x + 1, y) + L(x, y - 1) + L(x, y + 1)) / 4); n++; }
  return t / n;
};
const f1 = (v) => v.toFixed(1);

// Points on the photo (shares of the picture), from the face finder's result on this photo.
const pts = {
  cheek: [0.41, 0.24],
  wall: [0.62, 0.07],
  teeth: [0.437, 0.286],
  eye: [0.395, 0.199],
  underEye: [0.395, 0.217],
  contour: [0.358, 0.27],
  low: [0.3, 0.93],
};

// ======== with the face finder ========
{
  const { page, errs } = await openPage();
  const h = helpers(page);
  const { wait, P, setNum, select, patch } = h;
  const photo = await h.newPhotoProject();
  ok(!!photo, 'the photo is on a 16:9 timeline over black');
  await select(photo.id);
  const tab = page.locator('.insp-tab:has-text("Retouch")');
  ok(await tab.count() === 1 && (await tab.getAttribute('aria-selected')) === 'true', 'photos have a Retouch tab');
  const looks = await page.locator('.retouch-looks[aria-label="Retouch looks"] button').allTextContents();
  ok(looks.join(',') === 'None,Natural,Glow,Sculpt,Doll,Figure', `it offers the looks ${looks.join(', ')}`);
  ok((await page.locator('.retouch-looks[aria-label="Retouch looks"] button:has-text("None")').getAttribute('aria-pressed')) === 'true', 'None is on for a new clip');
  const sliders = await page.locator('.insp-body .insp-section:not([data-testid=makeup]) input[type="range"]').count();
  ok(sliders === 16, `and 16 amounts in Skin and features, Face shape and Body (${sliders})`);
  await page.screenshot({ path: out + 'r1-tab.png' });

  const base = {};
  for (const [k, pt] of Object.entries(pts)) base[k] = await patch(pt, ['teeth', 'eye', 'underEye'].includes(k) ? 0.012 : 0.03);
  const again = async (k) => patch(pts[k], ['teeth', 'eye', 'underEye'].includes(k) ? 0.012 : 0.03);

  // ---- skin tools work straight away, without finding faces ----
  await setNum('Smooth skin', 100);
  const smooth = await again('cheek');
  ok(rough(smooth) < rough(base.cheek) * 0.75, `Smooth skin 100 evens out her cheek (roughness ${f1(rough(base.cheek))} → ${f1(rough(smooth))})`);
  ok(change(await again('wall'), base.wall) < 2, 'the wall behind her is left alone');
  ok((await page.evaluate(() => window.__clipora.faces.get().phase)) === 'idle' && (await page.evaluate((m) => window.__clipora.faceStats(m).frames, photo.mediaId)) === 0,
    'skin tools need no face finding');
  await page.keyboard.press('Control+z');
  await wait(400);
  ok(change(await again('cheek'), base.cheek) < 1.5, 'undo takes the smoothing off');
  await page.keyboard.press('Control+Shift+z');
  await wait(400);
  ok(rough(await again('cheek')) < rough(base.cheek) * 0.75, `redo puts it back (${f1(rough(await again('cheek')))})`);
  await setNum('Smooth skin', 0);
  ok(!(await P()).clips.find((c) => c.id === photo.id).retouch, 'setting it back to 0 leaves no retouch on the clip');

  // ---- face tools find the face by themselves ----
  const t0 = Date.now();
  await setNum('Bigger eyes', 60);
  await h.facesIdle();
  await wait(600);
  const st = await page.evaluate((m) => window.__clipora.faceStats(m), photo.mediaId);
  ok(st.frames === 1 && st.withFaces === 1, `Bigger eyes finds her face first (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  ok(change(await again('eye'), base.eye) > 8, `the eye grows (change ${f1(change(await again('eye'), base.eye))})`);
  ok(change(await again('wall'), base.wall) < 2 && change(await again('teeth'), base.teeth) < 6, 'the wall and the mouth stay as they were');
  await setNum('Bigger eyes', 0);

  await setNum('Slim face', 100);
  ok(change(await again('contour'), base.contour) > 6, `Slim face moves the side of her face in (change ${f1(change(await again('contour'), base.contour))})`);
  ok(change(await again('teeth'), base.teeth) < 6, `and keeps the mouth's shape (change ${f1(change(await again('teeth'), base.teeth))})`);
  await setNum('Slim face', 0);

  await setNum('Whiten teeth', 100);
  const tb = stats(base.teeth), ta = stats(await again('teeth'));
  ok(ta.mean > tb.mean + 4 && ta.sat < tb.sat - 4, `Whiten teeth brightens and whitens the teeth (light ${f1(tb.mean)} → ${f1(ta.mean)}, colour ${f1(tb.sat)} → ${f1(ta.sat)})`);
  ok(change(await again('cheek'), base.cheek) < 2, 'and leaves her cheek alone');
  await setNum('Whiten teeth', 0);

  await setNum('Brighten eyes', 100);
  const eb = stats(base.eye), ea = stats(await again('eye'));
  ok(ea.std > eb.std * 1.1 || ea.mean > eb.mean + 4, `Brighten eyes adds sparkle to the eyes (contrast ${f1(eb.std)} → ${f1(ea.std)}, light ${f1(eb.mean)} → ${f1(ea.mean)})`);
  await setNum('Brighten eyes', 0);

  await setNum('Dark circles', 100);
  const ub = stats(base.underEye), ua = stats(await again('underEye'));
  ok(ua.mean > ub.mean + 3, `Dark circles lightens under the eyes (${f1(ub.mean)} → ${f1(ua.mean)})`);
  await setNum('Dark circles', 0);

  await setNum('Longer legs', 100);
  ok(change(await again('low'), base.low) > 4, `Longer legs stretches the lower part of the picture (change ${f1(change(await again('low'), base.low))})`);
  ok(change(await again('wall'), base.wall) < 2, 'and not the top');
  await setNum('Longer legs', 0);
  ok(change(await again('cheek'), base.cheek) < 1.5 && change(await again('eye'), base.eye) < 1.5, 'with every amount back at 0 the photo is as it was');

  // ---- looks ----
  await page.click('.retouch-looks[aria-label="Retouch looks"] button:has-text("Glow")');
  await wait(400);
  let c = (await P()).clips.find((x) => x.id === photo.id);
  ok(JSON.stringify(c.retouch) === JSON.stringify({ smooth: 60, even: 40, shine: 30, circles: 45, teeth: 40, eyes: 35 }), 'the Glow look sets its six amounts');
  ok((await page.locator('.retouch-looks[aria-label="Retouch looks"] button:has-text("Glow")').getAttribute('aria-pressed')) === 'true', 'and shows as on');
  ok(rough(await again('cheek')) < rough(base.cheek) * 0.85, `and smooths her skin (grain ${f1(rough(base.cheek))} → ${f1(rough(await again('cheek')))})`);
  await page.screenshot({ path: out + 'r2-glow.png', clip: await page.locator('.player-frame').boundingBox() });
  await setNum('Smooth skin', 61);
  ok((await page.locator('.retouch-looks[aria-label="Retouch looks"] button[aria-pressed="true"]').count()) === 0, 'changing one amount means no look is on');
  await page.click('.retouch-looks[aria-label="Retouch looks"] button:has-text("Sculpt")');
  await wait(400);
  ok(change(await again('contour'), base.contour) > 3, 'Sculpt reshapes the face');
  await page.screenshot({ path: out + 'r3-sculpt.png', clip: await page.locator('.player-frame').boundingBox() });
  await page.click('.retouch-looks[aria-label="Retouch looks"] button:has-text("None")');
  await wait(400);
  ok(!(await P()).clips.find((x) => x.id === photo.id).retouch && change(await again('contour'), base.contour) < 1.5, 'None takes the retouch off');
  await page.keyboard.press('Control+z');
  await wait(400);
  ok((await P()).clips.find((x) => x.id === photo.id).retouch?.slim === 40, 'one undo brings Sculpt back');

  // ---- apply to all ----
  await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
  await h.seek(0);
  await page.locator('button[aria-label="Add person to the timeline"]').evaluate((b) => b.click());
  await wait(600);
  const second = (await P()).clips.filter((x) => x.kind === 'image').find((x) => x.id !== photo.id);
  ok(!!second && !second.retouch, 'a second copy of the photo starts with no retouch');
  await select(photo.id);
  await page.click('.insp-body button:has-text("Apply to all")');
  await wait(400);
  c = (await P()).clips.find((x) => x.id === second.id);
  ok(c.retouch?.slim === 40 && c.retouch?.nose === 30, 'Apply to all gives it the same retouch');
  ok((await page.evaluate(() => window.__clipora.faces.get().phase)) === 'idle', 'the faces are not looked for again, since both clips use the same photo');
  await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), second.id);
  await page.keyboard.press('Delete');
  await wait(300);

  // ---- kept after a reload ----
  const pid = (await P()).id;
  await page.waitForTimeout(1500);
  await page.reload();
  await page.waitForSelector('.project-card', { timeout: 20000 });
  await page.locator('.project-card').first().click();
  await page.waitForFunction((id) => window.__clipora.editor.get().project.id === id, pid, { timeout: 20000 });
  await h.idle();
  await wait(1500);
  const kept = await page.evaluate((m) => window.__clipora.faceStats(m), photo.mediaId);
  ok(kept.withFaces === 1, 'after a reload the face is known without looking again');
  await select(photo.id);
  ok((await page.evaluate(() => window.__clipora.faces.get().phase)) === 'idle' && change(await again('contour'), base.contour) > 3, 'and the photo opens retouched');

  // ---- a video, and the export ----
  if (doExport) {
    const exportVideo = async () => {
      await page.click('button:has-text("Export")');
      await page.click('.modal .seg button:has-text("720p")');
      await page.click('.modal .btn.primary:has-text("Export")');
      await page.waitForSelector('.modal video.export-preview', { timeout: 300000 });
    };
    const grab = (t, list) => page.evaluate(async ({ t, list }) => {
      const v = document.querySelector('.modal video');
      if (!v.videoWidth) await new Promise((r) => v.addEventListener('loadeddata', r, { once: true }));
      v.currentTime = t;
      await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
      const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
      const g = c.getContext('2d');
      g.drawImage(v, 0, 0);
      window.__exportFrame = c.toDataURL('image/png');
      return list.map(([fx, fy]) => { const s = Math.floor(c.height * 0.03); return Array.from(g.getImageData(c.width * fx - s / 2, c.height * fy - s / 2, s, s).data); });
    }, { t, list });
    const vidAt = (pt) => [0.5 + (pt[0] - 0.5) * (9 / 16), pt[1]];

    // A plain video of the photo, made with the app's own export.
    await select(photo.id);
    await page.click('.retouch-looks[aria-label="Retouch looks"] button:has-text("None")');
    await wait(300);
    await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
    await exportVideo();
    const plain = await grab(1, [vidAt(pts.cheek), vidAt(pts.contour)]);
    const b64 = await page.evaluate(async () => {
      const v = document.querySelector('.modal video');
      const buf = new Uint8Array(await (await fetch(v.src)).arrayBuffer());
      let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    });
    await page.click('.modal button[aria-label="Close"]');
    const mp4 = Buffer.from(b64, 'base64');
    ok(mp4.length > 10000, `a ${(mp4.length / 1024).toFixed(0)} KB test video of the photo was made`);

    // The video back in, in place of the photo.
    await page.evaluate((id) => window.__clipora.editor.set({ selection: [id] }), photo.id);
    await page.keyboard.press('Delete');
    await wait(300);
    await h.seek(0);
    await (await h.importFile('portrait.mp4', 'video/mp4', mp4)).evaluate((b) => b.click());
    await wait(600);
    const vid = (await P()).clips.find((x) => x.kind === 'video');
    ok(!!vid, 'the video is on the timeline');
    await select(vid.id);
    ok(await page.locator('.insp-tab:has-text("Retouch")').count() === 1, 'video clips have the Retouch tab too');
    await h.seek(vid.start + 1);
    const vbase = await patch(pts.contour);
    const t1 = Date.now();
    await page.click('.retouch-looks[aria-label="Retouch looks"] button:has-text("Sculpt")');
    await page.waitForFunction(() => window.__clipora.faces.get().progress > 0.05, null, { timeout: 60000 });
    ok(await page.locator('[data-testid="face-progress"]').count() === 1, 'while a video is looked through, the tab shows how far it has got');
    await h.facesIdle();
    const vs = await page.evaluate((m) => window.__clipora.faceStats(m), vid.mediaId);
    const expect = Math.round(vid.duration * 10) + 1;
    ok(vs.frames >= expect - 1 && vs.withFaces >= vs.frames - 1, `faces found in ${vs.withFaces} of ${vs.frames} frames, ten a second (${((Date.now() - t1) / 1000).toFixed(1)} s)`);
    await h.seek(vid.start + 1);
    await wait(500);
    ok(change(await patch(pts.contour), vbase) > 3, 'the video is reshaped');
    await setNum('Smooth skin', 80);
    await page.evaluate(() => window.__clipora.editor.set({ selection: [] }));
    await exportVideo();
    const shaped = await grab(1, [vidAt(pts.cheek), vidAt(pts.contour)]);
    fs.writeFileSync(out + 'r4-export-frame.png', Buffer.from((await page.evaluate(() => window.__exportFrame)).split(',')[1], 'base64'));
    ok(rough(shaped[0]) < rough(plain[0]) * 0.85, `the export carries the smoothing (roughness ${f1(rough(plain[0]))} → ${f1(rough(shaped[0]))})`);
    ok(change(shaped[1], plain[1]) > 3, `and the reshaped face (change ${f1(change(shaped[1], plain[1]))})`);
    await page.click('.modal button[aria-label="Close"]');
  }
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await page.context().close();
}

// ======== where the face finder can't load (as on the private page) ========
{
  const { page, errs } = await openPage(true);
  const h = helpers(page);
  const photo = await h.newPhotoProject();
  await h.select(photo.id);
  const before = await h.patch(pts.cheek);
  await h.setNum('Bigger eyes', 50);
  await h.facesIdle();
  await page.waitForSelector('[data-testid="face-unavailable"]', { timeout: 30000 }).catch(() => {});
  ok(await page.locator('[data-testid="face-unavailable"]').count() === 1, 'without the face finder, the tab says which tools need it');
  ok(await page.locator('.insp-body input[aria-label="Slim face"]').isDisabled(), 'and the face shape amounts that are at 0 are turned off');
  await h.setNum('Smooth skin', 90);
  const after = await h.patch(pts.cheek);
  ok(rough(after) < rough(before) * 0.8, `Smooth skin still works on her skin (grain ${f1(rough(before))} → ${f1(rough(after))})`);
  await page.screenshot({ path: out + 'r5-no-finder.png' });
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await page.context().close();
}

await browser.close();
