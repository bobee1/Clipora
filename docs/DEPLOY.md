# Deploying Clipora

Clipora is a browser app: the server only hands out files. Editing, effects, AI tools and export all run on the
visitor's own device, and their media never leaves it. So a deploy is a set of static files plus the AI model files,
behind any web server that can serve large files with the right types.

## What the server holds

| Path | What | Size |
|---|---|---|
| `/` and `/assets/` | the editor (built by `npm run build` into `apps/web/dist`) | about 60 MB |
| `/models/` | AI models for captions and lyrics, text to speech and dubbing, smart cutout, vocal isolation, 3D zoom and AI remove | about 1.33 GB |
| `/models/Xenova/m2m100_418M` and `opus-mt-en-ROMANCE` | dubbing into Japanese, Korean and ten more; captions between any two languages (optional, `--only ...,m2m`) | about 0.73 GB |
| `/models/Xenova/opus-mt-*` | caption translation, one model per language pair (optional) | about 0.11 GB a pair, 7 GB for all 62 |

Models that aren't on the server are loaded from Hugging Face by the visitor's browser instead, so nothing breaks if
some are left out; it is just slower the first time and depends on Hugging Face being reachable. Each browser keeps a
copy of a model after first using it.

Background removal, face retouch and every other tool work with no models folder: their small models are part of
the build.

## Option 1: Docker (one container with nginx)

```
docker build -f deploy/Dockerfile -t clipora .
docker run -d --restart unless-stopped -p 8080:8080 --name clipora clipora
```

Then open `http://SERVER:8080/`. Build options:

- `--build-arg MODELS=speech,tts,cutout,vocals,depth,erase` chooses which models go into the image (that is the default;
  `MODELS=none` leaves them all out, `MODELS=speech,tts,cutout,vocals,depth,erase,translate` adds every translation pair).
- `--build-arg PAIRS=en-es,es-en` adds just some translation pairs.
- `--build-arg VITE_MODELS_URL=https://models.example.com/` makes the editor load models from another address (a
  storage bucket or CDN filled with `npm run models -- --out DIR`), with `MODELS=none`.

The container answers `/healthz` for load balancers and uptime checks.

- `--build-arg CLIPORA_BUILD="$(git rev-parse --short HEAD) $(date -u +%F)"` stamps the build shown on the crash
  screen and in Settings (the image has no `.git`, so without it the stamp reads `dev`).

Checked 2026-12-20 (step 101): the image builds (its unit tests pass during the build), and the container answers
`/healthz`, serves the split AI engine parts as `application/wasm`, sends unknown paths to the editor and passes the
smoke, first-load, legal-pages and real-speech caption checks.

## Option 2: any web server or static host

```
npm ci
npm run build                        # apps/web/dist
npm run models -- --out apps/web/dist/models   # add --only ...,translate or --pairs ... for translation
```

Upload `apps/web/dist` as the site root and use the rules in `deploy/nginx.conf` (or the same ideas on another server):

- `.wasm` as `application/wasm`; `.onnx`, `.bin` and `.tflite` as `application/octet-stream`.
- `index.html` and `sw.js` with `Cache-Control: no-cache`, so updates reach people on their next visit.
- `/assets/` cached for a year (the file names change with every build).
- `/models/` cached for a month.
- Any unknown path answered with `index.html`.
- `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless` on the page and its
  scripts (since step 105). They make the page "cross-origin isolated", which lets the AI tools run on several
  processor cores (about twice as fast on a 4-core laptop, more with more cores). `credentialless` still lets the
  page fetch the models from Hugging Face. Browsers that don't support it (Safari for now) run the tools on one core.

