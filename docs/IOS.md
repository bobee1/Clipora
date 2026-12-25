# Clipora for iPhone and iPad (iPhone app)

The iPhone app is the same editor as the website, as an app on an iPhone or iPad, from files inside the app. It is
built with Capacitor from the `mobile/ios` folder since step 142, beside the Android app (`mobile/android`, see
docs/ANDROID.md). It needs iOS or iPadOS 16.4 or newer.

## What it does

- Opens from the home screen with Clipora's own icon and start screen, in the phone layout.
- Works with no connection: the editor and the engine the AI tools run on are inside the app. Each AI tool still
  downloads its model the first time it is used (from Hugging Face, or from your own storage set in
  Settings > AI models), and keeps it.
- Imports videos, photos and sounds with the iPhone's file and photo picker.
- Saves exports, pictures, captions and project files in the **Files** app under **On My iPhone > Clipora**
  (On My iPad on an iPad).
- **Share** on an export opens the share sheet, to send the file to another app, AirDrop or Photos.
- Records the camera and the microphone (iOS asks first). Recording the screen isn't offered: the app's web view
  can't do it.
- Web links open outside the app; the app stays on Clipora.

What's different from the website:

- The AI tools run on one processor core, as in the Android app.
- On the iPhone simulator, H.264 in its usual High profile form gave nothing back, so Clipora now tries each form of
  a codec briefly before using it and moves on to one that works (Baseline, or raw H.264 rewritten into the MP4).
  This is also on the website and the desktop apps, where it changes nothing when the first form works.

## Getting it onto an iPhone

GitHub Actions builds the app on a Mac and checks it on an iPhone simulator: **Actions > iPhone app**. It runs by
itself when the iPhone app's files change, and from **Run workflow**. Each run keeps
`Clipora-<version>-iphone-simulator.zip` for 30 days: an app for the iPhone simulator in Xcode, not for a phone.

The run also builds the app for real iPhones, unsigned, to show it compiles for them. A real iPhone or iPad only
runs apps signed by Apple, so putting Clipora on one needs an **Apple Developer Program** membership (a yearly
fee), which is AJ's to get. With it, the next steps would be:

1. Make the signing certificate and a provisioning profile for the app id `app.clipora.editor` in the Apple
   developer account.
2. Add them to the repository's secrets, so the workflow can sign the device build.
3. Send builds to **TestFlight** to install on your own phones, and later to the **App Store**.

## How it works

- `mobile/package.json` holds the app's version (0.5.0); the workflow passes it to Xcode with the build number
  made from it (500).
- `mobile/copy-web.mjs` copies the built editor into `mobile/www`; `npx cap sync ios` copies it into the Xcode
  project (`mobile/ios/App`, made by Capacitor and kept in the repo with Clipora's changes). Capacitor comes in
  through Swift Package Manager.
- `ClipFiles.swift` holds `ClipViewController` (Capacitor's view controller with Clipora's plugin) and
  `ClipFilesPlugin`, which takes files from the page in pieces (`begin`, `append`), then moves one into the app's
  Documents folder (`save`), which the Files app shows, or opens the share sheet (`share`). Files wait in the app's
  temporary folder until then, and are cleared when the app starts.
- The page finds the app through `window.Capacitor` (`apps/web/src/platform/nativeApp.ts`, shared with Android).
- `Info.plist` has the camera and microphone notes iOS shows when asking, and the two keys that show the app's
  Documents in the Files app.

## Checks

The workflow installs the test build on the newest iPhone simulator the Mac has and starts it with
`CLIPORA_SELFCHECK=1`. A test build then runs `tests/e2e/ios-selfcheck.js` in its own page (release builds have no
such code), which goes through the editor as a person would and writes what it finds to a log; `tests/e2e/ios-ci.sh`
reads the log and the files saved in the app's Documents. Pictures of the screen are kept with the run.

Building it yourself needs a Mac with Xcode 16 or newer:

```
npm ci && npm run build
cd mobile && npm ci && node copy-web.mjs && npx cap sync ios
open ios/App/App.xcodeproj
```
