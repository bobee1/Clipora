/* Clipora's service worker (step 122): keeps Clipora's own files on this device so it opens and edits offline.
 * The build fills in PLAN (see apps/web/offlineFiles.ts): the version and the app's and AI tools' files.
 * Only Clipora's own files are answered here; anything else (models from Hugging Face, the models folder, other
 * sites) goes to the network as if there were no service worker. */
const PLAN = self.__CLIPORA_PLAN__;
const PREFIX = 'clipora-app-';
const CACHE = PREFIX + PLAN.version;
const MARK = '__tools-saved__';
const scope = self.registration.scope;
const url = (p) => new URL(p, scope).href;
const APP = new Set(PLAN.app.map((f) => url(f.p)));
const TOOLS = new Set(PLAN.tools.map((f) => url(f.p)));
const INDEX = url('index.html');
const ROOT = scope;

/**
 * A response that can be kept and served again. Some hosts answer "/index.html" and "/legal/terms.html" by sending the
 * browser to the address without ".html"; a page can't be shown from a response that was redirected, so the copy
 * kept is a plain one with the same body and headers.
 */
const plain = (res) => (res.redirected ? new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers }) : res);

/** The copy kept by any version of Clipora, so files that didn't change aren't downloaded again. */
async function kept(href) {
  const names = (await caches.keys()).filter((n) => n.startsWith(PREFIX)).reverse();
  for (const n of names) {
    const r = await (await caches.open(n)).match(href);
    if (r) return r;
  }
  return null;
}

/** Keeps one file in this version's store; true when it is there. */
async function keep(cache, href, fresh) {
  if (await cache.match(href)) return true;
  if (!fresh) {
    const old = await kept(href);
    if (old) {
      await cache.put(href, plain(old));
      return true;
    }
  }
  try {
    const res = await fetch(href, { cache: fresh ? 'no-cache' : 'default' });
    if (!res.ok || res.type === 'opaque') return false;
    if (href !== INDEX && /text\/html/i.test(res.headers.get('content-type') || '') && !/\.html$/.test(href)) return false;
    await cache.put(href, plain(res));
    return true;
  } catch {
    return false;
  }
}

async function toolsWereSaved() {
  for (const n of (await caches.keys()).filter((k) => k.startsWith(PREFIX))) {
    if (await (await caches.open(n)).match(url(MARK))) return true;
  }
  return false;
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // The page and the files that aren't named by a hash are fetched fresh; hashed files are the same forever.
      const fresh = (h) => h === INDEX || !/\/assets\//.test(h);
      const app = [...APP];
      for (let i = 0; i < app.length; i += 6) await Promise.all(app.slice(i, i + 6).map((h) => keep(cache, h, fresh(h))));
      // AI tool files kept by an earlier version come along; if every one was saved, the changed ones are fetched.
      const all = await toolsWereSaved();
      for (const h of TOOLS) {
        const old = await kept(h);
        if (old) await cache.put(h, plain(old));
      }
      if (all) {
        await cache.put(url(MARK), new Response('1'));
        for (const h of TOOLS) await keep(cache, h, false);
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      // Keep this version and the one before it (a page still open on the old version may need its files).
      const names = (await caches.keys()).filter((n) => n.startsWith(PREFIX) && n !== CACHE);
      for (const n of names.slice(0, -1)) await caches.delete(n);
      await self.clients.claim();
      for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ type: 'clipora-offline', what: 'ready', version: PLAN.version });
    })(),
  );
});

/** A kept copy of a page, made plain if an earlier version kept it as a redirected response. */
async function keptPlain(cache, href) {
  const hit = (await cache.match(href)) || (await kept(href));
  return hit ? plain(hit) : null;
}

async function fromNetworkFirst(e, req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok && /text\/html/i.test(res.headers.get('content-type') || '')) e.waitUntil(cache.put(INDEX, plain(res.clone())).catch(() => {}));
    return res;
  } catch (err) {
    const copy = await keptPlain(cache, INDEX);
    if (copy) return copy;
    throw err;
  }
}

