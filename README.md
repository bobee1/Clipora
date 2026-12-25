# Clipora

A browser video editor with a pro layout: media and effects panels on the left, the player in the middle, clip settings on the right and a multi-track timeline below. Everything runs on your device; nothing is uploaded.

The plan, feature by feature, is in [docs/ROADMAP.md](docs/ROADMAP.md).

## What works now (foundation)

- Projects that save themselves in the browser (IndexedDB), with a home screen to open, copy and delete them.
- Import video, photos and audio by button or drag and drop; film-strip and waveform previews.
- Timeline with a magnetic main track, overlay tracks and audio tracks; drag, trim, split, duplicate, delete, snapping, zoom, lock, hide and mute.
- Undo and redo for every edit.
- Text with 12 bundled fonts, outline, shadow and background box; 12 text presets.
- Position, scale, rotation and opacity; volume, fades and speed.
- Canvas shapes from 16:9 to 9:16, blurred or coloured background.
- MP4 export at 720p to 4K, 24 to 60 fps, with WebCodecs (needs a recent Chrome or Edge).

## Deploy

Clipora is a static web app: any server or host that serves files over HTTPS can run it. The full guide is in [docs/DEPLOY.md](docs/DEPLOY.md).

```
docker build -f deploy/Dockerfile -t clipora .   # app + AI models, served by nginx on port 8080
docker run -p 8080:8080 clipora
```

Without Docker: `npm run build`, then `npm run models` to put the AI model files (about 1.3 GB) in `apps/web/dist/models`, and serve `apps/web/dist` with the rules in `deploy/nginx.conf`. When the models folder is missing, the AI tools fetch their files from Hugging Face instead, or from your own storage ([docs/MODELS.md](docs/MODELS.md)).

## Desktop app

`desktop/` makes Clipora a Windows and Mac app (Electron). GitHub Actions builds and checks them (Actions > Desktop apps), and releases carry the installers. See [docs/DESKTOP.md](docs/DESKTOP.md).

## Android app

`mobile/` makes Clipora an Android app (Capacitor). GitHub Actions builds it and checks it on an Android emulator (Actions > Android app). See [docs/ANDROID.md](docs/ANDROID.md).

## iPhone app

`mobile/ios` makes Clipora an iPhone and iPad app (Capacitor). GitHub Actions builds it on a Mac and checks it on an iPhone simulator (Actions > iPhone app); a real iPhone needs it signed with an Apple Developer account. See [docs/IOS.md](docs/IOS.md).

## Layout

```
packages/core   project model, timeline rules and keyframes (pure TypeScript, unit tested)
apps/web        the editor (React + Vite)
desktop         the Windows and Mac desktop apps (Electron), around the built editor
mobile          the Android and iPhone apps (Capacitor), around the built editor
tests/e2e       browser smoke test
v1/             the first single-file prototype
docs/           roadmap and design notes
```

## Develop

```
npm install
npm run dev        # editor at http://localhost:5173
npm test           # unit tests for packages/core
npm run build      # production build in apps/web/dist
```

The browser test runs against a served build: `node tests/e2e/smoke.mjs http://localhost:8767/` with Playwright and a Chromium on the machine.
