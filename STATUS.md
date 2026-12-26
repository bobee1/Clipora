# Clipora status

Updated 2026-12-26 (step 148, collage shapes). This file says where Clipora stands now; it is updated and pushed with every change.
The history is in [RECORD_REGISTER.md](RECORD_REGISTER.md) and the feature list in [docs/ROADMAP.md](docs/ROADMAP.md).

## In one line

Clipora is a browser video editor with CapCut's feature set and layout under its own name and design. **The MVP is
complete in code** (101 build steps) and **live** at https://clipora-6ti.pages.dev/ (Cloudflare Pages, deployed by AJ
on 2026-12-20; every push to main redeploys it). The draft terms still need AJ's details before it is promoted.

## Done

- **Editor core (steps 1 to 16):** multi-track timeline, keyframes with easing and a curve editor, on-canvas editing,
  text, animations, transitions, filters and Adjust, effects track, masks, chroma key, speed curves, audio tools,
  stickers, timeline power tools, crop and backgrounds, export settings (480p to 4K, MP4, MOV and WebM; sound as WAV, MP3, FLAC, AAC or Opus), shortcuts.
- **AI and pro tools in the browser (steps 17 to 49):** split screen, templates, remove background, auto reframe,
  retouch, stabilize and smooth slow motion, auto captions, text to speech, text templates, sound effects, beat sync,
  HSL, colour curves, LUTs, auto ducking, remove silences, compound clips, motion tracking, scene detection, screen and
  camera recording, colour match, video quality, mosaic, own fonts, edit by transcript, lyrics, caption translation,
  vocal isolation, relight, smart cutout, proxies, guides.
- **The rest of CapCut's tools (steps 50 to 92):** right-click menu, colour wheels, extract audio, blend modes, text
  bubbles, word art, animated pictures, auto edit, equalizer, project files, enhance voice, music and media libraries,
  long video to shorts, cover editor, brand kit, linked clips, preview axis, settings, projects list, own shortcuts,
  split tool, stylize, upscale, volume line, subtitle files, fade handles, makeup, caption key words, word-by-word
  captions, audio visualizer, pan and zoom, sound meters, scrolling text, styled words, pen mask, copy and paste
  keyframes, replace clip, file preview with in and out marks, sound across transitions, more Adjust sliders, song
  fit, main track and overlay switch.