Some static hosts cap the size of one file (Cloudflare Pages and Workers: 25 MiB). The build keeps every file under
that: ONNX Runtime's engine for the AI tools is about 25.6 MiB, so the build splits it into
`assets/ort-wasm-simd-threaded.asyncify-*.part0.wasm` and `.part1.wasm`, and the AI tools fetch both and join them
(since step 95). Several model files are bigger too (the largest is 328 MB), so on such a host leave the models
out (they then load from Hugging Face) or put them in object storage (Cloudflare R2, S3, Backblaze B2 and the like,
with CORS allowing GET from the site) and build with `VITE_MODELS_URL=https://your-bucket-address/`. docs/MODELS.md
has the R2 steps. Since step 133 a person can also set a storage address for their own browser in Settings > AI models.

## Option 3: Cloudflare Pages or Cloudflare Workers (free plans)

Both serve the same build with no server code. The build carries a `_headers` file with the caching rules and the
cross-origin isolation headers above, and
both hosts send any unknown path to `index.html` (Pages by default, Workers through `wrangler.jsonc`).

### Step by step: Cloudflare Pages from the GitHub repo

Menu names as Cloudflare's own guide gave them on 2026-12-20 (developers.cloudflare.com/pages/get-started/git-integration).

1. Sign in at dash.cloudflare.com and open **Workers & Pages**.
2. Select **Create application**, then at the bottom **Get started** (or **Continue to Pages**), then **Import an
   existing Git repository**.
3. Select **GitHub**. If asked, allow Cloudflare's GitHub app to see the `bobee1/Clipora` repository (it is private,
   which Pages supports; you can give it just this one repository).
4. Pick `bobee1/Clipora` and select **Begin setup**.
5. On **Set up builds and deployments**, fill in:

| Setting | Value |
|---|---|
| Project name | `clipora` (this becomes `clipora.pages.dev`; pick another if it is taken) |
| Production branch | `main` |
| Framework preset | None |
| Build command | `npm ci && npm run build` |
| Build output directory | `apps/web/dist` |
| Root directory (advanced) | leave empty |
| Environment variable | `NODE_VERSION` = `22` |
| Environment variable (optional) | `VITE_MODELS_URL` = the R2 bucket's public address, only if the models are put there (docs/MODELS.md) |

6. Select **Save and Deploy** and wait for the build to finish (about a minute). Every later push to `main` deploys
   again by itself.
7. Open the `https://clipora.pages.dev` address Cloudflare shows and check it (next section).

### Checking the live site

1. The projects screen opens, with Terms of use, Privacy and Licences at the bottom and the build (commit and date).
2. **Open a sample project**: the editor opens, the sample plays, and **Export** makes an MP4 that plays.
3. Import a video of your own, cut it, add a text, and export again.
4. Select a text clip, open **Text to speech** and make speech: the first time, the voice model downloads from Hugging
   Face (about 260 MB), so it takes a while; after that it is quick.
5. Reload the page: the project is still there.
6. Use Chrome or Edge. Safari and Firefox haven't been checked. Windows smaller than 900 by 560, phones included, get
   the phone layout (step 128).

The terms and privacy pages are drafts with highlighted gaps (operator name, web address, contact email, governing
law). Fill them in and approve the wording before telling people about the site.

Or upload a build made elsewhere: `npm run build`, then `npx wrangler pages deploy apps/web/dist --project-name clipora`.

