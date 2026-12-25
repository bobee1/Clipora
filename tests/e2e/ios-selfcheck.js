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
  // what the page itself says, for notes when a step fails
  const said = [];
  for (const k of ['warn', 'error']) {
    const orig = console[k].bind(console);
    console[k] = (...a) => {
      said.push(`${k}: ${a.map((x) => (x instanceof Error ? x.message : typeof x === 'string' ? x : JSON.stringify(x))).join(' ').slice(0, 300)}`);
      orig(...a);
    };
  }
  const toasts = new Set();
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
      ok(location.href.startsWith('capacitor://localhost'), `the app opens Clipora from its own files (${location.href})`);
      ok(cap.getPlatform() === 'ios' && cap.isNativePlatform(), 'the page knows it is the iPhone app');
      ok(typeof VideoEncoder === 'function', 'the web view can make videos (WebCodecs)');
      ok(!navigator.serviceWorker?.controller, 'no service worker: the app has its files already');
      ok(!$('[data-testid="install-btn"]'), 'there is no Install app button');
      rep(`note: the AI tools run on ${crossOriginIsolated ? 'every core' : 'one core'} here (${navigator.hardwareConcurrency} cores)`);
    });
    // What the web view's video encoders give (a note for the record; the app picks among them).
    await step('the encoders', async () => {
      const tries = [
        ['avc1.42001f', { avc: { format: 'avc' } }],
        ['avc1.42001f', { avc: { format: 'annexb' } }],
        ['avc1.640028', { avc: { format: 'avc' } }],
        ['hvc1.1.6.L93.90', { hevc: { format: 'hevc' } }],
        ['vp09.00.10.08', {}],
        ['vp8', {}],
      ];
      for (const [codec, extra] of tries) {
        const config = { codec, width: 640, height: 360, bitrate: 1e6, framerate: 30, ...extra };
        let line = `${codec} ${JSON.stringify(extra)}: `;
        try {
          const sup = (await VideoEncoder.isConfigSupported(config)).supported;
          if (!sup) {
            rep(`note: encoder ${line}not supported`);
            continue;
          }
          let chunks = 0;
          let desc = null;
          let err = null;
          const enc = new VideoEncoder({ output: (c, m) => { chunks++; if (m?.decoderConfig) desc = m.decoderConfig.description ? m.decoderConfig.description.byteLength : 'none'; }, error: (e) => (err = e.message) });
          enc.configure(config);
          const cv = new OffscreenCanvas(640, 360);
          const x = cv.getContext('2d');
          for (let i = 0; i < 10; i++) {
            x.fillStyle = `hsl(${i * 30},70%,50%)`;
            x.fillRect(0, 0, 640, 360);
            const f = new VideoFrame(cv, { timestamp: i * 33333 });
            enc.encode(f, { keyFrame: i === 0 });
            f.close();
          }
          const r = await Promise.race([enc.flush().then(() => 'flushed', (e) => 'flush failed: ' + e.message), sleep(10000).then(() => 'flush timed out')]);
          try { enc.close(); } catch {}
          line += `${r}, ${chunks} chunks, description ${desc}${err ? ', error ' + err : ''}`;
        } catch (e) {
          line += 'threw ' + (e?.message || e);
        }
        rep('note: encoder ' + line);
      }
    });
    // 2. A sample project; Settings > App and Offline.
    await step('the sample project', async () => {
      click(byText('b', 'Open a sample project') || byText('button', 'Open a sample project'));
      const t0 = Date.now();
      await waitFor(() => {
        const t = window.__clipora?.editor.get().toast?.text;
        if (t) toasts.add(t);
        return window.__clipora?.editor.get().project.clips.length >= 5;
      }, 180000, 'the sample project').then(() => rep(`note: the sample project took ${((Date.now() - t0) / 1000).toFixed(0)} s`)).catch((e) => {
        rep(`note: the sample project: busy "${window.__clipora?.app.get().busy}", ${window.__clipora?.editor.get().project.clips.length} clips (${window.__clipora?.editor.get().project.clips.map((c) => c.kind).join(', ')}); it said: ${[...toasts].join(' | ') || 'nothing'}; ${said.slice(-6).join(' | ') || 'no warnings'}`);
        throw e;
      });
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
      let t = Date.now();
      click(byText('.modal .btn.primary', 'Export'));
      const stalled = () => /stopped responding/.test($('.modal')?.textContent || '');
      await waitFor(() => $('.export-files li') || stalled(), 600000, 'the export');
      for (const next of ['VP9', 'HEVC']) {
        if (!stalled()) break;
        rep(`note: ${/The .*? encoder stopped responding/.exec($('.modal').textContent)?.[0]}; exporting with ${next} instead`);
        click(byText('.modal .btn.primary', 'Try again'));
        await waitFor(() => $('.modal .export-grid'), 10000, 'the export settings');
        const b = byText('.modal .seg[aria-label="Codec"] button', next);
        if (!b || b.disabled) continue;
        b.click();
        await sleep(300);
        t = Date.now();
        click(byText('.modal .btn.primary', 'Export'));
        await waitFor(() => $('.export-files li') || stalled(), 600000, 'the export');
      }
      await waitFor(() => $('.export-files li'), 1000, 'the export');
      const secs = ((Date.now() - t) / 1000).toFixed(1);
      click(byText('.modal .btn', 'Save video'));
      const note = await waitFor(() => (/Saved .*\.mp4 in Files > On My (iPhone|iPad) > Clipora/.exec($('.modal')?.textContent || '') || [])[0], 120000, 'the note that it saved');
      rep(`note: export: ${($('.export-files')?.textContent || '').replace(/\s+/g, ' ').slice(0, 160)}; ${said.filter((x) => /encoder|codec/i.test(x)).slice(-3).join(' | ')}`);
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
      ok(location.href.startsWith('capacitor://localhost'), `a web link leaves the app on Clipora (${location.href})`);
    });
    ok(errs.length === 0, `no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
  } catch (e) {
    rep(`FAIL the check stopped: ${e?.message || e}`);
  } finally {
    rep('DONE');
  }
})();
