# Clipora for Android (Android app)

The Android app is the same editor as the website, as an app on an Android phone or tablet, from files inside the
app. It is built with Capacitor from the `mobile/` folder since step 140. It needs Android 10 or newer, with
Android System WebView 110 or newer (it says so if the WebView is older).

## What it does

- Opens from the home screen or the app drawer, with Clipora's own icon and start screen, in the phone layout.
- Works with no connection: the editor and the engine the AI tools run on are inside the app. Each AI tool still
  downloads its model the first time it is used (from Hugging Face, or from your own storage set in
  Settings > AI models), and keeps it.
- Imports videos, photos and sounds with Android's file picker.
- Saves exports, pictures, captions and project files to **Downloads > Clipora**, which the Files app shows.
- **Share** on an export opens Android's share sheet, to send the file to another app.
- Records the camera and the microphone (Android asks first). Recording the screen isn't offered: Android's WebView
  can't do it.
- Opens web links in the phone's browser; the app stays on Clipora.

What's different from the website and the desktop apps:

- The AI tools run on one processor core. The app sends the same headers as the website, but Android's WebView
  (version 113 was checked) doesn't isolate the page, which the tools need to use every core. They work, more slowly.
- It doesn't update itself. New versions will be on the Releases page.
- `.clipora` files open from the projects screen (Open project file), not by tapping them in the Files app yet.

## Getting the app

GitHub Actions builds the app and checks it on an Android emulator: **Actions > Android app**. It runs by itself
when the Android app's files change, and from **Run workflow**. Each run keeps the app file
`Clipora-<version>-android-test.apk` as its artifact for 30 days (download the run's **Clipora-android** artifact
and unzip it).

This is a test build: it is signed with a key made fresh for each build, not a fixed release key. So a newer test
build installs only after removing the older one, and removing the app removes the projects kept in it. Save
projects you want to keep as `.clipora` files first (they stay in Downloads > Clipora). A fixed release key, kept
as a GitHub secret, will let new versions install over old ones.

## Installing on a phone

1. Copy the `.apk` file to the phone, or download it there.
2. Open it from the Files app or the browser's downloads. Android asks to allow installing apps from that app
   (Files or the browser) the first time; allow it, go back and tap **Install**.
3. Google Play Protect may say the app is unknown, because it isn't from the Play Store. Choose **Install anyway**.

## How it works

- `mobile/package.json` holds the app's version (0.5.0); the Android version code is made from it (500).
- `mobile/copy-web.mjs` copies the built editor (`apps/web/dist`) into `mobile/www`; `npm run sync` then copies it
  into the Android project (`mobile/android`, made by Capacitor and kept in the repo with Clipora's changes).
- `MainActivity` adds two things to Capacitor's activity: `IsolatedWebViewClient`, which adds the website's
  isolation headers to the app's own files, and `ClipFilesPlugin`, which takes files from the page in pieces
  (`begin`, `append`) and saves them to Downloads > Clipora (`save`) or opens the share sheet (`share`). Files wait
  in the app's cache until then, and are cleared when the app starts.
- The page finds the app through `window.Capacitor` (`apps/web/src/platform/android.ts`); in a browser there is none,
  and everything works as before.
- Permissions: the internet, and the camera and microphone for recording.

## Building it yourself

With Node 22, JDK 21 and the Android SDK:

```
npm ci && npm run build
cd mobile && npm ci && npm run sync
cd android && ./gradlew assembleDebug
```

The app is at `mobile/android/app/build/outputs/apk/debug/app-debug.apk`.

## Checks

`tests/e2e/android.mjs` checks the app: with `ANDROID=1` on a phone or emulator found by adb (GitHub runs it on
Android 14 through `tests/e2e/android-ci.sh`), otherwise the page's side in Chromium with a stand-in for the app.