Cloudflare Workers: `npm run build`, then `npx wrangler deploy` from the repo root, which reads `wrangler.jsonc`
(static files only; Cloudflare doesn't charge for requests to them).

Either way the editor gets a free `*.pages.dev` or `*.workers.dev` address with HTTPS, and a domain can be added in
Cloudflare later. Checked 2026-12-20: `wrangler deploy --dry-run` accepts the build (60 files, largest 20 MiB) and
refuses a 25.6 MiB file. `tests/e2e/hostready.mjs` checks the size limits, the `_headers` rules and that the two parts
join back into ONNX Runtime's own file byte for byte.

## Where to host it (compared 2026-12-20)

Prices are as each provider's own pages showed them on 2026-12-20, before tax; check again before signing up.

| Host | Monthly cost | What it gives | What it takes |
|---|---|---|---|
| Cloudflare Pages (free plan) | $0 | 25 MiB a file, 20,000 files, 500 builds a month, HTTPS, a free *.pages.dev address | nothing more since step 95 (the build splits its one big file); models from Hugging Face, or from R2 |
| Cloudflare Workers (free plan) | $0 | 25 MiB a file, 20,000 files, requests to static files free and unlimited, a free *.workers.dev address | the same build, with `wrangler.jsonc` |
| Cloudflare R2 (for the models) | $0 within 10 GB-month stored, 1 million writes and 10 million reads; then $0.0185 a GB-month; no charge for downloads | holds the 1.33 GB of models, 2.07 GB with the translation models that cover every language | an R2 subscription added through checkout, even on the free amounts |
| Hetzner Cloud CX23 (EU) | €5.99 | 2 vCPU, 4 GB, 40 GB disk, 20 TB traffic | runs the Docker image; someone keeps the server updated; the page marked plans unavailable when checked |
| DigitalOcean Basic Droplet | $6.00 | 1 vCPU, 1 GiB, 25 GiB disk, 1,000 GiB transfer, then $0.01 a GiB | runs the Docker image; someone keeps the server updated |

Sources: developers.cloudflare.com/pages/platform/limits, developers.cloudflare.com/workers/platform/limits,
developers.cloudflare.com/workers/static-assets/billing-and-limitations, developers.cloudflare.com/r2/pricing,
developers.cloudflare.com/r2/get-started, hetzner.com/cloud/cost-optimized, digitalocean.com/pricing/droplets,
docs.digitalocean.com/products/droplets/details/pricing.

## HTTPS and browser support

- Serve it over HTTPS (any reverse proxy or the host's own certificate). Camera and screen recording, the clipboard
  and installing Clipora as an app only work on HTTPS pages (or localhost).
- Export uses WebCodecs, which current Chrome, Edge and Opera have. Clipora's checks run in Chromium; Safari and
  Firefox haven't been checked yet.
- AI tools use WebGPU when the browser has it and WebAssembly otherwise.

## Working offline

Since step 122 the build carries `sw.js`, a service worker that keeps Clipora's own files (about 3.5 MB) on each
device at the first visit, so Clipora opens, edits, saves and exports with no connection afterwards. The AI tools'
engines (about 78 MB) are kept when a tool first needs them, or all at once from Settings > Offline > Save AI tools;
models a tool downloads are kept by the tool after first use. The page itself is fetched fresh whenever there is a
connection, so a new deploy reaches people on their next visit; each device keeps the files of the version before too,
for a page still open on it. The service worker only starts over HTTPS (or on localhost), and not when Clipora is
shown inside another page. It answers only for Clipora's own files; the models folder and other sites are not
touched.

## Installing as an app

Clipora ships a web app manifest and icons, and its projects screen has an Install app button (step 130): in Chrome,
Edge, Samsung Internet and Opera it shows the browser's own install prompt; in Safari (iPhone, iPad, Mac) and Firefox
on Android it shows the steps for that browser. The installed app opens in its own window, works offline, has
shortcuts for a new Shorts video, a new YouTube video and the sample project, and (Chrome and Edge on a computer)
opens .clipora project files from the file manager. Installing needs Clipora's own https address; inside another page
no button shows. That is the first step toward the desktop and mobile apps; those can later wrap the same build (for
example with Tauri or Electron on the desktop, Capacitor on mobile).

## Checking a deploy

```
curl -I https://SERVER/healthz                       # 200 ok (Docker image)
curl -I https://SERVER/manifest.webmanifest          # application/manifest+json
curl -I https://SERVER/models/Xenova/slimsam-77-uniform/config.json   # 200 if models were placed
```

## Licences to carry into Clipora's terms before a public launch

The text to speech model (Supertonic) is under OpenRAIL-M, whose list of banned uses has to appear in Clipora's terms.
The other models are MIT or Apache-2.0. NOTICE.md lists them.
