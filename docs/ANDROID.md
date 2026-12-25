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
- It doesn't update itself. New versions will be on the Releases page, and install over the old one once the app
  is signed with Clipora's release key (below).
- `.clipora` files open from the projects screen (Open project file), not by tapping them in the Files app yet.

## Getting the app

GitHub Actions builds the app and checks it on an Android emulator: **Actions > Android app**. It runs by itself
when the Android app's files change, and from **Run workflow**. Each run keeps its apps as artifacts for 30 days
(download one and unzip it):

- **Clipora-android**: `Clipora-<version>-android.apk`, the release build, signed with Clipora's release key. Only
  runs that have the key make it. A newer release build installs over an older one and keeps its projects.
- **Clipora-android-test**: `Clipora-<version>-android-test.apk`, the test build the checks use. It is signed with
  a key made fresh for each build, so a newer one installs only after removing the older one, and removing the app
  removes the projects kept in it. Save projects you want to keep as `.clipora` files first.

A release build and a test build can't replace each other, so moving from a test build to a release build means
removing the test build once.

## The release key (step 141)

Android accepts an update only when it is signed with the same key as the app already installed. So the release
key is made once and then kept for good: if it is lost, no update can ever install over the app (people would
have to remove it and lose their projects), and anyone who has it can make updates that phones accept as Clipora.
Keep the key file and its password together in a safe place, with a backup.

The key lives in the repository's secrets, which GitHub never shows again and never gives to forks. Until they are
added, each run signs the release build with a key made for the check only, uses it for the checks below, and keeps
nothing.

### Making the key and adding it (Windows)

1. Install Java (a JDK, for example Temurin 21 from adoptium.net). It brings `keytool`.
2. Open PowerShell in the folder where the key should live and run:

   ```
   keytool -genkeypair -v -keystore clipora-release.jks -storetype PKCS12 -alias clipora -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Clipora"
   ```

   It asks for a password twice (at least 6 characters). This makes `clipora-release.jks`.
3. Turn the key into text for GitHub (certutil comes with Windows):

   ```
   certutil -encode clipora-release.jks clipora-release-base64.txt
   ```

4. On GitHub, in the Clipora repository: **Settings > Secrets and variables > Actions > New repository secret**.
   - Name `ANDROID_KEYSTORE_BASE64`; for the secret, open `clipora-release-base64.txt` in Notepad, select all and
     paste it. Choose **Add secret**.
   - Again with name `ANDROID_KEYSTORE_PASSWORD` and the password from step 2.
5. Delete `clipora-release-base64.txt` (it is the key in another form). Keep `clipora-release.jks` and the password.
6. Run **Actions > Android app > Run workflow**. Its "Build the signed Android app" step then says "Signing with the
   release key from the repository's secrets", and the run keeps **Clipora-android**.

On a Mac or Linux, step 3 is `base64 -i clipora-release.jks -o clipora-release-base64.txt`.

### What the run checks with the key

On the emulator, after the test build's checks: the release build installs and opens Clipora; it isn't a test
build (no debugging, its files closed to other tools); a newer build signed with the same key installs over it and
opens; and a build signed with another key can't replace it.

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
