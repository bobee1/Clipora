// Step 143 check: Clipora in a real browser that the test tool can't drive itself (Safari, through safaridriver;
// safari.mjs runs this file in the page). It goes through the editor as a person would and keeps the lines it finds
// in window.__check, which safari.mjs reads: the start screen, the sample project, Settings, Record, playing, an
// H.264 export and its download, a project file, and no page errors.
(async () => {
  window.__check = [];
  const rep = (line) => window.__check.push(String(line));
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
      ok(!window.Capacitor, 'it is the website, not an app');
      ok(typeof VideoEncoder === 'function', 'the web view can make videos (WebCodecs)');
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
      ok(!!st, `Settings opens (${(st.textContent || '').trim().slice(0, 80)})`);
      await closeModal();
    });
    // 3. Record shows what it can record here.
    await step('Record', async () => {
      const media = byText('.phone-tools button', 'Media');
      if (media) media.click();
      await sleep(500);
      click(await waitFor(() => byText('nav button', 'Record'), 10000, 'the Record tab'));
      await sleep(500);
      const s = [...document.querySelectorAll('.rec-sources button')].map((b) => b.textContent.trim());
      ok(s.includes('Camera'), `Record offers ${JSON.stringify(s)}`);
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
      const note = await waitFor(() => (/Saved [^.]*\.mp4\./.exec($('.modal')?.textContent || '') || [])[0], 120000, 'the note that it saved');
      rep(`note: export: ${($('.export-files')?.textContent || '').replace(/\s+/g, ' ').slice(0, 160)}; ${said.filter((x) => /encoder|codec/i.test(x)).slice(-3).join(' | ')}`);
      video = /Saved (.*\.mp4)/.exec(note)?.[1] || null;
      ok(!!video, `the export is saved as a download (${note}; exported in ${secs} s)`);
      rep(`saved: ${video}`);
    });
    await closeModal();
    // 6. Save the project as a .clipora file.
    await step('project file', async () => {
      window.__clipora.editor.set({ toast: null });
      click($('button[aria-label="Save project file"]'));
      const t = await waitFor(() => {
        const m = window.__clipora.editor.get().toast;
        const s = typeof m === 'string' ? m : m?.text || m?.message || '';
        return /\.clipora/.test(s) ? s : null;
      }, 240000, 'the note that the project was saved');
      ok(/Saved .*\.clipora/.test(t), `the project is saved as a .clipora file (${t})`);
      rep(`saved: ${/Saved (.*?\.clipora)/.exec(t)?.[1] || ''}`);
    });
    ok(errs.length === 0, `no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
  } catch (e) {
    rep(`FAIL the check stopped: ${e?.message || e}`);
  } finally {
    rep('DONE');
  }
})();
