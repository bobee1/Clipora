// Step 142 check: Clipora for iPhone and iPad (Capacitor, mobile/ios), run inside the app on an iPhone simulator.
// A test build started with CLIPORA_SELFCHECK=1 runs this file in its page once it has loaded (tests/e2e/ios-ci.sh
// copies it into the app's Library folder) and writes each line it reports to Library/selfcheck.log; ios-ci.sh then
// reads the log and the files saved in the app's Documents folder. It checks: the app opens the editor from its own
// files; Settings says it's the iPhone app with its version and that it works offline; there's no Install app
// button; Record offers the camera only; the sample plays; an export is saved to the Files app's Clipora folder;
// Share opens the share sheet; a project is saved as a .clipora file; a web link doesn't take the app away.
(async () => {
  const cap = window.Capacitor;
  const rep = (line) => cap.nativePromise('ClipFiles', 'report', { line: String(line) }).catch(() => {});
  const ok = (cond, msg) => rep((cond ? 'PASS ' : 'FAIL ') + msg);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const errs = [];
  window.addEventListener('error', (e) => errs.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => errs.push(String(e.reason?.message || e.reason)));
  const waitFor = async (fn, ms = 30000, what = 'it') => {
    const t = Date.now();
    for (;;) {
      let v;
      try {
        v = fn();
      } catch {
        v = null;
      }
      if (v) return v;
      if (Date.now() - t > ms) throw new Error(`waited ${Math.round(ms / 1000)} s for ${what}`);
      await sleep(250);
    }
  };
  const $ = (s) => document.querySelector(s);
  const byText = (sel, text) => [...document.querySelectorAll(sel)].find((e) => (e.textContent || '').includes(text));
  const click = (el) => {
    if (!el) throw new Error('nothing to tap');
    el.scrollIntoView?.({ block: 'center' });
    el.click();
  };
  const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const closeModal = async () => {
    escape();
    await sleep(300);
    const c = document.querySelector('.modal [aria-label="Close"]') || byText('.modal button', 'Close');
    if (c) c.click();
    await sleep(300);
  };
  const step = async (name, fn) => {
    try {
      await fn();
    } catch (e) {
      rep(`FAIL ${name}: ${e?.message || e}`);
    }
  };
  try {
    rep('note: ' + navigator.userAgent);
    // 1. It opens the editor from the app's own files.
    await step('the start screen', async () => {
      await waitFor(() => (document.body.textContent || '').includes('Create a new video'), 90000, 'the start screen');
      ok(location.href.startsWith('capacitor://localhost/'), `the app opens Clipora from its own files (${location.href})`);
      ok(cap.getPlatform() === 'ios' && cap.isNativePlatform(), 'the page knows it is the iPhone app');
      ok(typeof VideoEncoder === 'function', 'the web view can make videos (WebCodecs)');
      ok(!navigator.serviceWorker?.controller, 'no service worker: the app has its files already');
      ok(!$('[data-testid="install-btn"]'), 'there is no Install app button');
      rep(`note: the AI tools run on ${crossOriginIsolated ? 'every core' : 'one core'} here (${navigator.hardwareConcurrency} cores)`);
    });
    // 2. A sample project; Settings > App and Offline.
    await step('the sample project', async () => {
      click(byText('b', 'Open a sample project') || byText('button', 'Open a sample project'));
      await waitFor(() => window.__clipora?.editor.get().project.clips.length >= 5, 120000, 'the sample project');
      await waitFor(() => !window.__clipora.app.get().busy && $('.editor'), 120000, 'the editor');
      await sleep(1000);
    });
    await step('Settings', async () => {
      click($('[aria-label="Settings"]'));
      const st = await waitFor(() => $('[data-testid="install-state"]'), 15000, 'Settings > App');
      const t = st.textContent || '';
      const v = (await cap.nativePromise('ClipFiles', 'info')).version;
      ok(/(iPhone|iPad) app, version \d+\.\d+\.\d+/.test(t) && t.includes(`version ${v}`) && /Files > On My (iPhone|iPad) > Clipora/.test(t), `Settings > App says it's the iPhone app with its version (${t.trim()})`);
      const u = $('[data-testid="update-line"]')?.textContent || '';
      ok(/test build/.test(u), `and that this is a test build (${u.trim().slice(0, 60)}...)`);
      ok(($('[data-testid="offline-ready"]')?.textContent || '').trim() === 'Ready', 'Settings > Offline says it opens without internet');
      await closeModal();
    });
    // 3. Record offers the camera only (the web view can't record the screen).
    await step('Record', async () => {
      const media = byText('.phone-tools button', 'Media');
      if (media) media.click();
      await sleep(500);
      click(await waitFor(() => byText('nav button', 'Record'), 10000, 'the Record tab'));
      await sleep(500);
      const s = [...document.querySelectorAll('.rec-sources button')].map((b) => b.textContent.trim());
      ok(s.length === 1 && s[0] === 'Camera', `Record offers the camera only (${JSON.stringify(s)})`);
    });
    // 4. Play, then export and save to the Files app.
    await step('playing', async () => {
      const t0 = window.__clipora.getPlayhead();
      click($('[aria-label="Play"]'));
      await sleep(2500);
      $('[aria-label="Pause"]')?.click();
      const t1 = window.__clipora.getPlayhead();
      ok(t1 > t0 + 0.5, `the sample plays (${t0.toFixed(2)} s to ${t1.toFixed(2)} s)`);
    });
    let video = null;
    await step('export', async () => {
      window.__clipora.editor.set({ toast: null });
      click($('.topbar .btn.primary'));
      await waitFor(() => $('.modal .export-grid'), 20000, 'the export dialog');
      await sleep(800);
      byText('.modal .seg[aria-label="Codec"] button', 'H.264')?.click();
      byText('.modal .seg[aria-label="Resolution"] button', '480p')?.click();
      await sleep(300);
      const t = Date.now();
      click(byText('.modal .btn.primary', 'Export'));
      await waitFor(() => $('.export-files li'), 600000, 'the export');
      const secs = ((Date.now() - t) / 1000).toFixed(1);
      click(byText('.modal .btn', 'Save video'));
      const note = await waitFor(() => (/Saved .*\.mp4 in Files > On My (iPhone|iPad) > Clipora/.exec($('.modal')?.textContent || '') || [])[0], 120000, 'the note that it saved');
      video = /Saved (.*\.mp4)/.exec(note)?.[1] || null;
      ok(!!video, `the export is saved, and the dialog says where (${note}; exported in ${secs} s)`);
      rep(`saved: ${video}`);
    });
    // 5. Share opens the share sheet.
    await step('share', async () => {
      const b = byText('.modal button', 'Share video');
      ok(!!b, 'the export offers Share video');
      if (!b) return;
      b.click();
      let shown = '';
      for (let i = 0; i < 40 && !/ActivityViewController/.test(shown); i++) {
        await sleep(500);
        shown = (await cap.nativePromise('ClipFiles', 'presented')).name;
      }
      ok(/ActivityViewController/.test(shown), `the share sheet opens (${shown || 'nothing'})`);
      await cap.nativePromise('ClipFiles', 'dismissPresented');
      await sleep(800);
      await closeModal();
    });
    // 6. Save the project as a .clipora file.
    await step('project file', async () => {
      window.__clipora.editor.set({ toast: null });
      click($('button[aria-label="Save project file"]'));
      const t = await waitFor(() => {
        const m = window.__clipora.editor.get().toast;
        const s = typeof m === 'string' ? m : m?.text || m?.message || '';
        return /\.clipora/.test(s) ? s : null;
      }, 240000, 'the note that the project was saved');
      ok(/Saved .*\.clipora .*in Files > On My (iPhone|iPad) > Clipora/.test(t), `the project is saved as a .clipora file (${t})`);
      rep(`saved: ${/Saved (.*?\.clipora)/.exec(t)?.[1] || ''}`);
    });
    // 7. A web link doesn't take the app away from Clipora.
    await step('web link', async () => {
      window.open('https://example.com/', '_blank');
      await sleep(2500);
      ok(location.href.startsWith('capacitor://localhost/'), `a web link leaves the app on Clipora (${location.href})`);
    });
    ok(errs.length === 0, `no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
  } catch (e) {
    rep(`FAIL the check stopped: ${e?.message || e}`);
  } finally {
    rep('DONE');
  }
})();