- **After the MVP, one feature at a time (AJ's pick each time):** 102 3D zoom for photos (Push in, Pull out, Slide
  left or right, Rise, Orbit; depth found on the device by a small model, downloaded once, and kept with the photo);
  103 AI remove (brush over something in a photo or video and it is taken out, the gap filled on the device by a
  small model downloaded once; photos clean after each stroke, videos in every frame when Remove is pressed);
  104 remove moving objects (with Moving object on, the marks follow the object through the video); 105 faster AI
  tools (the AI engine uses every processor core but one, up to 8, where the browser allows it); 106 MOV, MP3 and FLAC
  export (video in a QuickTime MOV for Apple apps and editors, sound as MP3 or lossless FLAC); 107 teleprompter
  (the script is kept with each project and scrolls over the camera view at a pace in words a minute, with
  Rehearse, pause, speed, size, mirror and "Pause when I stop talking"); 108 velocity edit (a video clip
  rushes and slows in time with the music's beats or a steady tempo, keeping its place and length); 109 beat zoom and
  flash (a zoom punch, shake or white flash on each beat, in the Animation tab); 110 dub into English (a
  clip's speech heard, put into English and spoken again by a voice, line by line, with English captions); 111 full
  check of steps 102 to 110 on the live site (1,329 checks pass, nothing to fix); 112 glitch on the beat (colours
  pulled apart and bands of the picture jumping sideways on each beat, with the zoom, shake and flash or alone); 113
  body retouch (slim waist, wider shoulders, slim arms, smaller head, slim body and longer legs following the
  person's body points, and a Figure look); 114 blur the background (the people sharp and what's behind them
  softened, in the Cutout tab); 115 text on the beat (titles and captions pop, bounce, shake or change colour on each
  beat, with Apply to all text); 116 full check of steps 112 to 115 on the live site (903 checks pass, plus 13 for
  the features used together; a project file now carries the body found for body retouch); 117 dub into more
  languages (Spanish, French and Portuguese as well as English, with captions in the same language); 118 full
  check of every step on the live site (3,484 checks pass, plus 90 with the real models; one check fixed); 119
  multi-camera editing (recordings from several cameras lined up by their sound, then cut between at the playhead);
  120 retouch several people (everyone found, numbered and shown by face; each can have their own settings or be left
  alone, body tools included); 121 dub into many more languages (19 in all: Arabic, Czech, Danish, Dutch, Finnish,
  German, Hindi, Hungarian, Indonesian, Italian, Romanian, Russian, Swedish, Ukrainian and Vietnamese added); 122
  work offline (after the first visit Clipora opens, edits, saves and exports with no connection; the AI tools'
  engines can be saved for offline use in Settings); 123 dub into Japanese and Korean; 124 dub into ten more languages (Bulgarian, Croatian, Estonian,
  Greek, Latvian, Lithuanian, Polish, Slovak, Slovenian and Turkish; 31 dub languages in all); 125 full check of
  steps 117 to 124 on the live site (1,066 checks pass, nothing to fix); 126 translate captions into more
  languages (34 caption languages, each into every other); 127 captions in Chinese and Thai (no spaces between
  words, lines measured by width, words timed one by one); 128 phone-sized layout (preview over the timeline, a
  tool row along the bottom, panels that slide up, touch to pick, move, pan and pinch); 129 full check of steps 126 to
  128 on the live site (1,331 checks in 47 files, 24 for the features used together on a phone, and 47 with the real
  models pass; one fix: notes over the timeline no longer catch taps); 130 install as an app (an Install app button
  using the browser's own prompt, or the steps for Safari and Firefox; shortcuts for a new Shorts or YouTube video
  and the sample; the installed app opens .clipora files); 131 captions fit 9:16 video (a new shape splits long caption
  lines onto two, moves text inside the frame and above phone app bars; Fit text to frame); 132 share to phone apps
  (Share video and Share on each exported file open the share sheet where the browser has one); 133 AI models on your
  own storage (Settings > AI models takes a storage address such as a Cloudflare R2 bucket, checks which models are
  there, and every AI tool loads from it, falling back to Hugging Face; docs/MODELS.md has the setup steps); 134
  Windows desktop app (the same editor in its own window from files on the computer, works offline, opens .clipora
  files; GitHub Actions builds the installer; docs/DESKTOP.md); 135 the desktop app updates itself (it finds new
  releases on GitHub, downloads them quietly and offers Restart to update; a v tag publishes a release); 136 Mac
  desktop app (disk images for Apple chips and Intel Macs, Mac menus, files from Finder; GitHub builds and checks
  both desktop apps on real Windows and Mac machines); 137 full check of steps 130 to 136 (944 checks in 32 files
  on the live site, a new check of the features together on a phone, and the desktop checks on Windows and a Mac;
  one fix: the licences page now lists the desktop apps' notices); 138 desktop start time (the app opens in about a
  second on Windows and a Mac; the slow starts were the test tool's, which now gives up and retries quickly).
- **Checks:** 682 unit tests; end-to-end checks for every step in headless Chromium, and since step 143 in Firefox, WebKit (Safari's engine) and Chrome from GitHub Actions (docs/BROWSERS.md). Full check of every step on
  the live site on 2026-12-21 (step 118): 118 test files, 3,484 checks pass, plus 90 with the real models.
- **Crash safety (step 97):** a fault shows a recovery screen after saving the project; banners for browsers that
  can't run every part; a notice on windows too small for any layout (under 320 by 300 since step 128).
- **Faster first load (step 98):** the projects screen needs 0.89 MB of scripts instead of 1.87 MB; the editor,
  video reader and file writers load when needed.
- **Terms, privacy and licences (step 99):** drafts at legal/terms.html and legal/privacy.html, with the voice
  model's use restrictions; legal/licences.html from NOTICE.md; linked from the projects screen, Settings and the
  Text to speech tab.
- **Ready to deploy (steps 95 and 101):** Cloudflare Pages or Workers (no file over 25 MiB, caching rules in
  `_headers`, `wrangler.jsonc`; a fresh clone builds and passes Cloudflare's own dry run) and a Docker image with
  nginx (built and checked 2026-12-20). Step-by-step Cloudflare setup and what to check are in docs/DEPLOY.md.

## MVP finish line

The MVP is Clipora deployed as a public live browser editor that a visitor can open, edit in and export from, safely.
These are the steps between today and that, in order:

| Step | What | Status |
| --- | --- | --- |
| 96 | Record register and this status file, kept updated with every push | done |
| 97 | Crash safety: a recovery screen instead of a blank page, and clear notices for browsers or screens that can't run Clipora | done |
| 98 | Faster first load: the editor opens without downloading every tool up front | done |
| 99 | About, privacy and terms pages (drafts for AJ to review), with the model licences, including the voice model's banned uses | done |
| 100 | Full check of every step's end-to-end checks together, fixing anything broken | done |
| 101 | Final readiness: build checks for Cloudflare and Docker, this file marked MVP complete | done |

The MVP is complete in code as of step 101 (2026-12-20). Putting it live is AJ's step (see below).

## In progress

- Testing the live site and fixing what breaks (AJ, 2026-12-20). Live check 1 fixed text to speech on Cloudflare
  Pages, clip lengths off by part of a frame, and added an export note when the sound is Opus. Live check 2 ran all 102
  test files against the live site (2959 checks pass) and fixed dragging a clip to the very start of the main track.
- Step 102, 3D zoom for photos: done and live (40 checks, including the real depth model).
- Step 103, AI remove: done and live.
- Step 104, remove moving objects: done and live.
- Step 105, faster AI tools: done (on a 4-core machine depth 4.0 s to 1.8 s, AI remove 2.4 s to 1.2 s; every check
  file run with threads on).
- Step 106, MOV, MP3 and FLAC export: done (a MOV read back frame by frame with its sound matching the WAV; the
  FLAC keeps every sample; the MP3 is 192 kbps and matches the WAV).
- Step 107, teleprompter: done (moves at the set pace within a few words a minute; waits while you are quiet with
  "Pause when I stop talking").
- Step 108, velocity edit: done (the export shows the frame the curve asks for at every one of 150 frames; it slows
  once a beat at the music's tempo).
- Step 109, beat zoom and flash: done (frames on the beat zoom, shake or flash and are back to the plain picture
  before the next beat).
- Step 110, dub into English: done (with the real models, an 11-second English recording came back as two spoken
  English lines with every word heard; the paths through a translation model are checked with stand-ins). Next:
  AJ's pick for step 111.
- Step 111, full check of steps 102 to 110 (2026-12-21, on the live site): the 13 check files of those steps (409
  checks), the AI ones again with the real models (80), 27 older check files they touch (825) and a new check of
  velocity, beat hits, a script and a dub on one clip, exported as MOV and MP3, saved as a project file and opened in a
  fresh browser (15). 1,329 checks pass, none fail; nothing needed fixing.
- Step 112, glitch on the beat: done (frames on the beat have red and blue pulled apart and bands of rows pushed
  sideways, a new pattern a few frames later, clean by 0.3 s; found again in an exported MP4).
- Step 113, body retouch: done (on a drawn figure each tool changes only its own part: waist 24% to 20% of the width,
  shoulders 18% to 20%, arms 12% to 10%, head 13% to 11% of the height, legs longer from the hips; the real body
  finder finds the astronaut photo's shoulders in about 4 s and keeps them after a reload; the exported frame is the
  retouched one).
- Step 114, blur the background: done (on the astronaut photo the flag and shuttle behind her lose about 60% of
  their fine detail at 60 while her face keeps all of it; the exported frame is the blurred one; kept after a reload;
  a video is looked through for people).
- Step 115, text on the beat: done (words pop bigger on the beat and settle, jump up and land, and take the next
  colour of the set on each beat, in the preview and in an exported video; Apply to all text).
- Step 116, full check of steps 112 to 115 (2026-12-21, on the live site): the 4 step files with the 6 nearest older
  ones (294 checks), 21 more older files (609) and a new check of blur, body look, glitch and text on the beat on one
  project, exported, saved and opened in a fresh browser (13). All pass. One fix: a saved project file left out the
  body found for body retouch, so opening it looked for the body again; it now goes in the file.
- Step 117, dub into more languages: done (with the real models, an English recording was dubbed into Spanish,
  Portuguese and French, each in two spoken lines with captions that read correctly; the routes through the
  translation models are checked with stand-ins).
- Step 118, full check of every step (2026-12-21, on the live site): all 118 check files (3,484 checks) and the AI
  tools again with the real models (3D zoom 40, AI remove 35, dub 5, dub languages 10). No app bug found. One check
  was fixed: since step 107 the teleprompter scrolls at a reading pace, so the recording check now expects about a
  third of a line in 1.6 s instead of 20 px, and compares the clip's length with the time actually recorded rather
  than a fixed limit that a busy machine went over.
- Step 119, multi-camera editing: done (three recordings of one scene that started at different moments were lined up
  by their sound to within 0.02 s; cutting by click, by number key and while playing shows each camera in step with
  the others, checked by a bar that sits at the same place for the same moment in every camera, in the preview and in
  an exported MP4; the sound stays Camera 1's across the cuts, or follows the camera showing).
- Step 120, retouch several people: done (on a photo of two people, Find people finds both, numbered from the left
  with their faces shown; Person 2 left as they are stays untouched while Person 1 is smoothed and slimmed; a body is
  found for each, and wider shoulders for Person 1 changes only theirs; in a video of the two drifting left the
  numbers hold and only Person 1 is smoothed in the frames the export makes).
- Step 121, dub into many more languages: done (with the real models, an English recording was dubbed into German,
  Italian and Russian, each in two spoken lines with captions that read correctly; the speech model, listening to the
  new voice again, wrote back the same sentences word for word in all three; Spanish still uses its own voice model;
  the routes into German and, through English, into Hindi are checked with stand-ins).
- Step 122, work offline: done (with the connection cut, Clipora reloads, a new project opens, a video is imported
  and shown, and a 2-second MP4 is exported with all 60 frames; the project opens again after another offline
  reload; Generate captions says its files aren't on the device yet; after Save AI tools, the face finder works
  offline; the legal pages open offline; a new deploy is picked up on the next visit and the old version's files are kept beside it).
- Step 123, dub into Japanese and Korean: done (with the real models, an English recording was dubbed into Japanese
  and Korean in two spoken lines each, with captions that read correctly; the speech model, listening to the new
  voice, wrote back 95% of the Japanese and all of the Korean; Japanese captions come in even pieces of about 15
  characters that end after a mark or particle).
- Step 124, dub into ten more languages: done (with the real models, an English recording was dubbed into Polish,
  Turkish and Greek, two spoken lines each with captions that read correctly, and the speech model heard back the
  same sentences; the other seven use the same route and voice).
- Step 125, full check of steps 117 to 124 (2026-12-22, on the live site): the 5 step check files and 31 older files
  they touch (1,027 checks), a new check of the features used together (17: two cameras lined up by speech and cut, a
  photo of two people with one left as they are, a Japanese dub with captions, exported with no connection, saved and
  opened in a fresh browser), and the dubs again with the real models (22: English, Spanish, German, Japanese and
  Polish). 1,066 checks pass, none fail; nothing needed fixing.
- Step 126, translate captions into more languages: done (34 caption languages, and every one can be translated
  into every other; with the real models, English captions came out in Spanish, Japanese and Polish; pairs with
  no single-pair model, such as Romanian to English, go through M2M-100, and the panel says it is about 630 MB
  the first time).
- Step 127, captions in Chinese and Thai: done (words heard in Chinese or Thai join with no spaces and make lines of
  at most 32 letters' width; a sentence translated into Chinese is timed word by word; with the real models English
  captions came out in Chinese and Thai, and stray spaces and commas the Chinese model leaves are tidied; long Thai
  and Chinese dub captions are cut into pieces of even width between words).
- Step 128, phone-sized layout: done (windows under 900 by 560 get the phone layout: preview over the timeline, a
  row of tools along the bottom, panels that slide up; on its side the preview sits beside the timeline; a tap picks
  a clip, a picked clip moves and trims under the finger, a swipe pans, two fingers pinch; Settings > Screen picks
  the layout by hand).
- Step 129, full check of steps 126 to 128 (2026-12-22 to 12-23, on the live site): the 3 step check files and 44
  older files they touch (1,331 checks); a new check of the features used together on a phone (24: captions picked
  with a tap and translated into Chinese and on into Thai from the Edit panel, the music trimmed with a finger, the
  timeline pinched and swiped, the phone turned, the project exported); the real models (47: captions into Chinese,
  Thai and Japanese, dubs into Spanish, Japanese and Polish heard back word for word). One bug found and fixed: a
  note such as "Translated 2 captions to Thai" sat over the timeline on a phone and caught the next tap; notes now
  let taps and clicks through. Four files timed out while three browsers ran at once and passed when run again.
- Step 130, install as an app: done (Install app on the projects screen and in Settings > App: the browser's own
  prompt in Chrome, Edge, Samsung Internet and Opera; steps for Safari on iPhone, iPad and Mac and for Firefox on
  Android; Firefox on a computer is told to use Chrome or Edge; the installed app hides the button, has shortcuts
  for a new Shorts video, a new YouTube video and the sample project, and opens .clipora files from the file
  manager in Chrome and Edge on a computer).
- Step 131, captions fit 9:16 video: done (switching a 16:9 project to 9:16 split the caption lines too wide for it
  onto two lines, Chinese between words, moved a title off the edge back in with its movement kept, and lifted every
  caption above the bottom fifth; one undo puts them back and keeps 9:16; captions made in 9:16 come in lines of
  about 22 letters at 72% down; Fit text to frame in the Canvas panel).
- Step 132, share to phone apps: done (where the browser has a share sheet, the finished export offers Share video,
  the main button on a phone, and Share on each file; the video goes to the sheet as an MP4 named after the project;
  a cancelled or refused share says so; with no share sheet, or inside another page, only Save shows; the export
  window's rows and buttons now fit a phone).
- Step 133, AI models on your own storage: done in Clipora (Settings > AI models takes a storage address, turns down
  ones a browser can't use, checks each tool's model there, shows the CORS policy to paste, and every AI tool loads
  its model from that storage, or from Hugging Face when it isn't there; a deploy can set the same address for
  everyone with VITE_MODELS_URL; `npm run models -- --only ...,m2m` makes the folder to upload). The storage itself
  is AJ's to create: docs/MODELS.md has the Cloudflare R2 steps (R2 subscription through checkout, bucket, public
  address, CORS, upload key, rclone upload).
- Step 134, Windows desktop app: done (desktop/ is an Electron app that serves the built editor to its own window as
  app://clipora/ with the website's headers, so the AI tools use every core; it opens with no connection, opens
  .clipora files from File Explorer and from a second launch into one window, saves through the Save dialog, records
  camera, microphone and screen, keeps web links in the browser and gives the page no access beyond its version and
  opened files; Settings says it's the desktop app. The installer, Clipora-Setup-<version>.exe with Start menu and
  desktop shortcuts and the .clipora file type, is built on Windows by the GitHub Actions workflow "Desktop app for
  Windows"; it isn't code-signed yet).
- Step 135, desktop app updates itself: done (the installed Windows app looks for a newer GitHub release 15 seconds
  after opening and every 4 hours, downloads it quietly, then a bar offers Restart to update or Later, and Later
  installs it on the next close; Settings > App > Updates shows the state and has Check for updates; a failed
  automatic check is quiet, one asked for says why; pushing a tag v<version> builds and publishes the release with
  latest.yml, which the app reads). Desktop version 0.3.0. AJ published the first release, v0.3.0, on 2026-12-24 from
  Actions > Desktop app for Windows > Run workflow with Publish a release (pushing the tag from here was refused):
  Clipora-Setup-0.3.0.exe (122 MB), its blockmap and latest.yml, whose checksum matches the installer. The first try
  failed because GitHub publishes a release only for an existing tag; the workflow now makes the tag first.
- Step 136, Mac desktop app: done (the same desktop app built for macOS as Clipora-<version>-mac-arm64.dmg and
  -mac-x64.dmg; Mac menus with the Edit menu, so copy and paste work in text boxes while Clipora's shortcuts still
  reach the editor; .clipora files from Finder; camera and microphone prompts; ad-hoc signed, not by Apple, so macOS
  asks once to Open Anyway; no self-updates on Mac, Settings > App > Updates has Open Releases. The workflow is now
  "Desktop apps": it builds Windows then Mac, runs the desktop checks on the packaged app on each system, and adds
  both to the release when publishing). Desktop version 0.4.0. Checked on real machines on 2026-12-24 (Actions run 51524652413, 12.5 minutes): 30 desktop
  checks pass on Windows and 30 on a Mac (Apple chip), and the installed Windows app's real updater asked GitHub and
  found nothing newer than 0.4.0. Published as release v0.4.0 in step 139.
- Step 137, full check of steps 130 to 136: done (on the live site 944 checks in 32 files passed bar one: the
  licences page lacked the desktop apps' notices added in step 135, so it was rebuilt from NOTICE.md. New
  together5.mjs checks the features of 130 to 136 together on a phone: the new-16:9 shortcut, captions fitted when
  the project goes 9:16, 3D zoom's real depth model from the person's own storage (stood in), Share video from the
  export, and Settings fitting the phone. After the fix on the live site: legal 26 of 26 and together5 15 of 15 (the real
  depth model ran from stand-in storage in 7.1 s). Desktop checks on GitHub's machines (run 51538899090): 30 of 30
  on Windows and 30 of 30 on a Mac; on Windows the app took over 90 seconds to start 3 times out of 7 and started
  on the next try, so the checks now try a start twice; not seen on the Mac or on a real PC yet).
- Step 138, desktop start time: done. The app now notes when each stage of its start is reached
  (CLIPORA_STARTUP_LOG), and the new desktopstart.mjs starts it again and again, as a person does and as the checks
  do. On GitHub's Windows machine all 24 starts reached the editor in 1.3 s or less (first open with a new profile
  1.0 s), and on a Mac all 8 in 1.4 s or less. So the 90-second waits were not Clipora's: the test tool sometimes
  fails to connect to an app that is already open (in one such case the app had loaded the editor in 0.7 s). The
  checks now give up on such a start after 30 seconds and try again (up to three times), start time is a check of
  its own on both systems (each start within 20 s), and the app no longer tries to download a spelling dictionary
  when it starts (that was the Linux build's network call). With the fix (run 51605406759), Windows passed 33 of 33,
  including the start-time check (slowest 0.8 s) and one stuck test start retried; the Mac part couldn't run
  then: GitHub had no Mac machine free twice ("capacity constraints"), so the Mac's figures are from the run before
  the fix, whose only Mac change is the spelling setting. Next: AJ's pick for step 139.
- Step 139, publishing desktop 0.4.0: done. AJ ran Desktop apps with Publish a release (run 51643181824).
  The first try built and checked the Windows app (all checks passed) and then failed while publishing: electron-builder
  rebuilt the installer and its two publishers both tried to create the release, so the second got GitHub's 422
  "already_exists". The first had already made release v0.4.0, so AJ's rerun of the failed job published the Windows
  files into it: latest.yml names Clipora-Setup-0.4.0.exe with a checksum that matches the file, the blockmap is there,
  and v0.4.0 is the newest release, so installed 0.3.0 copies will update to it. GitHub's Mac machine came free at 19:11:
  the Mac app passed 33 of 33 checks (each start within 1.8 s) and both disk images joined the release
  (Clipora-0.4.0-mac-arm64.dmg and -mac-x64.dmg). Fix for next time: the publish step now makes the release once with gh and
  uploads the very files that were built and checked (no rebuild, no race); a rerun replaces them.
- Step 140, Android app: done. `mobile/` is Clipora for Android (Capacitor 8, Android 10 or newer): the same editor in
  Android's WebView from the app's own files, so it opens and edits offline, in the phone layout, with Clipora's icon
  and start screen. Exports, pictures, captions and project files save to Downloads > Clipora (the page hands them to
  the app in 3 MB pieces), Share opens Android's share sheet, Record offers the camera, and Settings > App says it's
  the Android app with its version. GitHub Actions (Android app, android.yml) builds a test APK and checks it on an
  Android 14 emulator: run 51666016675 passed 17 of 17 (export 93 s at 480p, MP4 and .clipora saved to Downloads,
  share sheet opened, Back returned to Clipora, web links left the app); the editor's side passed 14 of 14 in
  Chromium with a stand-in for the app, and the website's own checks 151 of 151, here and on the live site. Found on the way: Android's
  WebView 113 gets the isolation headers but doesn't isolate the page, so the AI tools run on one core in the app;
  Downloads renamed a .clipora to .clipora.zip until the app named its type from the file's name. The APK
  (Clipora-0.5.0-android-test.apk, 46.6 MB) is that run's artifact until 2027-01-23. It's a test build signed with
  a fresh key each time, so a newer one installs only after removing the old one. See docs/ANDROID.md.
- Step 141, Android release key: done on Clipora's side; the key itself waits on AJ. The Android app workflow now
  also makes a release build signed with the key in the repository's secrets (ANDROID_KEYSTORE_BASE64 and
  ANDROID_KEYSTORE_PASSWORD), kept as the Clipora-android artifact, beside the test build (now Clipora-android-test).
  Until the secrets exist it signs with a key made for that run's check only and keeps nothing. On the emulator
  (run 51720245795) 24 of 24 pass: the 18 app checks on the test build, then the release build installs and opens, isn't
  debuggable, a newer build with the same key installs over it (version code 500 to 501) and opens, and a build with
  another key is refused (signatures don't match). Settings > App now says whether it's a test or a release build and
  how updating works. docs/ANDROID.md has AJ's steps to make the key on Windows (keytool) and add the two secrets.
  Next: AJ makes the key and runs the workflow (AJ chose to do it later, 2026-12-25).
- Step 142, iPhone app: done. `mobile/ios` is Clipora for iPhone and iPad (Capacitor 8 through Swift Package
  Manager, iOS 16.4 or newer): the same editor in the app's web view from its own files, offline, phone layout,
  Clipora's icon and start screen. ClipFiles.swift saves exports and project files in the Files app (On My iPhone >
  Clipora), opens the share sheet, and the camera and microphone have their notes. The page's phone-app code is now
  shared with Android (platform/nativeApp.ts). GitHub Actions (iPhone app, ios.yml) builds it, checks it on an iPhone
  simulator and builds it unsigned for real iPhones. Run 51776817823 (iPhone 17 Pro simulator, on GitHub's Intel Mac,
  as its Apple-chip Macs cancelled three runs for lack of capacity): 19 of 19 pass (opens from its own files,
  Settings with version 0.5.0 and test build, offline, camera-only Record, sample made in 117 s and plays, export
  saved to Files as Project 1.mp4 1595 KB, share sheet opens, Project 1.clipora saved, links leave the app, no page
  errors, the check's own files stay out of Files). Found on the way and fixed for every version: the simulator's
  H.264 High profile encoder took frames and gave nothing back, so the sample project and exports waited for ever.
  Video encoding now tries each codec string and form (H.264's usual form, then raw Annex B rewritten into the MP4
  by Mediabunny) with a quick 3-frame try first, stops waiting after 20 s without output, and remembers a stalled
  form for the session; with a codec asked for that stalls, it says so and to try another (encoderstall.mjs, 8
  checks). A real iPhone needs the app signed with AJ's Apple Developer account. See docs/IOS.md.
- Step 143, Firefox and Safari (AJ's ask, 2026-12-25 10:40): done. The end-to-end checks now run in Firefox and
  in WebKit (Safari's engine) as well as Chromium (`BROWSER=firefox|webkit`, tests/e2e/engine.cjs), against the live
  site from the GitHub Actions workflow "Other browsers" (browsers.yml): Firefox on Linux in a real window with a
  stand-in screen and sound card, WebKit on a Mac, Google Chrome on Linux, and a walk through the editor in Safari
  itself on a Mac through safaridriver (safari.mjs, webcheck.js). Faults found and fixed, for every browser where
  they apply: MP4 export failed in Firefox (its encoder's out-of-order frames; every MP4 is now written by Mediabunny,
  mp4-muxer is gone); Firefox's H.264 set-up block doubled bytes, so its videos opened at sizes like 16x160
  (repairAvcC); Firefox's encoder uses BT.601 colour sums but says BT.709, so its exports had too much green in reds
  and blues (encoderMatrix finds the sums each encoder really uses, and the file now says BT.601 in its colour box
  and every SPS, setSpsColour); text in exports had coloured (subpixel) edges in Chrome and Firefox (frame canvases
  may now be see-through); nothing played in a project with no video where the sound device's clock never moves
  (the wall clock takes over after half a second); looks and effects were skipped on Safari before 17, iOS 16
  (WebGL falls back to a page canvas); a mouse couldn't land on exactly 100% on a short volume line (the snap now
  covers a pixel); the Offline mark also looks every 4 s. A fault this step made, found by the Firefox run: recordings
  and AAC sound files were saved before they were finished for about two hours on the live site; fixed and checked.
  Final runs against the live site: Chrome 3,785 of 3,790 checks pass in 131 files; Firefox 3,663 of 3,675 in 128
  files (the 12 left need real sound output, which GitHub's machine lacks); Safari's engine 2,948 of 3,297 on GitHub's
  Mac, where WebGL is lost for want of a graphics card; real Safari 27.2 on macOS passed the walk through the editor,
  export included. Results are in docs/BROWSERS.md.
- Step 144, full check in Chrome, Firefox and Safari (AJ's pick, 2026-12-26 10:27): every check file run again on the
  live site in each browser from the Other browsers workflow. Chrome 159 (GitHub's) found that Clipora didn't start
  inside another site's page: Chrome now denies such pages localStorage and sessionStorage ("Access is denied"), and
  reading them stopped Clipora. platform/storageGuard.ts, the first module to run, gives the page a copy kept for the
  visit (blockedstorage.mjs, 4 checks). Safari's engine found that where the browser can't keep files (Safari's
  private windows) a .clipora file held no media and opening one stopped; saving now takes the open project's loaded
  media and fonts, and opening keeps media for the visit with a note to save first. A 48 kHz stand-in sound card lets
  Firefox's sound-meter checks run (24 pass). Results: Chrome 3,786 of 3,791, Firefox 3,668 of 3,679, WebKit 2,915 of
  3,247 (GitHub's Mac has no graphics card), Safari's walk passes. Details in docs/BROWSERS.md.
- Step 145, the last faults (AJ's pick, 2026-12-26 12:38): the music, sound-effect and voice previews made their
  sound before waking the browser's sound, when Firefox and Safari may no longer count the click, so they could stay
  silent; platform/previewAudio.ts wakes one shared sound context first thing in the click and says so if the
  browser keeps it off. The inspector follows a seek at once while paused, so a keyframe's Curve button no longer
  lingers (Chrome). Text template tiles redraw their resting frame whenever a font arrives. A screen recording stops
  and keeps itself when the share ends without an ended event (Firefox). The voice-over check now times the take
  itself (Firefox records the right length). Live results: Chrome 3,799 of 3,800 (one slow AI run on GitHub's
  machine), Firefox 3,690 of 3,692. Firefox's two left: on GitHub's machine playing starts about half a second late
  and the picture runs about a frame behind the sound; the cause isn't found yet.
- Step 146, Firefox's late play start (AJ's pick, 2026-12-26 14:29): tests/debug/playstart.mjs showed that the
  player opened its sound card on the first Play, and Firefox took about 0.37 s to start it while the picture waited;
  later Plays started at once. The editor now opens the sound card on the first click or key press
  (player.warmAudio), and while a sound card is still starting the picture runs by the wall clock and the sound
  joins it once the card's clock moves; the pause check now passes in Firefox. The picture against the sound: Firefox
  draws a playing video's next frame, the one due at the screen's next refresh (seen with requestVideoFrameCallback),
  which on GitHub's machine (about 22 redraws a second) is about a frame ahead; on a 60 Hz screen that is a quarter
  of a frame. The sync check allows a frame and a half in Firefox only. Live results: Chrome 3,800 of 3,800 in 132
  files; Firefox 3,662 of 3,664 in 129 (the sync check before that change, and the voice check stopping at the
  15-minute limit on the slow machine; it passed 34 of 34 in its own run).
- Step 147, photo collage (AJ's pick, 2026-12-26 15:28): Media > Collage puts several photos or clips in one
  frame. Pick 2 to 9 in the order you want, then one of the grids for that many (27 in all: the 12 split-screen
  layouts and 15 more, such as Wide and narrow, Two over three, One big four small, One in the middle, Three over
  four and Two big six small). Spacing, corners, Fill its space or Show all of it, a background colour (swatches or
  any colour), a length of 3, 5, 8 or 10 s, and Pop the pictures in one by one (a quarter second apart, zooming in).
  The preview is drawn by the export's own renderer. Add to timeline puts a colour background on the main track at
  its end and each picture on a track above it, placed with a layout, so the Layout tab still changes the spacing
  and swaps the order; one undo takes it all away; only the first video keeps its sound. Save as photo writes a
  full-size PNG ("<project> collage.png"). The picks stay while you visit other tabs. core/collage.ts (9 unit tests),
  tests/e2e/collage.mjs (24 checks). On the live site the collage checks pass 24 of 24 in Chrome, Firefox and
  Chromium, with the layout (47), auto edit (33), phone (53) and smoke checks.
- Step 148, collage shapes (AJ's pick, 2026-12-26 16:39): 14 more collage grids, 41 in all. Slanted cells: Slanted
  halves, Slanted top and bottom, Slanted thirds, Slanted rows, Slanted quarters, Corner to corner and Diamond and
  corners. Shaped cells: Two, Three, Four and Six circles, Two and Three hearts, Three stars. A slanted cell keeps an
  even gap to its neighbours and the frame and is cut along its corners (a drawn mask that Corners rounds); a shaped
  cell cuts its shape from the middle, as big as the cell allows, with the background round it. Taking the clips
  out of the layout takes the shapes off; a mask of your own on a plain layout stays. Grid buttons draw the slanted
  and shaped cells. Dragging a photo onto another in the collage preview swaps them, with the cell it will go to
  marked. 682 unit tests; collage.mjs 33 checks. On the live site it passes 33 of 33 in Chrome, Firefox and
  Chromium, with layout (47), masks (30), drawn masks (28) and phone (53).

## Waits on AJ

- **Deploy steps:** AJ asked (2026-12-20 06:09) for step-by-step Cloudflare deployment instructions once the MVP is
  done, to deploy and check it in the browser themselves.

- **Each next feature:** AJ asked (2026-12-20 08:33) to keep adding the CapCut features Clipora still lacks, one at
  a time, asking before each next step or phase.
- **The terms and privacy pages (step 99):** drafts until AJ approves the wording and fills in the highlighted parts
  (operator name, web address, contact email, governing law). They should be final before going public.
- **Phase 3 (accounts, cloud projects, server rendering):** needs a backend and paid services, so it waits on AJ's yes.
- **The models storage (step 133):** AJ creates the R2 bucket (R2's subscription goes through Cloudflare's
  checkout, with a payment method, even on the free amounts) and uploads the models by docs/MODELS.md; then sets
  VITE_MODELS_URL in Pages or pastes the address in Settings > AI models.
- **Desktop installer:** built on 2026-12-24 at AJ's word (Actions > Desktop app for Windows, run 51509844169:
  Clipora-Setup-0.2.0.exe, 122 MB zipped, kept until 2027-01-23). The repository is public, so anyone on GitHub can
  download it. AJ tries it on a Windows PC. Code signing (paid certificate) would remove the
  SmartScreen warning; AJ's choice.
- **Android release key (step 141):** AJ makes the key with keytool and adds the secrets ANDROID_KEYSTORE_BASE64 and
  ANDROID_KEYSTORE_PASSWORD (steps in docs/ANDROID.md), then keeps the key file and password safe for good. The
  Play Store would also need AJ's Google Play developer account (a one-time fee).
- **Apple Developer account (step 142):** a real iPhone or iPad runs only apps signed by Apple, so the iPhone app
  goes onto phones (TestFlight, then the App Store) once AJ has an Apple Developer Program membership (a yearly
  fee) and adds its signing certificate and profile as secrets. AJ's choice.
- **A domain:** optional, AJ's to buy if wanted; the free `*.pages.dev` address works without one.

## Known limits

- Safari's private windows (step 144): Safari keeps no media or fonts there, so a project opened in one lasts only
  for that visit. Clipora says so, and Save project file and Export still work.
- Firefox and Safari (step 143): checked on GitHub's machines. Safari's engine there has no graphics card, so WebGL
  is lost and the looks, effects and styles weren't checked in Safari; nor were the sound meters and the music and
  sound-effect previews in Firefox, where the stand-in sound card doesn't move Firefox's media player. Chrome checks
  that need its own developer connection (touch emulation, the install prompt) aren't run in the other two.

- iPhone app (step 142): checked on an iPhone simulator only. The AI tools run on one core there, exports were
  slow on GitHub's Intel Mac (140 s for a 480p video), and tapping a .clipora file in the Files app doesn't open it yet.
- Android app (step 140): checked on an Android 14 emulator only, not yet on a phone. The AI tools run on one core
  there (Android's WebView doesn't isolate the page), and tapping a .clipora file in the Files app doesn't open it yet.
- Desktop app start (step 138): measured on GitHub's machines only. The first open after installing on a real PC
  may take longer while Windows Defender scans the new, unsigned app; that hasn't been measured.
- Mac app (step 136): ad-hoc signed only, so macOS warns the first time and Mac copies don't update themselves;
  Apple signing and notarising need a paid Apple Developer account (AJ's choice).
- Desktop updates (step 135): the update steps were checked with GitHub stood in; the real download and install run
  only on Windows and haven't been tried there. Installs from the 0.2.0 installer have no updater, so 0.3.0 is
  installed once by hand from Releases. The updater can be seen working once a version after 0.3.0 is published. The updater reads public releases, so a private repository would stop updates.
- Desktop app (step 134): checked on Linux (the same Electron app, unpacked and packaged), not yet on a Windows PC;
  the Windows installer can only be built on Windows (or with Wine), so GitHub Actions builds it. No code signing and
  no self-updates yet; a new version is a new installer. Screen recording takes the whole screen; its computer sound
  on Windows is untried.

- Models on your own storage (step 133): the address set in Settings applies to that browser only; VITE_MODELS_URL
  in the Pages build applies to everyone. Cloudflare's r2.dev address is rate-limited and meant for development, so
  steady use wants a custom domain on the bucket. Checked with stand-in storage, not yet with a real bucket.

- Sharing (step 132) uses the browser's share sheet, so it shows on phones and on computers whose browser has one
  (Chrome and Edge on Windows, ChromeOS and newer Macs, Safari); Firefox on a computer and Chrome on Linux have none,
  and the checks stand in for the sheet. Project files (.clipora) aren't offered, as share sheets don't take them.

- Fitting text to a new shape (step 131) splits a line in two only when it has no parts styled one by one, no curve
  and no roll; those are shrunk instead. Text templates already size themselves to the frame and are left alone.

- Installing (step 130) is checked in Chromium, with the browser's prompt stood in for, since a test browser never
  offers it; on the live site Chromium reports nothing that stops Clipora installing. Opening .clipora files from the
  file manager works in Chrome and Edge on a computer only; Safari and phones open them from the projects screen.

- The phone layout (step 128) is checked in Chromium with phone sizes and touch; it hasn't been tried on a real
  iPhone or Android phone yet. Keyboard shortcuts, hovering to preview and right-click menus need a computer; on a
  phone, a picked clip moves under the finger rather than the finger panning the timeline.

- Retouch follows up to three people. Find people looks at each frame in several parts, so it takes about three times
  as long as finding the faces for the face tools; without it the body tools follow one person.
- Multi-camera clips use each camera's whole recording, up to 9 cameras, and line them up by sound only when the
  cameras heard the same thing; cameras with no shared sound start together and can be moved by undoing and lining
  them up by their starts. A part with a speed curve can only change camera as a whole.
- The AI tools that use downloaded models (speech captions, text to speech, lyrics, translation, vocal isolation,
  smart cutout, makeup, face retouch, the depth for 3D zoom and AI remove) work from Clipora's own address or the repo, not from the private preview
  page. They load models from Hugging Face unless the models are placed on the server or in storage.
- AI remove on video fills each frame that changes round the marks, about 1 to 3 seconds a frame on a laptop
  (frames that don't change reuse the fill). With Moving object on, the marks move and resize with the object but
  keep their shape, so brush a little past its edges; an object that turns or changes shape a lot can leave edges.
- Body retouch follows one person per clip (the most prominent one). Slim waist and longer legs need the hips in
  view; slim arms needs the elbows. Like face retouch, it runs from Clipora's own address, not the private page.
- Blur the background blurs everything the people matte doesn't count as a person; with no one in the picture the
  whole picture is blurred. The person's own outline can leave a faint glow in the blur close to them.
- Dubbing speaks each line in one of the ten voices; it doesn't copy the speaker's own voice. Spanish, French and
  Portuguese use a second voice model (about 260 MB, downloaded the first time), and the 15 languages added in step
  121 a third (about 400 MB the first time). Japanese and Korean (step 123) also need a translation model of about
  630 MB the first time, and so do the ten added in step 124; its Japanese is plainer than a person's, and can read
  stiffly. Of the ten, Polish, Turkish and Greek were checked with the real models. Only German, Italian and Russian of the new 15 were checked with the real
  models; the rest use the same route and voice. Lines that
  run long are sped up to at most 1.35 times, so a fast speaker's English can trail a little behind the picture.
- Offline, the AI tools that use downloaded models (captions, voices, dubbing, translation, vocal isolation, smart
  cutout, 3D zoom, AI remove) work only once their model has been downloaded on that device, by using the tool once
  online. Save AI tools keeps their engines, not the models. Music, sound effects and stock clips that are made on
  the device work offline. Offline support needs HTTPS and doesn't run on the private preview page.
- The AI models come from Hugging Face unless they are placed on Clipora's own server or storage
  (scripts/fetch-models.mjs). Hugging Face limits how many files one place can download in a short time; when it
  does, the tool says so and can be tried again a few minutes later. A public launch should serve the models itself.
- The AI tools use several cores in Chrome, Edge and Firefox; Safari doesn't support the header that allows it yet,
  so there they run on one core as before.
- Export needs WebCodecs (current Chrome, Edge, Opera). Safari and Firefox haven't been checked.
- Where the browser can't make AAC sound (Chromium on Linux, for one), a MOV's sound is stored uncompressed (PCM).
  It plays in Apple apps and editors, and the file is a little larger; the Export window says so when it happens.
- The text to speech model's use restrictions are in the draft terms (step 99); the terms need AJ's approval before
  going public.

## Later (after the MVP)

- Mobile app. The Windows desktop app exists since step 134 and the Mac app since step 136. The browser editor has a phone layout since step 128 and can be installed as an app since step 130.
- Phase 3 cloud features: accounts, sync, shared library, server rendering.
