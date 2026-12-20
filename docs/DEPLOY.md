# Deploying Clipora

Clipora is a browser app: the server only hands out files. Editing, effects, AI tools and export all run on the
visitor's own device, and their media never leaves it. So a deploy is a set of static files plus the AI model files,
behind any web server that can serve large files with the right types.

## What the server holds

| Path | What | Size |
|---|---|---|
| `/` and `/assets/` | the editor (built by `npm run build` into `apps/web/dist`) | about 60 MB |
| `/models/` | AI models for captions and lyrics, text to speech, smart cutout and vocal isolation | about 0.65 GB |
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

- `--build-arg MODELS=speech,tts,cutout,vocals` chooses which models go into the image (that is the default;
  `MODELS=none` leaves them all out, `MODELS=speech,tts,cutout,vocals,translate` adds every translation pair).
- `--build-arg PAIRS=en-es,es-en` adds just some translation pairs.
- `--build-arg VITE_MODELS_URL=https://models.example.com/` makes the editor load models from another address (a
  storage bucket or CDN filled with `npm run models -- --out DIR`), with `MODELS=none`.

The container answers `/healthz` for load balancers and uptime checks.

## Option 2: any web server or static host

```
npm ci
npm run build                        # apps/web/dist
npm run models -- --out apps/web/dist/models   # add --only ...,translate or --pairs ... for translation
```

Upload `apps/web/dist` as the site root and use the rules in `deploy/nginx.conf` (or the same ideas on another server):

- `.wasm` as `application/wasm`; `.onnx`, `.bin` and `.tflite` as `application/octet-stream`.
- `index.html` with `Cache-Control: no-cache`, so updates reach people on their next visit.
- `/assets/` cached for a year (the file names change with every build).
- `/models/` cached for a month.
- Any unknown path answered with `index.html`.

Some static hosts cap the size of one file (Cloudflare Pages: 25 MiB). One file of the editor is just over that: the
speech and cutout engine's `assets/ort-wasm-simd-threaded.asyncify-*.wasm` is about 25.6 MiB (checked 2026-12-20), so
it has to be served from somewhere else on such a host (a change Clipora still needs). Several model files are bigger
too (the largest is about 200 MB). On such a host, put the models in object storage instead (Cloudflare
R2, S3, Backblaze B2 and the like, with CORS allowing GET from the site) and build with
`VITE_MODELS_URL=https://your-bucket-address/`.

## Where to host it (compared 2026-12-20)

Prices are as each provider's own pages showed them on 2026-12-20, before tax; check again before signing up.

| Host | Monthly cost | What it gives | What it takes |
|---|---|---|---|
| Cloudflare Pages (free plan) | $0 | 25 MiB a file, 20,000 files, 500 builds a month, HTTPS, a free *.pages.dev address | the one 25.6 MiB file served from elsewhere; models from Hugging Face, or from R2 |
| Cloudflare R2 (for the models) | $0 within 10 GB-month stored, 1 million writes and 10 million reads; then $0.0185 a GB-month; no charge for downloads | holds the 0.65 GB of models and the big file | an R2 subscription added through checkout, even on the free amounts |
| Hetzner Cloud CX23 (EU) | €5.99 | 2 vCPU, 4 GB, 40 GB disk, 20 TB traffic | runs the Docker image; someone keeps the server updated; the page marked plans unavailable when checked |
| DigitalOcean Basic Droplet | $6.00 | 1 vCPU, 1 GiB, 25 GiB disk, 1,000 GiB transfer, then $0.01 a GiB | runs the Docker image; someone keeps the server updated |

Sources: developers.cloudflare.com/pages/platform/limits, developers.cloudflare.com/r2/pricing,
developers.cloudflare.com/r2/get-started, hetzner.com/cloud/cost-optimized, digitalocean.com/pricing/droplets,
docs.digitalocean.com/products/droplets/details/pricing.

## HTTPS and browser support

- Serve it over HTTPS (any reverse proxy or the host's own certificate). Camera and screen recording, the clipboard
  and installing Clipora as an app only work on HTTPS pages (or localhost).
- Export uses WebCodecs, which current Chrome, Edge and Opera have. Clipora's checks run in Chromium; Safari and
  Firefox haven't been checked yet.
- AI tools use WebGPU when the browser has it and WebAssembly otherwise.

## Installing as an app

Clipora ships a web app manifest and icons, so Chrome and Edge offer "Install Clipora" from the address bar, and
phones can add it to the home screen. That is the first step toward the desktop and mobile apps; those can later wrap
the same build (for example with Tauri or Electron on the desktop, Capacitor on mobile).

## Checking a deploy

```
curl -I https://SERVER/healthz                       # 200 ok (Docker image)
curl -I https://SERVER/manifest.webmanifest          # application/manifest+json
curl -I https://SERVER/models/Xenova/slimsam-77-uniform/config.json   # 200 if models were placed
```

## Licences to carry into Clipora's terms before a public launch

The text to speech model (Supertonic) is under OpenRAIL-M, whose list of banned uses has to appear in Clipora's terms.
The other models are MIT or Apache-2.0. NOTICE.md lists them.