async function fromCacheFirst(e, req, href) {
  const cache = await caches.open(CACHE);
  const hit = (await cache.match(href)) || (await kept(href));
  if (hit) return hit;
  const res = await fetch(req);
  // Kept while the page reads it, so a big file isn't held back until it is stored.
  if (res.ok && res.type === 'basic' && !/text\/html/i.test(res.headers.get('content-type') || '')) e.waitUntil(cache.put(href, plain(res.clone())).catch(() => {}));
  return res;
}

async function fromCacheThenRefresh(e, req, href) {
  const cache = await caches.open(CACHE);
  const hit = await keptPlain(cache, href);
  const fresh = fetch(req)
    .then((res) => {
      if (res.ok && res.type === 'basic') e.waitUntil(cache.put(href, plain(res.clone())).catch(() => {}));
      return res;
    })
    .catch(() => null);
  e.waitUntil(fresh);
  if (hit) return hit;
  const res = await fresh;
  if (res) return res;
  throw new Error('offline');
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin || !req.url.startsWith(scope)) return;
  const href = u.origin + u.pathname;
  if (req.mode === 'navigate') {
    if (href === ROOT || href === INDEX) e.respondWith(fromNetworkFirst(e, req));
    else if (APP.has(href)) e.respondWith(fromCacheThenRefresh(e, req, href));
    return;
  }
  if (href.startsWith(scope + 'assets/')) e.respondWith(fromCacheFirst(e, req, href));
  else if (APP.has(href) && href !== INDEX) e.respondWith(fromCacheThenRefresh(e, req, href));
});

async function counts() {
  const cache = await caches.open(CACHE);
  let appHave = 0;
  for (const h of APP) if (await cache.match(h)) appHave++;
  let toolsHave = 0;
  let toolsHaveBytes = 0;
  for (const f of PLAN.tools) {
    if (await cache.match(url(f.p))) {
      toolsHave++;
      toolsHaveBytes += f.s;
    }
  }
  return {
    version: PLAN.version,
    appHave,
    appTotal: APP.size,
    toolsHave,
    toolsTotal: PLAN.tools.length,
    toolsBytes: PLAN.toolsBytes,
    toolsHaveBytes,
    toolsSaved: !!(await cache.match(url(MARK))),
  };
}

self.addEventListener('message', (e) => {
  const port = e.ports && e.ports[0];
  const say = (m) => (port ? port.postMessage(m) : e.source && e.source.postMessage(m));
  const type = e.data && e.data.type;
  const job = (async () => {
    try {
      if (type === 'counts') return say({ type: 'counts', counts: await counts() });
      if (type === 'save-app') {
        const cache = await caches.open(CACHE);
        for (const h of APP) await keep(cache, h, false);
        return say({ type: 'counts', counts: await counts() });
      }
      if (type === 'save-tools') {
        const cache = await caches.open(CACHE);
        await cache.put(url(MARK), new Response('1'));
        let done = 0;
        let failed = 0;
        for (const f of PLAN.tools) {
          if (!(await keep(cache, url(f.p), false))) failed++;
          done += f.s;
          say({ type: 'progress', done, total: PLAN.toolsBytes });
        }
        return say({ type: 'counts', counts: await counts(), failed });
      }
      if (type === 'forget-tools') {
        for (const n of (await caches.keys()).filter((k) => k.startsWith(PREFIX))) {
          const c = await caches.open(n);
          await c.delete(url(MARK));
          for (const h of TOOLS) await c.delete(h);
        }
        return say({ type: 'counts', counts: await counts() });
      }
    } catch (err) {
      say({ type: 'error', message: String((err && err.message) || err) });
    }
  })();
  if (e.waitUntil) e.waitUntil(job);
});
