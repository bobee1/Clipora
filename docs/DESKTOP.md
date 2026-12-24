# Clipora for Windows and Mac (desktop apps)

The desktop app is the same editor as the website, in its own window, from files on the computer. It is built
with Electron from the `desktop/` folder: for Windows since step 134, for Mac since step 136.

## What it does

- Opens from the Start menu or a desktop shortcut (Windows), or from Applications or the Dock (Mac), in its own
  window, with no browser around it.
- Works with no connection: the editor and the engine the AI tools run on are part of the app. Each AI tool still
  downloads its model the first time it is used (from Hugging Face, or from your own storage set in
  Settings > AI models), and keeps it.
- Opens `.clipora` project files from File Explorer or Finder (double-click), and keeps one window: opening a second file hands
  it to the window already open.
- Saves exports and project files through the usual Save dialog.
- Records the camera, the microphone and the screen (the whole screen; on Windows it also asks for the computer's
  sound, which hasn't been tried on a Windows PC yet).
- Uses every processor core for the AI tools, as the website does.
- On Windows, updates itself (since step 135): soon after it opens, and every 4 hours, it looks for a newer release on GitHub
  and downloads it quietly. A bar then says the new version is ready, with **Restart to update** and **Later**;
  after Later it installs the next time Clipora closes. **Settings > App > Updates** shows where it stands and has
  **Check for updates**.
- On a Mac, has the usual menus (Clipora, File, Edit, View, Window, Help), so copy and paste work in text boxes
  while Clipora's own shortcuts still reach the editor, and asks before using the camera or microphone. It doesn't
  update itself yet (an app not signed by Apple can't replace itself), so Settings > App > Updates has Open Releases.
- Opens web links in your browser. The page inside gets no access to the computer beyond its version and the project
  files it is opened with.

## Getting the installers

GitHub Actions builds them (the workflow **Desktop apps**, `.github/workflows/desktop.yml`): the Windows installer on
a Windows machine and the Mac disk images on a Mac, each checked on its own system with the desktop checks below
before it is kept.

- **From a release (easiest):** the repository's **Releases** page. Each release has `Clipora-Setup-<version>.exe`
  for Windows, `Clipora-<version>-mac-arm64.dmg` for Macs with Apple chips (M1 and later) and
  `Clipora-<version>-mac-x64.dmg` for Intel Macs.
- **By hand:** **Actions > Desktop apps > Run workflow**. When the run finishes, its page has
  **Clipora-Setup-windows** and **Clipora-mac** under Artifacts (kept for 30 days).

Installed Windows copies read `latest.yml` from the newest release to find updates, so every release reaches them.

Runs, their artifacts and releases can be seen by whoever can see the repository: while it is public, anyone on
GitHub can download the installer. GitHub Actions is free for public repositories; on a private one it uses the
account's included minutes, and a Windows run counts twice its length.

## Publishing a new version

1. Raise `version` in `desktop/package.json` (for example 0.4.0 to 0.4.1) and push it.
2. Publish it, either way:
   - on GitHub: **Actions > Desktop apps > Run workflow**, tick **Publish a release**, then **Run workflow**. It
     builds and checks the Windows and Mac apps and publishes the release `v<version>` with both (the exact files
     that passed the checks). If one part fails, Re-run failed jobs on that run adds what's missing;
   - or push the matching tag: `git tag v0.3.1 && git push origin v0.3.1` (the workflow checks the tag matches).
3. Installed copies find it within a few hours, or straight away with Check for updates.

The updater reads the repository's releases without signing in, so it works while the repository is public. If the
repository is made private, installed copies can no longer see new versions; they would then need a separate public
place for releases.

## Installing on Windows

1. Open `Clipora-Setup-<version>.exe`.
2. The installer isn't code-signed yet, so Windows SmartScreen may say "Windows protected your PC". Choose
   **More info**, then **Run anyway**. (Signing needs a code-signing certificate, which is paid; it removes this
   warning.)
3. Pick where to install it. It installs for your own user, so it doesn't need an administrator. It adds a Start menu
   entry and a desktop shortcut, and makes `.clipora` files open in Clipora.

To remove it: Settings > Apps > Installed apps > Clipora > Uninstall. Projects stay in the app's data folder unless
you delete them in Clipora first.

## Installing on a Mac

1. Download the disk image for your Mac: `mac-arm64` for Apple chips (Apple menu > About This Mac shows "Apple M…"),
   `mac-x64` for Intel.
2. Open it and drag Clipora into Applications.
3. The first time, open Clipora from Applications. macOS says it can't check the app for harmful software, because
   it isn't signed by Apple. Choose **Done**, then open **System Settings > Privacy & Security**, scroll down to the
   note about Clipora and choose **Open Anyway**. (Apple's signing and notarising need a paid Apple Developer
   account; they remove this.)
4. To update, download the newer disk image from Releases and drag Clipora into Applications again, replacing it.
   Projects are kept.

## Building it yourself

On Windows, with Node.js 22:

```sh
npm ci
npm run build              # the editor, into apps/web/dist
cd desktop
npm ci
npm run dist:win           # copies the editor into desktop/app and makes release/Clipora-Setup-<version>.exe
```

On a Mac, the same with `npm run dist:mac`, which makes both disk images in `release/`.

`npm start` in `desktop/` opens the app without making an installer. On Linux or macOS the Windows installer needs
Wine; `npx electron-builder --dir` makes an unpacked app for that system instead.

## Checks

- `node --test serve.test.cjs` in `desktop/`: the app's file server answers only its own files.
- `node --test updates.test.cjs` in `desktop/`: the plain reasons a failed update check gives.
- `tests/e2e/desktopupdate.mjs`: the update steps, with GitHub stood in.
- `tests/e2e/desktopstart.mjs`: starts the app again and again, as a person does and as the checks do, and fails a
  start that takes over 20 seconds to reach the editor. Each start writes its stages to `CLIPORA_STARTUP_LOG` when
  that is set (main script, single-instance lock, ready, window, shown, page loaded).
- `tests/e2e/desktop.mjs`: opens the app (Electron, or a packaged app with `DESKTOP_EXE`), and checks the window,
  Settings, playing, export to a file, saving and opening `.clipora` files (at start and from a second launch), web
  links kept out of the window, opening with no connection, and with `MODEL=1` a real AI model.

## Not yet

- Code signing. Unsigned updates install the same way, but Windows SmartScreen may warn about each new installer.
- Copies installed from the 0.2.0 installer (step 134) have no updater: install 0.3.0 or later once, and later
  versions come by themselves.
- Apple signing and notarising for the Mac app, and Mac updates that install themselves (both need a paid Apple
  Developer account).
