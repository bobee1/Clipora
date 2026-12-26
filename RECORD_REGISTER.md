# Clipora record register

The dated record of what was asked, decided, built and checked on Clipora. It is kept with the code: every change
that is pushed updates this file (and STATUS.md) in the same push. Times are UTC.

- **Decisions and requests:** written by hand, newest last, in the order they happened.
- **Work log:** one entry per piece of work, with what was checked.
- **Step register and commit log:** generated from git by `npm run register`, so nothing is left out.

The full description of each feature, and its checks, is in [docs/ROADMAP.md](docs/ROADMAP.md). Where Clipora stands
today is in [STATUS.md](STATUS.md).

## Decisions and requests

| Date (UTC) | Who | Decision or request |
| --- | --- | --- |
| 2026-12-14 | AJ | Build a video editor with CapCut's features and layout, under a new name and design (Clipora). No CapCut branding, assets or content. |
| 2026-12-14 | AJ | Set up the repo: private GitHub repo bobee1/Clipora, main branch. |
| 2026-12-14 | AJ | Not a basic or playful editor: a same-to-same clone of CapCut's features. Build it step by step, one feature per step, as a full-stack task, without rushing. |
| 2026-12-14 | AJ | Approved installing headless Chromium to test Clipora. |
| 2026-12-14 | AJ | No paid cloud account or service, no domain, no public hosting and nothing public without AJ's yes. |
| 2026-12-15 03:18 | AJ | Allowed huggingface.co for model downloads. |
| 2026-12-16 02:40 | AJ | Allowed us.aws.cdn.hf.co (Hugging Face's file servers). |
| 2026-12-16 06:26 | AJ | Polish what's built before adding more (polish passes P1 to P4). |
| 2026-12-17 03:00 | AJ | Make it a full CapCut clone: add the CapCut tools Clipora still lacks (phase 4, steps 35 on). |
| 2026-12-18 04:28 | AJ | Clipora has issues and bugs: check again and fix, focusing on speed, video rendering and accuracy. |
| 2026-12-18 10:08 | AJ | The final product is a full CapCut-clone live editor, ready to deploy on a server, browser first, with desktop and mobile apps later. Fix all issues and bugs. |
| 2026-12-18 13:39 | AJ | Stop for the day; 13:42 continue. |
| 2026-12-18 17:03 | AJ | Stop and start again about 11 hours later, from where it stopped (after step 72). |
| 2026-12-19 02:14 | AJ | Start again from step 73 and keep adding missing CapCut features, but ask AJ before each next step. |
| 2026-12-19 to 12-20 | AJ | Said yes to each of steps 74 to 94, one at a time. |
| 2026-12-20 05:51 | AJ | Picked Cloudflare Pages as the host to get Clipora ready for (step 95), and asked whether it works on Pages or Workers (both do). |
| 2026-12-20 06:07 | AJ | Build this record register and STATUS.md, keep both updated with every change and push them with the code; complete development of the MVP. |
| 2026-12-20 06:09 | AJ | Once the MVP is done, give step-by-step Cloudflare deployment instructions; AJ will deploy and check it in the browser. |
| 2026-12-20 08:33 | AJ | Deployed Clipora to Cloudflare Pages at clipora-6ti.pages.dev. Keep building the remaining CapCut features one at a time until the clone is complete, asking before each next step or phase. |
| 2026-12-20 08:34 | AJ | Test Clipora on the live site and fix the issues and bugs. |
| 2026-12-20 08:40 | AJ | Allowed clipora-6ti.pages.dev in the network settings, so the checks can run against the live site. |
| 2026-12-20 11:20 | AJ | Picked 3D zoom for photos as step 102. |
| 2026-12-20 | Claude | 3D zoom uses Depth Anything V2 Small (Apache-2.0); the larger Depth Anything V2 models are non-commercial and not used. Pan and zoom and 3D zoom take each other's place on a photo. |
| 2026-12-20 12:00 | AJ | Picked AI remove as step 103. |
| 2026-12-20 | Claude | AI remove uses MI-GAN (MIT, Picsart AI Research), 28 MB, on the device. Photos become a cleaned copy (original kept); video is cleaned in its processed copy. Marks stay in one spot; following a moving object is left for later. |
| 2026-12-20 16:51 | AJ | Picked removing moving objects as step 104. |
| 2026-12-20 | Claude | Moving objects are followed with Clipora's own box tracker (from step 35), pulled back onto the object as first drawn each frame; the marks move and resize but keep their shape. |
| 2026-12-21 01:32 | AJ | Picked faster AI tools as step 105. |
| 2026-12-21 | Claude | The site is served cross-origin isolated (COOP same-origin, COEP credentialless) so ONNX Runtime can use threads; credentialless keeps Hugging Face model downloads working, and browsers without it fall back to one core. |
| 2026-12-21 03:33 | AJ | Picked MOV, MP3 and FLAC export as step 106. |
| 2026-12-21 | Claude | MOV is written by Mediabunny (already shipped for reading files) rather than a new muxer; MP3 and FLAC use Mediabunny's LAME and libFLAC encoders (MPL-2.0 wrappers; LAME LGPL with its credit and link, libFLAC BSD-3 with its text in NOTICE.md), each in its own file loaded only when used, so the first download doesn't grow. Where the browser has no AAC encoder, the MOV carries uncompressed PCM sound instead of none. |
| 2026-12-21 04:27 | AJ | Picked the teleprompter as step 107. |
| 2026-12-21 | Claude | The basic teleprompter from step 37 was rebuilt rather than added beside: the script moved from browser settings into the project (so it travels in project files and each video has its own; an old script moves into the first project opened), and the pace became words a minute so the reading time can be shown and a speed means the same at any text size. |
| 2026-12-21 04:59 | AJ | Picked velocity edit as step 108. |
| 2026-12-21 | Claude | Velocity edit keeps the clip's place and length on the timeline (the beats stay where they are) and changes how much of the source it shows; when the source would run out, every speed is lowered by the same factor. It lives in the Speed tab beside Normal and Curve, for video clips. |
| 2026-12-21 08:56 | AJ | Picked beat zoom and flash as step 109. |
| 2026-12-21 | Claude | Beat hits are kept as times inside the clip (like keyframes) rather than linked to the music, so they never move by surprise; Apply again lines them up after the clip or the music moves. They live in the Animation tab, so photos and colour clips can use them too, not only video. |
| 2026-12-21 09:46 | AJ | Picked Dub into English as step 110. |
| 2026-12-21 | Claude | The dub reuses the models Clipora already ships (Whisper, the Opus-MT translators, the Supertonic voice), so nothing new is downloaded beyond what those tools use. Whisper's own translate task covers Find it for me and languages with no translation model. The dub speaks in Clipora's ten voices and doesn't clone the speaker's voice. |
| 2026-12-21 10:13 | AJ | Picked the full check of steps 102 to 110 as step 111. |
| 2026-12-21 11:22 | AJ | Picked glitch on the beat as step 112. |
| 2026-12-21 | Claude | The glitch is one more slider in On the beat, kept with the clip's beat hits, so it follows the same beats, moves and trims as the zoom, shake and flash. It is drawn on the CPU from a fixed pattern for each moment, so the preview and the export always show the same glitch; older projects simply have none. |
| 2026-12-21 12:23 | AJ | Picked body retouch as step 113. |
| 2026-12-21 | Claude | Body retouch uses MediaPipe Pose (Apache-2.0), bundled with the app like the face finder, rather than a model downloaded from Hugging Face, so it starts at once and needs no network. The full model (6.4 MB) is used, not the heavy one (27.7 MB, over Cloudflare Pages' file limit). Bodies are kept in the faces store under their own key, so no storage upgrade was needed. It follows one person per clip, as the model finds one. |
| 2026-12-21 13:02 | AJ | Picked blur the background as step 114. |
| 2026-12-21 | Claude | Blur the background reuses the people matte that Remove background already finds and saves (MediaPipe Selfie Segmentation), so nothing new is downloaded and a clip that had its background removed before blurs at once. It sits in the Cutout tab beside Remove background, and the two don't stack: with the background removed there is nothing left to blur. |
| 2026-12-21 13:37 | AJ | Picked text on the beat as step 115. |
| 2026-12-21 | Claude | Text on the beat extends the existing On the beat hits to text clips rather than adding a new tool, so the same beats, tempo, every-2nd/4th choice and Apply again work for words. Text gets Pop (the zoom), Bounce and a colour change, which suit words; flash and glitch stay picture-only. A colour holds from one beat to the next rather than flashing back, so the words stay readable. |
| 2026-12-21 13:59 | AJ | Picked the full check of steps 112 to 115 as step 116. |
| 2026-12-21 | Claude | Project files gain a 'bodies' extra beside the faces, so the body found for body retouch travels with the file; older files without it still open, and the body is found again when needed. |
| 2026-12-21 18:22 | AJ | Picked dub into more languages as step 117. |
| 2026-12-21 | Claude | Dubbing into Spanish, French and Portuguese uses Supertonic 2 (onnx-community/Supertonic-TTS-2-ONNX), whose licence is word for word the OpenRAIL-M of the voice model Clipora already uses, so the draft terms already cover it. English dubs and text to speech keep the first model, so nothing changes for them. Korean is left out: Supertonic 2 speaks it, but there is no English-to-Korean model that runs in the browser. Portuguese goes through the English-to-Romance Opus-MT model; the library splits its language tag into ordinary pieces, so Clipora passes the tag in as the one token the model knows. |
| 2026-12-21 18:46 | AJ | Picked a full check of every step on the live site as step 118. |
| 2026-12-21 | Claude | The recording check's teleprompter threshold was written for the fast scroll before step 107; it now expects the reading pace (more than 8 px in 1.6 s with eight-word lines), and the recorded length is compared with the time measured in the test (within 0.7 s) so a busy machine doesn't fail it. The app was not changed. |
| 2026-12-22 02:30 | AJ | Picked multi-camera editing as step 119. |
| 2026-12-22 | Claude | A multi-camera clip is a run of ordinary video clips that each carry the whole group (cameras, where each starts, where the sound comes from), not a new kind of clip, so trimming, splitting, effects, export, copy and project files keep working. Cameras use their whole recordings; Camera 1 is the one first on the timeline. Lining up uses the rise in loudness, which matches across microphones at different levels, and a match must stand far above chance, so a camera with another sound starts with Camera 1 and the message says so. The sound comes from Camera 1 all the way through by default, so it doesn't jump at each cut; Turn into ordinary clips keeps it that way with an audio track. Cuts made while playing land on the frame grid. |
| 2026-12-22 03:22 | AJ | Picked retouch several people as step 120. |
| 2026-12-22 | Claude | People are found with the face model already bundled, not a new model: Find people looks at the frame in overlapping squares and puts the faces together, and each person's body comes from the pose model run on a box round their face. Retouch amounts stay on the clip for everyone; a person's own amounts are kept by person number and start as a copy of everyone's. The closer look runs only after Find people or once someone has their own settings, so clips with one person stay as quick as before. Up to three people, which keeps the retouch shader within the uniforms every phone's GPU offers. |
| 2026-12-22 15:43 | AJ | Picked dub into many more languages as step 121. |
| 2026-12-22 | Claude | The new languages use Supertone's own Supertonic 3 release (same OpenRAIL-M licence as the two voice models already in use), not smaller third-party copies whose makers and licences are unclear; it is about 400 MB, so the panel says so before the first dub. Supertonic 3 isn't supported by the library the other voices use, so it runs straight on the same ONNX engine, following Supertone's own demo. A language is offered only where an English-to-it translation model runs in the browser, which gives 15 new ones; English, Spanish, French and Portuguese keep their voice models so nothing already dubbed sounds different. |
| 2026-12-22 16:14 | AJ | Picked work offline as step 122. |
| 2026-12-22 | Claude | Offline support is a service worker written at build time with the list of built files, not a library, so nothing new is added to the app. Only the app's own files (about 3.5 MB) are kept at the first visit; the AI engines (about 78 MB) are kept when a tool first needs them or when the person presses Save AI tools, so a visit doesn't cost 80 MB unasked. The page is fetched fresh whenever there is a connection, so deploys reach people as before; the previous version's files are kept for a page still open. The service worker answers only for Clipora's own files and never for the models folder or other sites, and it doesn't start inside another page (the private preview page). |
| 2026-12-22 17:56 | AJ | Picked dub into Japanese and Korean as step 123. |
| 2026-12-22 | Claude | Japanese and Korean go through Xenova's ONNX export of Facebook's M2M-100 (418M, MIT licence), one model for both, from the same publisher as the other translation models, rather than separate third-party conversions or NLLB, whose licence forbids commercial use. It is about 630 MB, so the panel says so. Other languages reach it through English, as with Portuguese. The third voice model already speaks both. Japanese captions have no spaces, so they are cut by width (its characters count as two Latin letters) into even pieces, after a mark or particle where one is near. |
| 2026-12-22 18:22 | AJ | Picked dub into ten more languages as step 124. |
| 2026-12-22 | Claude | The ten (Bulgarian, Croatian, Estonian, Greek, Latvian, Lithuanian, Polish, Slovak, Slovenian, Turkish) are those the third voice model speaks and M2M-100 writes, so they use the route built for Japanese and Korean and add no download. The language list stays in alphabetical order after English, Spanish, French and Portuguese. |
| 2026-12-22 18:44 | AJ | Picked the full check of steps 117 to 124 as step 125. |
| 2026-12-22 | Claude | The check covers each step's own file, the older tools each step touches (dubbing: voices, captions, translation, audio; multi-camera: cutting, speed, linked clips, replace, export, project files; retouch: face, body and makeup tools; offline: settings, legal pages, first load, the build's host rules, fonts, music, stock and the projects screen), the dubs with the real models in five languages, spread out so the model site's download limit isn't reached, and a new check of the features used together. |
| 2026-12-22 19:36 | AJ | Picked translate captions into more languages as step 126. |
| 2026-12-22 | Claude | Caption translation keeps the small single-pair models where they exist, since they are quicker and smaller, and uses M2M-100 only for the pairs they can't reach, in one step rather than through English. English into Portuguese uses the Romance model, as dubbing does. The nine languages added are those dubbing gained in steps 117 and 124 that captions lacked. |
| 2026-12-22 20:00 | AJ | Picked captions in Chinese and Thai as step 127. |
| 2026-12-22 | Claude | Words in Chinese, Japanese and Thai come from the browser's own word finder (Intl.Segmenter, in Chrome, Edge, Safari and recent Firefox), so nothing is downloaded; where a browser lacks it, each character counts as a word. Lines are measured by width rather than letters, since a Chinese character takes the room of two Latin letters and a Thai vowel or tone mark sits on its letter. Long dub captions in these scripts are cut by scoring every way of cutting and keeping the most even, as cutting greedily left a word or two alone at the end. |
| 2026-12-22 20:42 | AJ | Picked phone-sized layout as step 128. |
| 2026-12-22 | Claude | The phone layout is the same editor with its panels arranged for a small screen, not a second app: preview on top, timeline below, the asset tabs and Edit as a row of tools along the bottom, each opening a panel that slides up. It is chosen from the window size (under 900 by 560) and can be set by hand in Settings. On touch, a clip that isn't picked leaves the finger to the timeline, so a swipe pans and never moves a clip; a tap picks it, and a picked clip then moves and trims under the finger. |
| 2026-12-22 22:05 | AJ | Picked the full check of steps 126 to 128 as step 129. |
| 2026-12-23 | Claude | The check of the features used together runs on a phone with touch, since step 128 is the newest and the caption tools are now reached from the phone's Edit panel. Notes that pop up (toasts) now let taps and clicks through, as they only report and on a phone they sit over the timeline. |
| 2026-12-23 08:57 | AJ | Picked install as an app as step 130. |
| 2026-12-23 | Claude | Installing uses the browser's own prompt where it has one, shown from Clipora's Install app button instead of the browser's mini bar, and gives the steps for each browser where it has none, since Safari never offers a prompt. The window-controls overlay was dropped from the app file, as it would have put the window's buttons over Clipora's top bar. The installed app gets shortcuts and opens .clipora files, the two things an app on a computer does that a browser tab can't. |
| 2026-12-23 09:52 | AJ | Picked captions fit 9:16 video as step 131. |
| 2026-12-23 | Claude | A caption too wide for the new frame is split onto two lines rather than shrunk, since small captions are hard to read on a phone; it is shrunk only where splitting doesn't help. In a tall frame text keeps clear of the top tenth and bottom fifth, where Shorts, Reels and TikTok draw their bars and buttons. The fitting is a second change after the shape change, so one undo puts the text back and keeps the new shape. |
| 2026-12-23 11:02 | AJ | Picked share to phone apps as step 132. |
| 2026-12-23 | Claude | Sharing uses the browser's own share sheet (Web Share with files), so the person picks any app on their phone, and is offered only where the browser says it can take that file. On a phone Share video is the main button, since posting from the phone is what it's for; on a computer Save stays the main button. Each file gets the plain type its name stands for, as share sheets turn away types with extra parameters. |
| 2026-12-24 03:28 | AJ | Picked AI models on their own storage as step 133; AJ creates the Cloudflare storage. |
| 2026-12-24 | Claude | The storage address can be set two ways: VITE_MODELS_URL when the site is built, for everyone, and Settings > AI models for one browser, so it can be tried before the deploy changes. Each model is looked for in the storage and loaded from Hugging Face when it isn't there, so a part-filled bucket works. Uploads go by rclone, since Wrangler takes files up to 315 MB and the largest model file is 328 MB. The suggested set is the default models plus M2M-100 (2.07 GB), inside R2's 10 GB free allowance; all 62 translation pairs make 9.14 GB. |
| 2026-12-24 04:05 | AJ | Picked the Windows desktop app as step 134. |
| 2026-12-24 | Claude | The desktop app is Electron running the same built editor, so every feature carries over and one code base stays. The editor is served from the app's own files under a private app://clipora/ address with the website's isolation headers (rather than file://), which keeps the AI tools on every core and lets nothing outside the app's folder be read. The page gets only a small bridge (version, platform, opened project files), not Node. The Windows installer is built by GitHub Actions on a Windows machine, as building it elsewhere needs Wine; it is per-user, so no administrator is needed, and unsigned until a certificate is bought. |
| 2026-12-24 04:31 | AJ | Said to build the Windows installer on GitHub, knowing the repository is public so anyone can download it. |
| 2026-12-24 04:41 | AJ | Picked the desktop app updating itself as step 135. |
| 2026-12-24 | Claude | Updates come from the repository's GitHub releases through electron-updater, the usual way for Electron apps, so a new version is published by pushing a tag. The update downloads quietly and is offered with Restart to update or Later, as the person may be mid-edit; Later installs it on the next close. Automatic checks stay quiet when offline, so the app never nags. Only the installed Windows app updates itself. |
| 2026-12-24 05:07 | AJ | Said to publish Clipora 0.3.0 for Windows as a public GitHub release. Pushing the tag from here was refused, so the workflow gained a Publish a release choice for AJ to run on GitHub. |
| 2026-12-24 05:58 | AJ | Published v0.3.0 from GitHub Actions; the first try failed and the retry succeeded. |
| 2026-12-24 | Claude | The first try failed because GitHub refuses a published release without an existing tag (422, "Published releases must have a valid tag"); the workflow now makes the tag at the run's commit before publishing. The release was checked: latest.yml names Clipora-Setup-0.3.0.exe with a checksum that matches the file, and the newest release is v0.3.0. |
| 2026-12-24 06:07 | AJ | Picked the Mac desktop app as step 136. |
| 2026-12-24 | Claude | The Mac app is the same desktop app built on a Mac by GitHub Actions, for Apple chips and Intel Macs as separate disk images (smaller than one universal app). It is ad-hoc signed, as Apple's signing needs a paid developer account, so macOS asks once to Open Anyway, and it doesn't update itself (macOS only lets signed apps replace themselves); Settings points to Releases instead. Both desktop apps are now checked on real Windows and Mac machines before they are kept or published. |
| 2026-12-24 06:57 | AJ | Picked a full check of steps 130 to 136 as step 137. |
| 2026-12-24 13:58 | AJ | Picked fixing the slow desktop start as step 138. |
| 2026-12-24 | Claude | Before changing the app, its start was measured stage by stage on GitHub's own Windows and Mac machines, both as a person starts it and as the checks start it. Every start opened the editor within about a second, and when the test tool's start hung the app's own log showed it had already loaded, so the waits were the test tool's connection, not Clipora. The fix went to the checks (give up after 30 s, try again) and start time became a check of its own, so a real slowdown would now fail the build. |
| 2026-12-24 16:07 | AJ | Picked publishing desktop 0.4.0 as step 139 (AJ runs Desktop apps with Publish a release on GitHub). |
| 2026-12-24 19:00 | AJ | Reported that the publish run failed again and again. |
| 2026-12-24 | Claude | The publish failed after the Windows app had passed its checks: electron-builder rebuilt the installer and created the release twice at once, and GitHub refused the second (422 "already_exists"). The release had been made, so the rerun filled it; the publish step now creates the release once with gh and uploads the files that were checked, with no rebuild. |
| 2026-12-24 19:57 | AJ | Picked the Android app as step 140. |
| 2026-12-24 | Claude | The Android app is Capacitor around the same built editor, like the desktop app is Electron around it, so every feature comes along and it works offline. Capacitor 8 rather than 9, since 9's tools need Node 24 and Clipora builds on Node 22. Android 10 or newer, so saving to Downloads needs no storage permission. Downloads and the share sheet go through a small plugin of Clipora's own, as an Android WebView can't save a page's download or open the web share sheet. It's a test build for now: a fixed release key would be a GitHub secret, which is AJ's to add. |
| 2026-12-25 03:32 | AJ | Picked the Android release key as step 141. |
| 2026-12-25 | Claude | The release key is AJ's own: AJ makes it with keytool on their PC and adds it as two repository secrets, so the key and its password never pass through Claude. GitHub keeps secrets hidden and doesn't give them to forks. Until the secrets exist, each run signs with a key made for that run's check only and keeps no release build, so the whole path is checked before the real key arrives. |
| 2026-12-25 07:54 | AJ | Left the Android release key for later and picked the iPhone app as step 142. |
| 2026-12-25 | Claude | The iPhone app is the same Capacitor app as Android's, so the page's phone-app code is shared. It is checked by a self-check that only test builds carry, because no browser tool drives an iPhone app's web view; GitHub's Intel Mac runs it when its Apple-chip Macs are full. Encoding changes found there (a quick try of each codec form, a 20 s stall limit) apply everywhere, since they change nothing where the first form works. Putting it on real iPhones needs AJ's Apple Developer account. |
| 2026-12-25 10:40 | AJ | Asked for the website to be tested in Firefox and Safari too; taken as step 143. |
| 2026-12-20 | Claude | MVP finish line set in STATUS.md: steps 96 to 101 (register and status, crash safety, faster first load, about, privacy and terms drafts, full check, final readiness). The terms include the voice model's banned uses, needed before going public. |

## Work log

| Date (UTC) | Work | Checked |
| --- | --- | --- |
| 2026-12-14 | Foundation and steps 1 to 16 (phase 1, editor core) | unit tests and end-to-end checks per step |
| 2026-12-15 to 12-16 | Steps 17 to 34 (phase 2, AI and pro tools in the browser) | per step; speech captions checked with the real model |
| 2026-12-16 | Polish P1 to P4: layout, long timelines, autosave, sample project, random editing run with undo | per pass |
| 2026-12-17 | Steps 35 to 49 (phase 4 clone pass) | per step |
| 2026-12-18 | Speed, rendering and accuracy pass: export 130 s to 36 s on the test project, frame-exact export and cuts | export timing and frame checks |
| 2026-12-18 | Server-ready build: own models folder and fetch script, Dockerfile and nginx setup, app icon and manifest, docs/DEPLOY.md | Docker image not test-built (Docker Hub refused with 429 here) |
| 2026-12-18 | Steps 50 to 72 | per step; full check of steps 1 to 64: 2255 checks pass |
| 2026-12-19 | Steps 73 to 86 | per step, plus a regression subset each time |
| 2026-12-20 | Steps 87 to 92 | per step, plus a regression subset each time |
| 2026-12-20 | Step 93: full check of steps 63 to 92 | 817 checks pass, none fail; nothing to fix |
| 2026-12-20 | Step 94: host comparison in docs/DEPLOY.md (Cloudflare Pages, R2, Hetzner, DigitalOcean) | prices from each host's own pages that day; nothing signed up |
| 2026-12-20 | Step 95: ready for Cloudflare Pages and Workers (AI engine file split under 25 MiB, _headers, wrangler.jsonc) | hostready.mjs 11 checks; wrangler dry-run; 239 AI tool checks; nothing deployed |
| 2026-12-20 | Step 96: this record register and STATUS.md, regenerated by `npm run register` | register script run on the full history |
| 2026-12-20 | Step 97: crash safety (recovery screen, browser banner, small-screen notice, build stamp) | safety.mjs 29 checks; 203 older checks pass |
| 2026-12-20 | Step 98: faster first load (0.89 MB instead of 1.87 MB; editor, video reader and writers load when needed) | firstload.mjs 12 checks; 473 checks across 16 files pass |
| 2026-12-20 | Step 99: terms, privacy and licences pages (drafts for AJ), voice model use restrictions, links in the app; NOTICE.md completed | legal.mjs 24 checks; 176 older checks pass |
| 2026-12-20 | Step 100: full check of every step; recording timer fixed for slow devices | 101 test files, 3087 checks pass, 1 miss fixed; record.mjs 35/35 five times, two of them under load |
| 2026-12-20 | Step 101: final readiness; Cloudflare steps in docs/DEPLOY.md; MVP complete in code | fresh clone build: hostready 11/11, wrangler dry run, 82 checks; Docker image built and run: 113 checks |
| 2026-12-20 | Live check 1: text to speech fixed on Cloudflare Pages (missing files answered with the app's page), clips from files end on whole frames, Opus note on export | 12 AI tools served as Pages serves them: 399 checks; livefixes.mjs 7 (5 fail on the old live build); 333 more pass |
| 2026-12-20 | Live check 2: all 102 test files against the live site; dragging a clip to the very start of the main track fixed | 2959 pass on live; linkage 5 misses fixed (21/21); record and transitions pass alone (timing under load); 514 unit tests |
| 2026-12-20 | Live check 2, after the fix went live: rechecks on clipora-6ti.pages.dev; legal and firstload checks fetch through the browser | linkage 21, livefixes 7, smoke 16, legal 24, firstload 13, music 31, power 61 pass live |
| 2026-12-20 | Step 102: 3D zoom for photos (six moves, strength, speed, all photos); depth found on the device, kept with the media and in project files; WebGL2 warp; export waits for the depth | zoom3d.mjs 40 checks with the real depth model on a test photo; 523 unit tests; 20 older check files pass (accuracy alone, a timing check) |
| 2026-12-20 | Step 103: AI remove (brush, eraser, size, undo stroke, Remove all) for photos and video; MI-GAN fill on the device; unchanged video frames reuse the fill; app's working note no longer moves other busy parts (tracking box, smart cutout) | erase.mjs 29 checks with the stand-in filler and with the real model (photo about 6 s); 527 unit tests; 15 older check files pass |
| 2026-12-20 | Step 104: remove moving objects (Moving object switch in AI remove; marks follow the object through the video, shown where it is on the preview; a stroke on another frame keeps the earlier marks on the object) | erase.mjs 37 checks, with the stand-in and with the real model (moving square gone at start, middle and end); 531 unit tests; 9 older check files pass |
| 2026-12-21 | Step 105: faster AI tools (cross-origin isolation headers in _headers and nginx; AI workers stay out of the engine's helper threads; every core but one, up to 8) | threads.mjs 9 checks (same results, depth 4.0 to 1.8 s, AI remove 2.4 to 1.2 s on 4 cores); all 105 check files with threads on: 3171 pass, the one miss (transitions, a timing check under load) passes alone; hostready 12/12; 531 unit tests |
| 2026-12-21 | Step 106: MOV, MP3 and FLAC export (MOV option for H.264 and HEVC in the Export window, MP3 and FLAC in the Sound part, size estimates, a note when a MOV's sound is PCM; licences page keeps licence texts as written) | exportformats.mjs 34 checks (MOV boxes, brand and index first, H.264 and PCM tracks, 450 frames read back and its sound matching the WAV; MP3 192 kbps, same length and sound as the WAV; FLAC sample-exact and smaller); exportsettings 51, smoke, firstload, hostready, legal and the older export checks |
| 2026-12-21 | Step 107: teleprompter (script kept with the project, .txt files, word count and reading time; scroll at 68 to 230 words a minute through measured lines; Rehearse; pause (P or Space), speed (left/right), line steps (up/down), text size, mirror; "Pause when I stop talking" on the microphone level) | teleprompter.mjs 44 checks (pace measured at 142 for 140 words a minute, pause, speed, line steps, mirror, size, countdown, recording, the voice switch with a test tone on and off, undo, reload, a new project's empty script, the old script moved in); record.mjs updated (35); 8 new unit tests (539) |
| 2026-12-21 | Step 108: velocity edit (Speed tab Velocity: three styles, strength, every 1st, 2nd or 4th beat, a music clip's beats or a steady tempo; Remove keeps the length; the timeline marks the clip Velocity) | velocity.mjs 30 checks (slow 0.25x on the beats and up to 4x between at strength 60; all 150 exported frames are the frames the curve asks for; every 2nd beat, burst, build, strength, tempo; remove, undo, redo; slowing once a beat at the music's 112 beats a minute; reload); 10 new unit tests (549) |
| 2026-12-21 | Step 109: beat zoom and flash (On the beat: zoom, shake, flash 0 to 100, every 1st, 2nd or 4th beat, a music clip's beats or a steady tempo; Apply again; Remove) | beathits.mjs 22 checks (frames made as the export makes them: zoomed on the beat and plain between, white on the beat and clear by the next, shaken, every 2nd beat, tempo, remove, undo, the music's 112 beats a minute, reload); 7 new unit tests (556); velocity, anim, keyframes, canvas, pan and zoom, compound, accuracy, layout, polish pass |
| 2026-12-21 | Step 110: dub into English (Audio tab: spoken language or Find it for me, voice, original Lower/Mute/Keep, English captions; Dub again, Remove dub, Stop; the speech model can now also write English itself) | dub.mjs 30 checks with stand-ins for the three models (timing, speeding up to fit, one track, lowered once, captions, remove, undo, Find it for me, a language with no translation model, English, Stop, no speech); MODEL=1: 5 checks with the real speech and voice models (an 11-second recording dubbed in 2 lines with its words); 7 new unit tests (563); captions, translate, transcript, audio, first load and others pass |
| 2026-12-21 | Step 111: full check of steps 102 to 110 on clipora-6ti.pages.dev | step files: zoom3d 36, erase 37, threads 4, hostready 12, exportformats 34, exportsettings 51, legal 26, teleprompter 44, record 35, velocity 30, speed 44, beathits 22, dub 30 (409); real models: zoom3d 40, erase 35, dub 5 (80); older: accuracy, anim, keyframes, canvas, panzoom, compound, transitions, smoke, firstload, audio, captions, translate, beatsync, musicfit, projectfile, cutout, layout, polish, safety, fuzz, shortcuts, viewer, captionexport, transcript, track, mosaic, tts (825); new together.mjs 15. 1,329 pass, none fail; nothing to fix |
| 2026-12-21 | Step 112: glitch on the beat (Glitch slider 0 to 100 in On the beat: red and blue pulled apart, two to five bands of rows pushed sideways, a new pattern 24 times a second, faded by 0.3 s) | beatglitch.mjs 25 checks (frames made as the export makes them: glitched on the beat, colours split, same every time, a new pattern later, clean between beats; weaker at 30; with the zoom; every 2nd beat; undo; an exported MP4's frames; reload); 8 new unit tests (571); beathits, velocity, together, exportformats, zoom3d, erase, smoke pass |
| 2026-12-21 | Step 113: body retouch (Slim waist, Wider shoulders, Slim arms, Smaller head added to Slim body and Longer legs; Figure look; body found on the device in photos and video, saved with the media) | bodyretouch.mjs 30 checks (a drawn figure with its body given by hand: each tool changes its own part and leaves the rest; Figure look; the export matches; the real finder on the astronaut photo finds nose and shoulders in about 4 s, kept after a reload; a video with nobody in it says so); 6 new unit tests (577); retouch (now 16 amounts and 6 looks), makeup, projectfile, firstload, hostready, smoke pass |
| 2026-12-21 | Step 114: blur the background (Background blur 0 to 100 in the Cutout tab; people found by themselves the first time; Find the people button after a stop) | blurbg.mjs 19 checks (flag and shuttle lose detail, face stays sharp, 15 less than 60 less than 100, no new search when the amount changes, nothing to blur with Remove background on, off at 0, undo, the exported frame is the blurred one, kept after a reload, a video looked through and blurred); 3 new unit tests (580); cutout, smartcutout, accuracy, projectfile, smoke pass |
| 2026-12-21 | Step 115: text on the beat (On the beat for titles and captions: Pop, Bounce, Shake, colour sets Bright, Warm, Cool, White and yellow; Apply to all text) | textbeat.mjs 21 checks (pop on the beat and settle, bounce up and land, a colour per beat in order and round again, every 2nd beat, apply to all text, remove, undo, exported frames change colour, reload); 3 new unit tests (583); beathits, beatglitch, velocity, text, texttemplates, captions, wordanim, smoke pass |
| 2026-12-21 | Step 116: full check of steps 112 to 115 on clipora-6ti.pages.dev; fix: project files carry the body found for body retouch | step and nearest files: bodyretouch 30, beatglitch 25, blurbg 19, textbeat 21, smartcutout 41, retouch 48, beathits 22, velocity 30, cutout 32, makeup 26 (294); older: shortcuts, transitions, smoke, safety, legal, polish, anim, wordanim, compound, firstload, fuzz, captions, accuracy, keyframes, together, canvas, projectfile, texttemplates, exportformats, text, layout (609); new together2.mjs 13; projectfile unit test covers the new extra. 903 pass on live before the fix, none fail |
| 2026-12-21 | Step 117: dub into more languages (Into: English, Spanish, French, Portuguese; captions in that language; Supertonic 2 for the voices; Portuguese through the Romance model with its language tag passed as a token) | dublang.mjs 21 checks with stand-ins (routes: English to Spanish, English to Portuguese with the tag, Spanish to French, Japanese through English, Find it for me through English, the voice told the language, names, captions, same language blocked, remove, undo, English as before); MODEL=1: 10 checks with the real models (Spanish, Portuguese and French dubs of the English recording, read back and heard); 3 new unit tests (586); dub, together, translate, tts pass |
| 2026-12-21 | Step 118: full check of every step on clipora-6ti.pages.dev | all 118 check files in two batches: 3,472 pass plus hostready 12 locally (3,484); misses were timing under load: record's teleprompter scroll and length, teleprompter's scroll, blurbg's video job; alone, teleprompter 44 and blurbg 19 pass; record fixed (threshold for the reading pace, length against the measured time), 35 pass on live; real models (MODEL=1): zoom3d 40, erase 35, dub 5, dublang 10. No app change |
| 2026-12-22 | Step 119: multi-camera editing (Make multi-camera clip in the Selection tab, lined up by sound or by their starts; Cameras tab with every camera's picture at the playhead; click or 1 to 9 to cut, also while playing; Changes this part; Sound from a camera all the way or the camera showing; Turn into ordinary clips) | multicam.mjs 33 checks (three ffmpeg cameras of one scene at 2, 0 and 7.3 s found within 0.02 s; first parts; pictures in step at 5, 1, 9, 13 s; tiles at the same moment; click, key and playing cuts; no picture refused; sound Camera 1 unbroken and each camera's own at its level; Changes this part; undo; exported MP4 shows the right cameras; a camera with another sound lines up by its start; reload; ordinary clips with the sound kept); 12 new unit tests (598); shortcuts, keymap, clipmenu, compound, blade, projectfile, replace, smoke, soundblend, audio, linkage, polish, firstload, extract pass |
| 2026-12-22 | Step 120: retouch several people (People section in the Retouch tab: Find people, Everyone or Person 1, 2, 3 shown by face; own amounts, looks or None per person; Same as everyone; a body for each person) | retouchpeople.mjs 20 checks (photo of two: both found, numbered from the left, faces shown; everyone's smoothing reaches both; None leaves Person 2 untouched; Slim face for Person 1 only; own settings start from everyone's and keep when everyone's change; Same as everyone; two bodies found and Wider shoulders for Person 1 only; reload keeps it all; video: two people found, same numbers as they move, only Person 1 smoothed in export frames); 7 new unit tests (605); bodyretouch wording checks updated; retouch, makeup, projectfile, together2, replace, smoke, multicam pass |
| 2026-12-22 | Step 121: dub into many more languages (Into: 19 languages, the 15 new ones spoken by Supertonic 3, about 400 MB the first time, said in the panel; scripts/fetch-models.mjs places it on a server too) | dublang.mjs: 28 checks with stand-ins (19 languages offered; German through the English-to-German model, spoken in German, German captions, the download note; Hindi from Spanish through English) and with the real models German, Italian and Russian dubbed, read correctly and heard back word for word by the speech model, Spanish unchanged (16); dub 30, tts 34, smoke 16 pass; dub unit tests updated (605). On clipora-6ti.pages.dev: dublang 28, dub 30, tts 34, smoke 16; real models German, Italian and Russian dubbed and heard back word for word. In the first live run Italian stopped once while listening (the note said a model could not be downloaded) and passed on the next run; the cause wasn't found, and the check now prints the reason if it happens again |
| 2026-12-22 | Step 122: work offline (service worker with the build's file list; Offline mark at the top; Settings > Offline: connection, Open without internet, AI tools offline with Save AI tools and Remove; offline notes for tools whose files aren't on the device) | offline.mjs 28 checks (first visit keeps 48 app files, AI engines not downloaded; offline reload opens Clipora, a new project, a video imported and shown, a 2-second MP4 exported with 60 frames, Generate captions says its files aren't there, project kept and reopened; the terms page opens offline and the legal pages link on online; Save AI tools shows progress and keeps all 35 files; offline the face finder finds the face; Remove keeps the app; inside another page no service worker); a new deploy checked by hand: the next visit gets the new page and both versions' files are kept; 5 new unit tests (610); retouch.mjs blocks service workers for its blocked face-finder check. 27 older check files run again with the service worker on (settings, legal, safety, firstload, hostready, threads, captions, tts, translate, vocals, cutout, smart cutout, blur, 3D zoom, AI remove, export formats, project file, together2 and more): all pass after one fix: the service worker held a big file back until it had stored it, so background blur's first run took 32 s instead of 3 s; it now passes the file on while storing it. hostready checks the service worker's file list. On clipora-6ti.pages.dev the legal pages' links stopped: Cloudflare Pages sends "terms.html" on to "terms" (and "index.html" to "/"), and a page can't be shown from a kept copy of such a sent-on answer, which would also have stopped Clipora opening offline there; copies are now kept plain, and offline.mjs and legal.mjs pass against a local server that sends pages on the same way (28 and 26). On clipora-6ti.pages.dev after the fix: offline 28, legal 26, smoke 16, settings 25, firstload 13, hostready 15, blurbg 16 pass |
| 2026-12-22 | Step 123: dub into Japanese and Korean (Into: 21 languages; Japanese and Korean through M2M-100, about 630 MB, and the third voice model; the panel names both downloads; Japanese captions in even pieces) | dublang.mjs: 32 checks with stand-ins (21 languages offered; Japanese through M2M-100 told both languages, spoken in Japanese, Japanese captions, the download note; Korean from French through English) and with the real models Japanese and Korean dubbed in two lines each, read correctly, captions of 15 to 20 characters, and heard back by the speech model (95% of the Japanese, all of the Korean); Spanish unchanged; dub 30, translate 29, smoke 16 pass; 4 new unit tests (614). On clipora-6ti.pages.dev: dublang 32, dub 30, offline 28, smoke 16; the first real-model run there was stopped by Hugging Face limiting downloads (it answered 429 after a day of test downloads from this machine), which showed the note said only that the model could not be downloaded; the AI tools now say the model site is limiting downloads and to try again in a few minutes (checked with a stand-in, dublang 33). Run again on the live site once the limit had passed: Japanese and Korean dubbed with the real models and heard back (74% of the Japanese, all of the Korean), 11 checks, and dublang 33 |
| 2026-12-22 | Step 124: dub into ten more languages (Into: 31 languages) | dublang.mjs: 35 checks with stand-ins (31 languages offered; Polish through M2M-100 told both languages, spoken in Polish, the download note) and with the real models Polish, Turkish and Greek dubbed in two lines each, read correctly and heard back by the speech model; one real-model run stopped at the voice's settings file while the model site was limiting downloads, which the voice engine didn't name, so its note said only that the file couldn't be downloaded; the voice engine now passes the reason on, so the note says to try again in a few minutes; unit tests updated (614). On clipora-6ti.pages.dev: dublang 35, dub 30, smoke 16; the first real-model run there met the download limit and showed the new note; a few minutes later Polish was dubbed with the real models and heard back. Twice a first visit straight after a deploy didn't open within 30 s and opened on the next try, as the host was still sending out the new files |
| 2026-12-22 | Step 125: full check of steps 117 to 124 on clipora-6ti.pages.dev | step files: dublang 35, dub 30, multicam 33, retouchpeople 20, offline 28; older files: tts 34, captions 60, translate 29, retouch 48, bodyretouch 30, makeup 26, projectfile 23, together 15, together2 13, replace 31, exportformats 34, settings 25, legal 26, safety 29, firstload 13, hostready 15, threads 4, fonts 25, stock 34, music 31, projects 37, smoke 16, blade 23, clipmenu 40, linkage 21, speed 44, audio 53, volumeline 30, fades 21, blurbg 19, cutout 32 (36 files, 1,027 checks); new together3.mjs 17 (also 17 locally); real models: dub 8, dublang 14 (Spanish, German, Japanese, Polish, heard back); 1,066 pass, none fail, no fix needed |
| 2026-12-22 | Step 126: translate captions into more languages (34 languages, each into every other; a note when the bigger model is needed) | translate.mjs 31 checks (all 34 languages can be picked; English to Spanish with the real model as before; Japanese to French through English; Romanian to English through M2M-100 told both languages, with the download note; English to Portuguese through the Romance model) and with MODEL=1 English captions into Japanese and Polish with the real M2M-100 (they read correctly; the Polish check's word list was widened); 4 new unit tests (618). The model site limited downloads for about ten minutes during the checks. On clipora-6ti.pages.dev: translate 31, captions 60, smoke 16, and with the real models 33 (Spanish, Japanese, Polish) |
| 2026-12-22 | Step 127: captions in Chinese and Thai (words joined with no spaces, lines by width, words timed one by one, even dub caption pieces; Chinese translations tidied) | new cjkcaptions.mjs 9 (Chinese and Thai words from the speech model make lines with no spaces that fit 32 letters' width; a sentence translated into Chinese is timed word by word); translate.mjs with MODEL=1 into Chinese and Thai with the real models (the Chinese model left a space between sentences and a half-width comma, now tidied); captions 60, translate 31, dub 30, dublang 35, transcript 36, keywords 22, wordanim 23, lyrics 30, captionexport 19, together3 17 pass; 9 new unit tests (627). On clipora-6ti.pages.dev: cjkcaptions 9, translate 31, captions 60, dub 30, smoke 16; the real-model run there was stopped by the model site's download limit, so the real Chinese and Thai translations were checked locally only |
| 2026-12-22 | Step 128: phone-sized layout (preview over the timeline, a tool row and slide-up panels, a wide layout for a phone on its side, touch to pick, move, trim, pan, pinch and scrub; Settings > Screen) | new phone.mjs 53 and exportsettings 51 (a 390 by 844 phone with touch: nothing past the edge, each tool's panel, Add text from a panel, a tap picks, a picked clip moves, a swipe pans without moving clips, a pinch zooms the timeline and not the page, the ruler scrubs, Edit shows the picked clip, play and export; an 844 by 390 phone on its side; a computer window keeps its layout and switches when narrowed; Settings > Screen); safety.mjs now checks the notice at 300 by 600 and no notice at 800 by 600; 33 older files pass (883 checks: smoke, safety, settings, polish, blade, canvas, timeline, keyframes, volume line, fades, transitions, shortcuts, templates, together 1 to 3, offline, layout, text, stickers, effects, multicam, fuzz and more); the export window wraps its choices to fit a phone; 6 new unit tests (633). On clipora-6ti.pages.dev: phone 53, safety 30, smoke 16, exportsettings 51, settings 25, offline 28, hostready 15 pass (the first phone run timed out opening the editor right after the deploy and passed on the next run) |
| 2026-12-23 | Step 129: full check of steps 126 to 128 on clipora-6ti.pages.dev | step files: translate 31, cjkcaptions 9, phone 53; older files: captions 60, dub 30, dublang 35, transcript 36, keywords 22, wordanim 23, lyrics 30, captionexport 19, together3 17, safety 30, smoke 16, exportsettings 51, settings 25, offline 28, hostready 15, text 21, stickers 43, effects 37, templates 35, projects 37, shortcuts 49, polish 31, blade 23, canvas 14, clipmenu 40, fades 21, keyframes 14, volumeline 30, linkage 21, switchtrack 19, skim 26, track 26, transitions 28, together 15, together2 13, layout 47, livefixes 7, beatsync 35, multicam 33, scroll 29, guides 28, keymap 35, fuzz 10, tts 34 (1,331 checks in 47 files; exportsettings, stickers, clipmenu and settings timed out or missed a timing check while three browsers ran at once and passed when run again); real models: translate into Chinese, Thai and Japanese (34), dubs into Spanish, Japanese and Polish heard back (13); new together4.mjs 24 on a phone. One fix: notes over the timeline caught the next tap on a phone; they now let taps and clicks through. After the fix went live: together4 24, phone 53, smoke 16 pass on clipora-6ti.pages.dev. |
| 2026-12-23 | Step 130: install as an app (Install app button and Settings > App, the browser's prompt or the steps for each browser, shortcuts, opening .clipora files, no button inside another page) | new installapp.mjs 32 (the app file's name, window, id, shortcuts, file handling and icons; Chromium's installability report; the prompt kept for Clipora's button, shown, accepted and turned down; the steps for Chrome without a prompt, an iPhone and Firefox on a computer; the installed app with no button and Settings saying so; the shortcuts opening a 9:16 project and the sample; a .clipora file opened with the app; nothing inside another page); 5 new unit tests (638); older files: smoke 16, projects 37, settings 25, offline 28, hostready 15, safety 30, phone 53, together4 24, legal 26, templates 35, keymap 35, shortcuts 49, projectfile 23, firstload 13 pass. On clipora-6ti.pages.dev: installapp 32 (Chromium reports nothing stopping Clipora installing), smoke 16, offline 28, phone 53, firstload 13, hostready 15, legal 26 pass |
| 2026-12-23 | Step 131: captions fit 9:16 video (fitting on a shape change, two-line split at word breaks, safe area clear of phone app bars, one-step undo, shorter and higher captions in tall frames, Fit text to frame) | new fit916.mjs 23 (a 16:9 project with captions in English and Chinese and a title near the edge switched to 9:16: everything inside the safe area, three captions split onto two lines, the Chinese one between words, sizes and word times kept, the title's movement shifted as a whole, captions above the bottom fifth, the note; undo and redo; back to 16:9; captions made in 9:16; Fit text to frame); 8 new unit tests (646); 27 older files pass (760 checks: captions 60, cjkcaptions 9, translate 31, dub 30, dublang 35, lyrics 30, wordanim 23, keywords 22, captionexport 19, transcript 36, text 21, texttemplates 48, layout 47, reframe 19, shorts 33, smoke 16, polish 31, templates 35, canvas 14, together3 17, together4 24, keyframes 14, bubble 32, wordart 32, scroll 29, settings 25, offline 28). On clipora-6ti.pages.dev: fit916 23, captions 60, cjkcaptions 9, smoke 16, hostready 15, offline 28 pass |
| 2026-12-23 | Step 132: share to phone apps (Share video and Share per file, the share sheet with name, type and title, notes for cancelled and refused shares, nothing without a share sheet or inside another page, export window fitted to a phone) | new share.mjs 15 (a phone with a share sheet standing in: Share video as the main button, a Share per file, the MP4 sent whole with its name, type and the project's name as title, the cover on its own, cancelled and refused shares, the buttons inside the phone's window; a computer with a share sheet keeps Save as the main button; no share sheet, no Share buttons; inside another page the sheet is closed off); 2 new unit tests (648); older files pass (322 checks: exportsettings 51, exportformats 34, captionexport 19, cover 28, smoke 16, phone 53, together4 24, together3 17, installapp 32, fit916 23, settings 25). On clipora-6ti.pages.dev: share 15, smoke 16, exportsettings 51, hostready 15, offline 28 pass |
| 2026-12-24 | Step 133: AI models on your own storage (Settings > AI models with a check of each tool's model and the CORS policy, every AI worker loading from the storage address with Hugging Face for what's missing, an m2m set in the download script, docs/MODELS.md with the R2 steps) | new modelstore.mjs 25 (stand-in storage at models.test: addresses turned down with reasons, the address kept and cleaned, 11 tools listed with 2 present, the 62 pairs counted, large files checked by headers, Hugging Face not asked; a storage the page can't read; the CORS policy with this site; 3D zoom asks the storage for every file and not Hugging Face, and with the real files the depth model ran from it in 5.4 s; AI remove falls back to Hugging Face for a missing model; Stop using it); 5 new unit tests (653); older files pass (571 checks: smoke 16, settings 25, installapp 32, offline 28, erase 37, zoom3d 36, smartcutout 41, cutout 32, captions 60, translate 31, tts 34, dub 30, vocals 39, speechmodel 6, phone 53, safety 30, legal 26, share 15). On clipora-6ti.pages.dev: modelstore 25 (the real depth model ran from the stand-in storage in 6.0 s), smoke 16, settings 25, hostready 15, offline 28, erase 37, zoom3d 36 pass (182) |
| 2026-12-24 | Step 134: Windows desktop app (desktop/ Electron app serving the editor as app://clipora/, offline, .clipora files at start and from a second launch, Save dialog, recording permissions, links in the browser, Settings notes; GitHub Actions workflow for the Windows installer; docs/DESKTOP.md) | new desktop.mjs 18 on the packaged app (window and address, cross-origin isolated, the bridge and nothing more, no Install button, Settings > App and Offline, plays, a 480p H.264 export saved as an MP4, a .clipora file saved, a web link and a page leaving kept out, a second launch hands over its file and closes, started with the file it opens the project, opens with no connection, and the real 3D zoom model downloaded and ran in 4.9 s); serve.test.cjs 4 (the file server keeps to its folder); older files pass (234 checks: smoke 16, settings 25, installapp 32, offline 28, modelstore 24, safety 30, phone 53, legal 26). On clipora-6ti.pages.dev: smoke 16, settings 25, installapp 32, offline 28, modelstore 24, hostready 15 pass (140); the website is unchanged for browsers. At AJ's word GitHub Actions built the installer on Windows (run 51509844169, 2 min 35 s: 653 unit tests and the file server's 4 pass, Clipora-Setup-0.2.0.exe with its uninstaller, artifact 122 MB zipped, kept until 2027-01-23) |
| 2026-12-24 | Step 135: the desktop app updates itself (updates.cjs with electron-updater: check 15 s after opening and every 4 hours, quiet download, Restart to update bar and Later, Settings > App > Updates with Check for updates, plain reasons for a failed check; v tag publishes a release with latest.yml; desktop version 0.3.0) | new desktopupdate.mjs 13 on the packaged app (GitHub stood in: a newer version found and downloaded on its own, the bar with Restart to update and Later, Settings shows it ready, Restart closes and hands over to the installer; nothing newer says so; a failed automatic check stays quiet and one asked for says there's no connection; a copy that isn't installed says it doesn't update itself); updates.test.cjs 1 and serve.test.cjs 4; desktop.mjs 17 still pass; older website files pass (131 checks: smoke 16, settings 25, installapp 32, offline 28, safety 30). On clipora-6ti.pages.dev: smoke 16, settings 25, installapp 32, offline 28 pass (101). The first release, v0.3.0, waits on AJ's yes, as a release is public while the repository is |
| 2026-12-24 | Step 136: Mac desktop app (Mac menus with Edit, open-file from Finder, camera and microphone usage notes, dmg for arm64 and x64 ad-hoc signed, Open Releases on Mac; workflow Desktop apps builds and checks Windows then Mac and publishes both; desktop version 0.4.0) | on Linux: desktop.mjs 17, desktopupdate.mjs 13 (its last check now also covers the Mac and installed-Windows cases), node tests 5; on GitHub's own machines (run 51524652413, 12.5 min): Windows 30 (desktop 17 and desktopupdate 13, including the real updater asking GitHub and finding nothing newer than 0.4.0, and a 480p H.264 export in 12.1 s) and Mac with an Apple chip 30 (export in 5.4 s, Open Releases shown); artifacts Clipora-Setup-windows 122 MB and Clipora-mac 279 MB (both disk images). On clipora-6ti.pages.dev: smoke 16, settings 25, installapp 32, offline 28 pass (101). |
| 2026-12-24 | Step 137: full check of steps 130 to 136 (one fix: legal/licences.html rebuilt from NOTICE.md, which gained the desktop apps' notices in step 135) | on clipora-6ti.pages.dev before the fix, 944 pass in 32 files with one fail (legal: the licences page carries every notice): smoke 16, settings 25, safety 30, legal 25 of 26, hostready 15, offline 28, installapp 32, fit916 23, share 15, modelstore 24, phone 53, together4 24, together3 17, captions 60, cjkcaptions 9, translate 31, tts 34, dub 30, exportsettings 51, exportformats 34, captionexport 19, cover 28, text 21, texttemplates 48, canvas 14, reframe 19, shorts 33, layout 47, projectfile 23, projects 37, record 35, teleprompter 44; new together5.mjs 15 on a phone (locally, with the real depth files in stand-in storage); after the fix on clipora-6ti.pages.dev: legal 26 and together5 15 (one test fix: it now waits for the editor before checking the phone layout); desktop checks on GitHub's machines (run 51538899090, 24 min): Windows 30 and Mac 30; on Windows 3 of 7 app starts hung past 90 s and started on the second try (the first run, 51537781808, stopped on such a hang), so desktop.mjs and desktopupdate.mjs now try a start twice |
| 2026-12-24 | Step 138: desktop start time (startup log of each stage in main.cjs, desktopstart.mjs, start time a check on Windows and Mac, the checks' start gives up after 30 s and retries up to three times with the app's log shown, spell-check off so no dictionary download at start) | GitHub run 51600496461: Windows 24 starts (12 as a person, 12 as the checks; 12 more with --disable-gpu), all within 1.3 s, first open 1.0 s; Mac 8 starts within 1.4 s; the checks' start hung once while the app had loaded. After the fix, run 51605406759: Windows 33 (desktopstart 3, desktop 17, desktopupdate 13; one stuck test start, where the app's log showed it loaded in 0.73 s, was retried after 30 s); the Mac job was cancelled twice by GitHub before it started ("The job was not acquired by Runner of type hosted"; GitHub noted capacity constraints for macOS arm64), so the Mac figures are from run 51600496461 |
| 2026-12-24 | Step 139: publishing desktop 0.4.0 (publish step makes the release once with gh and uploads the checked files; no electron-builder publish) | Run 51643181824 try 1: Windows checks passed, publish failed 422 already_exists (two release creates at once); AJ's rerun: Windows passed and published. Release v0.4.0 checked: Clipora-Setup-0.4.0.exe 128,013,943 bytes, its sha512 matches latest.yml (version 0.4.0), blockmap present, tag at 36060aa, newest release is v0.4.0. Mac part (started 19:11 after waiting for a GitHub Mac machine): 33 of 33 passed (desktopstart 3, slowest start 1.8 s; desktop and desktopupdate), and both disk images were added: Clipora-0.4.0-mac-arm64.dmg 142,899,730 bytes and Clipora-0.4.0-mac-x64.dmg 150,675,520 bytes. Workflow YAML parses |
| 2026-12-24 | Step 140: Android app (mobile/: Capacitor 8 app, ClipFiles plugin for Downloads and the share sheet, isolation headers, Clipora icon and start screen; platform/android.ts; chunkPlan in core; android.yml builds and checks on an emulator) | GitHub run 51666016675 on an Android 14 emulator (WebView 113): android.mjs 17 of 17 (opens from its own files, knows it's the app, WebCodecs, no service worker, no Install button, Settings > App and Offline, camera-only Record, plays, export 93.2 s at 480p saved as Project 1.mp4 4126 KB in Downloads > Clipora, the note says where, Share opens Android's chooser, Back returns, Project 1.clipora saved, web links leave the app, no page errors). Earlier runs found the WebView doesn't isolate the page even with the headers (the AI tools run on one core there) and that Downloads renamed .clipora to .clipora.zip (fixed). In Chromium with a stand-in app: android 14 of 14; smoke 16, settings 25, record 35, share 15, installapp 32, offline 28; the same 151 on the live site after deploy (d975fbf); core 657 unit tests |
| 2026-12-25 | Step 141: Android release key (signing from the repository's secrets in android.yml, a check-only key until they exist; release checks in android-ci.sh; Settings > App says test or release build) | GitHub run 51720245795 on the Android 14 emulator: 24 of 24 (android.mjs 18, including the new test-build line in Settings; then the release build installs and opens at version code 500, isn't debuggable, a newer build with the same key installs over it to 501 and opens, and the test build is refused: INSTALL_FAILED_UPDATE_INCOMPATIBLE, signatures don't match). Two earlier runs fixed the check: apksigner's folder, the emulator making every WebView inspectable (so the app's own debuggable flag is checked), and allowing the downgrade so only the key decides. android.mjs in Chromium with a stand-in app 15 of 15 |
| 2026-12-25 | Step 142: iPhone app (mobile/ios Capacitor 8 app, ClipFiles.swift, nativeApp.ts shared with Android, ios.yml with simulator self-check and an unsigned device build; video encoding tries each codec form quickly and stops waiting on a silent encoder) | GitHub run 51776817823, iPhone 17 Pro simulator on the Intel Mac: 19 of 19 (ios-selfcheck 16, Documents checks 3). Earlier runs: a Swift build error, the High profile H.264 encoder stalling (sample and export waited for ever), H.264 in its usual form stalling where raw worked, three runs cancelled for lack of Apple-chip Macs, a unit-test timing the Intel Mac misses (left to the other workflows). Here: encoderstall 8 of 8, exportformats 34, exportsettings 51, smoke 16, settings 25, record 35, share 15, android (Chromium, stand-in app) 15; core 657 unit tests |

## Step register

Generated from git: every commit that built a step.

<!-- steps:start -->
| Step | What | Date (UTC) | Commit |
| --- | --- | --- | --- |
| 1 | keyframes | 2026-12-14 18:38 | caa6294 |
| 2 | on-canvas editing in the player | 2026-12-14 18:42 | ee27884 |
| 3 | text styling | 2026-12-14 19:00 | e39ce36 |
| 4 | animations | 2026-12-14 19:10 | a15844c |
| 5 | transitions | 2026-12-14 19:24 | b13c811 |
| 6 | filters and Adjust | 2026-12-14 19:42 | 8fe7a2b |
| 7 | video effects on their own track, plus filter and adjustment layers | 2026-12-14 20:00 | 7fb7e77 |
| 8 | masks with six shapes, feather, invert and on-canvas handles | 2026-12-14 20:18 | fcff697 |
| 9 | chroma key with a colour picker, shadow, edge feather and spill | 2026-12-14 20:40 | 740d697 |
| 10 | speed and speed curves | 2026-12-14 21:03 | 19f9053 |
| 11 | audio tools | 2026-12-14 22:18 | 298ff57 |
| 12 | stickers | 2026-12-14 22:32 | 1ac311d |
| 13 | timeline power tools | 2026-12-14 23:09 | e846e9d |
| 14 | crop, turn and backgrounds | 2026-12-14 23:28 | 36948b6 |
| 15 | export settings | 2026-12-14 23:50 | 4fed26e |
| 16 | keyboard shortcuts | 2026-12-15 00:11 | 15899f6 |
| 17 | split screen and picture in picture | 2026-12-15 00:43 | ba77fad |
| 18 | templates | 2026-12-15 01:14 | 3065394 |
| 19 | remove background | 2026-12-15 01:53 | e9f7f78 |
| 20 | auto reframe | 2026-12-15 02:33 | ec51fe5 |
| 21 | retouch | 2026-12-15 03:00 | f126935 |
| 22 | stabilize, motion blur, smooth slow motion | 2026-12-15 03:35 | c0d0b9d |
| 23 | auto captions and caption editing | 2026-12-15 22:39 | adaae23 |
| 25 | animated text templates | 2026-12-15 23:18 | 7da22a8 |
| 26 | sound effects library | 2026-12-15 23:57 | 7207318 |
| 27 | beat sync | 2026-12-16 00:32 | 4bd9029 |
| 28 | keyframe curve editor | 2026-12-16 01:02 | 8178beb |
| 29 | HSL for eight colours | 2026-12-16 01:36 | 6ece9d1 |
| 30 | colour curves | 2026-12-16 02:10 | 94bdd0f |
| 31 | LUTs | 2026-12-16 02:40 | c865899 |
| 32 | auto ducking | 2026-12-16 03:11 | 91a477d |
| 23 | check auto captions with the real speech model | 2026-12-16 04:06 | d2d4dab |
| 24 | text to speech | 2026-12-16 04:06 | 7dbb1a5 |
| 33-34 | remove silences and compound clips | 2026-12-16 05:01 | 5830a01 |
| 35 | motion tracking | 2026-12-17 03:46 | 4f885ea |
| 36 | scene detection | 2026-12-17 04:21 | d7c7885 |
| 37 | screen and camera recording | 2026-12-17 05:07 | ccdce46 |
| 38 | auto adjust and colour match | 2026-12-17 05:07 | b225922 |
| 39 | video quality (reduce noise, remove flicker, enhance) | 2026-12-17 05:07 | 210dc46 |
| 40 | mosaic and blur on part of the picture, able to follow tracking | 2026-12-17 05:17 | 9cd41be |
| 41 | your own fonts | 2026-12-17 05:58 | 5df6bce |
| 42 | edit by transcript and remove filler words | 2026-12-17 06:43 | e4f27cc |
| 43 | lyrics with karaoke captions | 2026-12-17 06:43 | 4a6e04c |
| 44 | translate captions and bilingual captions | 2026-12-17 07:33 | 6a3fb04 |
| 45 | vocal isolation, split voice from music | 2026-12-17 07:34 | 85a9057 |
| 46 | relight, add a light to a person or scene | 2026-12-17 08:23 | 781f6b4 |
| 47 | smart cutout, click an object to cut it out | 2026-12-17 09:24 | 1391604 |
| 48 | proxy media for heavy clips | 2026-12-17 22:21 | 460cef7 |
| 49 | safe zone and grid guides, save a still frame | 2026-12-17 22:21 | 41baaf4 |
| 50 | right-click menu and copy/paste attributes | 2026-12-18 06:50 | b7ef912 |
| 51 | colour wheels (lift, gamma, gain, offset) | 2026-12-18 07:01 | 266d0c3 |
| 52 | extract audio from a video | 2026-12-18 07:11 | c09aeb4 |
| 53 | blend modes for overlay clips | 2026-12-18 08:19 | 136688c |
| 54 | text bubbles (11 shapes behind a text, in preview and export) | 2026-12-18 08:49 | d033156 |
| 55 | word art (gradient fills, second outline, 3D side, 12 styles) | 2026-12-18 10:28 | cbb446d |
| 56 | animated pictures (GIF, WebP, APNG) play on the timeline | 2026-12-18 11:18 | 3745c69 |
| 57 | auto edit — cut clips to a song's beats in a style | 2026-12-18 11:42 | 43f1eb0 |
| 58 | equalizer and balance; arrow keys stay with a focused slider | 2026-12-18 12:03 | 2e8cb03 |
| 59 | project files (.clipora) to move a project with its media and fonts | 2026-12-18 12:27 | bfb52d1 |
| 60 | enhance voice | 2026-12-18 12:37 | 0f6877a |
| 61 | music library of 14 own tracks with beats marked | 2026-12-18 13:29 | 6ebcb62 |
| 62 | media library of moving backgrounds, overlays and a countdown | 2026-12-18 13:43 | 296c315 |
| 63 | long video to shorts | 2026-12-18 14:05 | 708180b |
| 64 | cover editor | 2026-12-18 14:32 | 451219d |
| 65 | brand kit | 2026-12-18 15:05 | e3a9e84 |
| 66 | linked clips | 2026-12-18 15:26 | c203495 |
| 67 | preview axis | 2026-12-18 15:41 | dc6cdc7 |
| 68 | settings window | 2026-12-18 16:09 | 0241721 |
| 69 | projects list | 2026-12-18 16:22 | ec99589 |
| 70 | your own keyboard shortcuts | 2026-12-18 16:36 | 65f9cec |
| 71 | split tool | 2026-12-18 16:49 | fd932e9 |
| 72 | stylize | 2026-12-18 17:05 | 697f243 |
| 73 | upscale | 2026-12-19 02:33 | f1cc1d7 |
| 74 | volume line on timeline clips | 2026-12-19 03:30 | 08d4299 |
| 75 | export captions as subtitle files | 2026-12-19 03:49 | 3d0ccde |
| 76 | fade handles on timeline clips | 2026-12-19 04:06 | 2cd5ef1 |
| 77 | makeup in Retouch | 2026-12-19 04:31 | 1cd7c41 |
| 78 | key words in captions | 2026-12-19 05:40 | 798c450 |
| 79 | word-by-word caption animation | 2026-12-19 06:13 | 8de6c78 |
| 80 | audio visualizer | 2026-12-19 06:54 | 0babcce |
| 81 | pan and zoom for photos | 2026-12-19 08:04 | 5077d4f |
| 82 | sound level meters | 2026-12-19 09:08 | 8001a46 |
| 83 | scrolling text (credits and tickers) | 2026-12-19 09:32 | 37244bd |
| 84 | style chosen words inside a text | 2026-12-19 13:22 | 8820d69 |
| 85 | draw your own mask shape (pen mask) | 2026-12-19 14:14 | b932118 |
| 86 | copy and paste keyframes | 2026-12-19 16:55 | 9cd87c8 |
| 87 | replace clip | 2026-12-20 03:15 | bfc8a29 |
| 88 | preview a file and mark the part to add | 2026-12-20 03:47 | c220978 |
| 89 | sound blends across transitions | 2026-12-20 04:24 | 51c35bb |
| 90 | vibrance, whites, blacks, brilliance and clarity in Adjust | 2026-12-20 04:42 | 760f322 |
| 91 | fit a song to the video's length | 2026-12-20 05:04 | 9fec85a |
| 92 | switch a clip between the main track and an overlay | 2026-12-20 05:29 | f948268 |
| 95 | ready for Cloudflare Pages and Workers | 2026-12-20 06:01 | fd39fe2 |
| 96 | record register and STATUS.md | 2026-12-20 06:09 | 5bb3f8c |
| 97 | crash safety | 2026-12-20 06:21 | 070125a |
| 98 | faster first load | 2026-12-20 06:40 | 818a9d4 |
| 99 | terms, privacy and licences pages | 2026-12-20 06:51 | a9fbf45 |
| 100 | full check of every step | 2026-12-20 08:02 | 32bd70f |
| 101 | final readiness, MVP complete in code | 2026-12-20 08:14 | 6cdbaa1 |
| 102 | 3D zoom for photos | 2026-12-20 11:53 | eb897c8 |
| 103 | AI remove | 2026-12-20 12:36 | 26b7327 |
| 104 | remove moving objects | 2026-12-20 17:15 | 6b0074e |
| 105 | faster AI tools | 2026-12-21 02:55 | 7392414 |
| 106 | MOV, MP3 and FLAC export | 2026-12-21 04:03 | 55161d5 |
| 107 | teleprompter | 2026-12-21 04:48 | 61c55cc |
| 108 | velocity edit | 2026-12-21 05:13 | b02b0ec |
| 109 | beat zoom and flash | 2026-12-21 09:15 | 1f4493a |
| 110 | dub into English | 2026-12-21 10:01 | e1a6cbc |
| 111 | full check of steps 102 to 110 | 2026-12-21 10:40 | 95b8d27 |
| 112 | glitch on the beat | 2026-12-21 11:36 | 0dac110 |
| 113 | body retouch | 2026-12-21 12:44 | ca7a375 |
| 114 | blur the background | 2026-12-21 13:19 | 9254743 |
| 115 | text on the beat | 2026-12-21 13:47 | e764732 |
| 116 | full check of steps 112 to 115 | 2026-12-21 14:29 | cc8a914 |
| 117 | dub into more languages | 2026-12-21 18:35 | 50295f1 |
| 118 | full check of every step | 2026-12-21 20:20 | 950c4da |
| 119 | multi-camera editing | 2026-12-22 03:01 | da3b12b |
| 120 | retouch several people | 2026-12-22 04:18 | e173ee8 |
| 121 | dub into many more languages | 2026-12-22 15:58 | dfecf34 |
| 121 | live check results; dub check prints why a dub stops | 2026-12-22 16:07 | 421f594 |
| 122 | work offline | 2026-12-22 16:38 | 16eee90 |
| 122 | pass big files on while storing them; hostready checks the service worker | 2026-12-22 17:16 | 7cfba28 |
| 122 | keep plain copies of pages the host sends on, so legal links and offline start work on Cloudflare Pages | 2026-12-22 17:33 | 3511c36 |
| 122 | live check results | 2026-12-22 17:39 | 80a625d |
| 123 | dub into Japanese and Korean | 2026-12-22 18:10 | 613a88a |
| 123 | live check results | 2026-12-22 18:21 | a6e4781 |
| 124 | dub into ten more languages | 2026-12-22 18:32 | 1c30eb8 |
| 124 | live check results | 2026-12-22 18:43 | 481ea66 |
| 125 | full check of steps 117 to 124 on the live site | 2026-12-22 19:33 | 15001a2 |
| 126 | translate captions into more languages | 2026-12-22 19:51 | f9cd2e2 |
| 126 | live check results | 2026-12-22 19:58 | ce39aea |
| 127 | captions in Chinese and Thai | 2026-12-22 20:23 | 5e6f25e |
| 127 | live check results | 2026-12-22 20:29 | 878001d |
| 128 | phone-sized layout | 2026-12-22 21:42 | 0948974 |
| 128 | live check results | 2026-12-22 21:55 | b01ec9e |
| 129 | full check of steps 126 to 128 on the live site | 2026-12-23 02:22 | ada8eac |
| 129 | live check results | 2026-12-23 02:31 | 9a04d46 |
| 130 | install as an app | 2026-12-23 09:35 | be2db80 |
| 130 | live check results | 2026-12-23 09:48 | 85441d4 |
| 131 | captions fit 9:16 video | 2026-12-23 10:36 | 21a4ee5 |
| 131 | live check results | 2026-12-23 10:43 | 526359a |
| 132 | share to phone apps | 2026-12-23 11:26 | 6a594fa |
| 132 | live check results | 2026-12-23 11:37 | 0bf7411 |
| 133 | AI models on your own storage | 2026-12-24 03:55 | 344cb5f |
| 133 | live check results | 2026-12-24 04:01 | 0598abb |
| 134 | Windows desktop app | 2026-12-24 04:23 | c9b9fcd |
| 134 | live check results | 2026-12-24 04:30 | eaf5b69 |
| 134 | Windows installer built on GitHub | 2026-12-24 04:35 | 83cb6fc |
| 135 | the desktop app updates itself | 2026-12-24 04:52 | 5db71bf |
| 135 | live check results | 2026-12-24 04:58 | 391dd0c |
| 135 | v0.3.0 published; workflow makes the release tag first | 2026-12-24 05:59 | 0c9a2dd |
| 136 | Mac desktop app | 2026-12-24 06:13 | fd88514 |
| 136 | checked on real Windows and Mac machines | 2026-12-24 06:26 | 953d8e2 |
| 136 | live check results | 2026-12-24 06:33 | 36b0483 |
| 137 | full check of steps 130 to 136 | 2026-12-24 07:38 | 5f24ba6 |
| 137 | results | 2026-12-24 08:10 | 206efaf |
| 138 | desktop start time | 2026-12-24 15:13 | 70140f1 |
| 139 | publish the checked desktop files once with gh | 2026-12-24 19:03 | 032ec9f |
| 140 | Android app | 2026-12-24 20:19 | 06296a7 |
| 141 | Android release key | 2026-12-25 03:38 | 3294310 |
| 142 | iPhone app | 2026-12-25 08:28 | b3f8f14 |
| 143 | Firefox and Safari, written up in STATUS.md, docs/BROWSERS.md and the roadmap | 2026-12-25 16:33 | ac37b40 |
| 144 | full check in Chrome, Firefox and Safari written up (STATUS.md, docs/BROWSERS.md, roadmap) | 2026-12-26 11:43 | 588b2e8 |
| 145 | the last faults in Chrome and Firefox written up (STATUS.md, docs/BROWSERS.md, roadmap) | 2026-12-26 13:49 | 1ea9584 |
| 146 | Firefox's play start written up (STATUS.md, docs/BROWSERS.md, roadmap); sync check allows Firefox's next-frame drawing | 2026-12-26 15:22 | 31fdad5 |
| 147 | photo collage written up (STATUS.md, roadmap) | 2026-12-26 16:01 | db99bb9 |
| 148 | collage shapes written up (STATUS.md, roadmap) | 2026-12-26 16:57 | 791c61d |
<!-- steps:end -->

## Commit log

Generated from git: every commit, oldest first.

<!-- commits:start -->
| Date (UTC) | Commit | Change |
| --- | --- | --- |
| 2026-12-14 17:54 | c46df33 | First version of the Clipora browser video editor |
| 2026-12-14 18:30 | f4e61f9 | Foundation: rebuild Clipora as a TypeScript app |
| 2026-12-14 18:38 | caa6294 | Step 1: keyframes |
| 2026-12-14 18:42 | ee27884 | Step 2: on-canvas editing in the player |
| 2026-12-14 18:49 | 999f075 | Keep typed text when clicking the preview |
| 2026-12-14 19:00 | e39ce36 | Step 3: text styling |
| 2026-12-14 19:10 | a15844c | Step 4: animations |
| 2026-12-14 19:24 | b13c811 | Step 5: transitions |
| 2026-12-14 19:42 | 8fe7a2b | Step 6: filters and Adjust |
| 2026-12-14 20:00 | 7fb7e77 | Step 7: video effects on their own track, plus filter and adjustment layers |
| 2026-12-14 20:18 | fcff697 | Step 8: masks with six shapes, feather, invert and on-canvas handles |
| 2026-12-14 20:40 | 740d697 | Step 9: chroma key with a colour picker, shadow, edge feather and spill |
| 2026-12-14 21:03 | 19f9053 | Step 10: speed and speed curves |
| 2026-12-14 22:18 | 298ff57 | Step 11: audio tools |
| 2026-12-14 22:32 | 1ac311d | Step 12: stickers |
| 2026-12-14 23:09 | e846e9d | Step 13: timeline power tools |
| 2026-12-14 23:28 | 36948b6 | Step 14: crop, turn and backgrounds |
| 2026-12-14 23:50 | 4fed26e | Step 15: export settings |
| 2026-12-15 00:11 | 15899f6 | Step 16: keyboard shortcuts |
| 2026-12-15 00:43 | ba77fad | Step 17: split screen and picture in picture |
| 2026-12-15 01:14 | 3065394 | Step 18: templates |
| 2026-12-15 01:53 | e9f7f78 | Step 19: remove background |
| 2026-12-15 02:33 | ec51fe5 | Step 20: auto reframe |
| 2026-12-15 03:00 | f126935 | Step 21: retouch |
| 2026-12-15 03:35 | c0d0b9d | Step 22: stabilize, motion blur, smooth slow motion |
| 2026-12-15 22:39 | adaae23 | Step 23: auto captions and caption editing |
| 2026-12-15 23:18 | 7da22a8 | Step 25: animated text templates |
| 2026-12-15 23:57 | 7207318 | Step 26: sound effects library |
| 2026-12-16 00:32 | 4bd9029 | Step 27: beat sync |
| 2026-12-16 01:02 | 8178beb | Step 28: keyframe curve editor |
| 2026-12-16 01:03 | 48eb6ec | Roadmap: correct the step 28 log entry |
| 2026-12-16 01:36 | 6ece9d1 | Step 29: HSL for eight colours |
| 2026-12-16 02:10 | 94bdd0f | Step 30: colour curves |
| 2026-12-16 02:40 | c865899 | Step 31: LUTs |
| 2026-12-16 03:11 | 91a477d | Step 32: auto ducking |
| 2026-12-16 04:06 | d2d4dab | Step 23: check auto captions with the real speech model |
| 2026-12-16 04:06 | 7dbb1a5 | Step 24: text to speech |
| 2026-12-16 05:01 | 5830a01 | Steps 33-34: remove silences and compound clips |
| 2026-12-16 07:29 | ea10adc | Polish P1: layout fixes and steady-sound silence fix |
| 2026-12-16 22:38 | a89cbec | Polish P2: speed for long timelines, autosave and the sample project |
| 2026-12-16 22:49 | a6d263a | Polish P3: random editing run with undo, and a steadier motion check |
| 2026-12-16 23:32 | 2253212 | Polish P4: second look at layout |
| 2026-12-17 03:46 | 4f885ea | Step 35: motion tracking |
| 2026-12-17 04:21 | d7c7885 | Step 36: scene detection |
| 2026-12-17 05:07 | ccdce46 | Step 37: screen and camera recording |
| 2026-12-17 05:07 | b225922 | Step 38: auto adjust and colour match |
| 2026-12-17 05:07 | 210dc46 | Step 39: video quality (reduce noise, remove flicker, enhance) |
| 2026-12-17 05:17 | 9cd41be | Step 40: mosaic and blur on part of the picture, able to follow tracking |
| 2026-12-17 05:58 | 5df6bce | Step 41: your own fonts |
| 2026-12-17 06:43 | e4f27cc | Step 42: edit by transcript and remove filler words |
| 2026-12-17 06:43 | 4a6e04c | Step 43: lyrics with karaoke captions |
| 2026-12-17 07:33 | 6a3fb04 | Step 44: translate captions and bilingual captions |
| 2026-12-17 07:34 | 85a9057 | Step 45: vocal isolation, split voice from music |
| 2026-12-17 08:23 | 781f6b4 | Step 46: relight, add a light to a person or scene |
| 2026-12-17 09:24 | 1391604 | Step 47: smart cutout, click an object to cut it out |
| 2026-12-17 22:21 | 460cef7 | Step 48: proxy media for heavy clips |
| 2026-12-17 22:21 | 41baaf4 | Step 49: safe zone and grid guides, save a still frame |
| 2026-12-18 06:44 | 11c7dca | Speed, rendering and accuracy pass |
| 2026-12-18 06:50 | b7ef912 | Step 50: right-click menu and copy/paste attributes |
| 2026-12-18 07:01 | 266d0c3 | Step 51: colour wheels (lift, gamma, gain, offset) |
| 2026-12-18 07:11 | c09aeb4 | Step 52: extract audio from a video |
| 2026-12-18 08:19 | 136688c | Step 53: blend modes for overlay clips |
| 2026-12-18 08:49 | d033156 | Step 54: text bubbles (11 shapes behind a text, in preview and export) |
| 2026-12-18 10:28 | cbb446d | Step 55: word art (gradient fills, second outline, 3D side, 12 styles) |
| 2026-12-18 10:53 | 6e2a095 | Ready for a server: own models folder, Docker and nginx setup, app icon and manifest |
| 2026-12-18 11:18 | 3745c69 | Step 56: animated pictures (GIF, WebP, APNG) play on the timeline |
| 2026-12-18 11:42 | 43f1eb0 | Step 57: auto edit — cut clips to a song's beats in a style |
| 2026-12-18 12:03 | 2e8cb03 | Step 58: equalizer and balance; arrow keys stay with a focused slider |
| 2026-12-18 12:27 | bfb52d1 | Step 59: project files (.clipora) to move a project with its media and fonts |
| 2026-12-18 12:37 | 0f6877a | Step 60: enhance voice |
| 2026-12-18 12:38 | fcaaee7 | Roadmap: step 60 enhance voice |
| 2026-12-18 13:29 | 6ebcb62 | Step 61: music library of 14 own tracks with beats marked |
| 2026-12-18 13:43 | 296c315 | Step 62: media library of moving backgrounds, overlays and a countdown |
| 2026-12-18 14:05 | 708180b | Step 63: long video to shorts |
| 2026-12-18 14:06 | f64c84e | Roadmap: step 63 long video to shorts done |
| 2026-12-18 14:32 | 451219d | Step 64: cover editor |
| 2026-12-18 14:32 | 724be2b | Roadmap: step 64 cover editor done |
| 2026-12-18 15:05 | e3a9e84 | Step 65: brand kit |
| 2026-12-18 15:06 | a8ea22c | Roadmap: step 65 brand kit done |
| 2026-12-18 15:26 | c203495 | Step 66: linked clips |
| 2026-12-18 15:28 | b04e72a | Roadmap: step 66 linked clips done |
| 2026-12-18 15:41 | dc6cdc7 | Step 67: preview axis |
| 2026-12-18 15:41 | 427b138 | Roadmap: step 67 preview axis done |
| 2026-12-18 16:09 | 0241721 | Step 68: settings window |
| 2026-12-18 16:09 | fa35f2c | Roadmap: step 68 settings done |
| 2026-12-18 16:22 | ec99589 | Step 69: projects list |
| 2026-12-18 16:22 | 40bb1c3 | Roadmap: step 69 done |
| 2026-12-18 16:36 | 65f9cec | Step 70: your own keyboard shortcuts |
| 2026-12-18 16:36 | 1db0ef3 | Roadmap: step 70 done |
| 2026-12-18 16:49 | fd932e9 | Step 71: split tool |
| 2026-12-18 16:49 | f24f13c | Roadmap: step 71 done |
| 2026-12-18 17:05 | 697f243 | Step 72: stylize |
| 2026-12-18 17:05 | d4d1286 | Roadmap: step 72 done |
| 2026-12-19 02:33 | f1cc1d7 | Step 73: upscale |
| 2026-12-19 02:33 | 7e7246e | Roadmap: step 73 done |
| 2026-12-19 03:30 | 08d4299 | Step 74: volume line on timeline clips |
| 2026-12-19 03:30 | 43e5c19 | Roadmap: step 74 done |
| 2026-12-19 03:49 | 3d0ccde | Step 75: export captions as subtitle files |
| 2026-12-19 03:49 | 7adb7ef | Roadmap: step 75 done |
| 2026-12-19 04:06 | 2cd5ef1 | Step 76: fade handles on timeline clips |
| 2026-12-19 04:06 | fffcdce | Roadmap: step 76 done |
| 2026-12-19 04:31 | 1cd7c41 | Step 77: makeup in Retouch |
| 2026-12-19 04:31 | 3ec9fa6 | Roadmap: step 77 done |
| 2026-12-19 05:40 | 798c450 | Step 78: key words in captions |
| 2026-12-19 05:40 | eab17b9 | Roadmap: step 78 done |
| 2026-12-19 06:13 | 8de6c78 | Step 79: word-by-word caption animation |
| 2026-12-19 06:13 | 27b0de4 | Roadmap: step 79 done |
| 2026-12-19 06:54 | 0babcce | Step 80: audio visualizer |
| 2026-12-19 06:54 | 9ac45c4 | Roadmap: step 80 done |
| 2026-12-19 08:04 | 5077d4f | Step 81: pan and zoom for photos |
| 2026-12-19 08:05 | 4ff7f8b | Roadmap: step 81 done |
| 2026-12-19 09:08 | 8001a46 | Step 82: sound level meters |
| 2026-12-19 09:08 | d689e17 | Roadmap: step 82 done |
| 2026-12-19 09:32 | 37244bd | Step 83: scrolling text (credits and tickers) |
| 2026-12-19 09:32 | 303dd2c | Roadmap: step 83 done |
| 2026-12-19 13:22 | 8820d69 | Step 84: style chosen words inside a text |
| 2026-12-19 13:23 | dd5377f | Roadmap: step 84 done |
| 2026-12-19 14:14 | b932118 | Step 85: draw your own mask shape (pen mask) |
| 2026-12-19 14:14 | 885ff8e | Roadmap: step 85 done |
| 2026-12-19 16:55 | 9cd87c8 | Step 86: copy and paste keyframes |
| 2026-12-19 16:55 | 1e441d3 | Roadmap: step 86 done |
| 2026-12-20 03:15 | bfc8a29 | Step 87: replace clip |
| 2026-12-20 03:15 | 946f6f0 | Roadmap: step 87 done |
| 2026-12-20 03:47 | c220978 | Step 88: preview a file and mark the part to add |
| 2026-12-20 03:47 | 1f37812 | Roadmap: step 88 done |
| 2026-12-20 04:24 | 51c35bb | Step 89: sound blends across transitions |
| 2026-12-20 04:24 | 494ad0e | Roadmap: step 89 done |
| 2026-12-20 04:42 | 760f322 | Step 90: vibrance, whites, blacks, brilliance and clarity in Adjust |
| 2026-12-20 04:42 | e419d67 | Roadmap: step 90 done |
| 2026-12-20 05:04 | 9fec85a | Step 91: fit a song to the video's length |
| 2026-12-20 05:04 | 1bb7676 | Roadmap: step 91 done |
| 2026-12-20 05:29 | f948268 | Step 92: switch a clip between the main track and an overlay |
| 2026-12-20 05:29 | 2eac338 | Roadmap: step 92 done |
| 2026-12-20 05:43 | 4bb2068 | Roadmap: step 93, full check of steps 63 to 92 (817 checks pass) |
| 2026-12-20 05:49 | ae09367 | Deploy guide: host comparison and the 25.6 MiB file note |
| 2026-12-20 05:49 | 3d39956 | Roadmap: step 94 done |
| 2026-12-20 06:01 | fd39fe2 | Step 95: ready for Cloudflare Pages and Workers |
| 2026-12-20 06:01 | c9d4147 | Roadmap: step 95 done |
| 2026-12-20 06:09 | 5bb3f8c | Step 96: record register and STATUS.md |
| 2026-12-20 06:09 | f44497c | Register: step 96 |
| 2026-12-20 06:21 | 070125a | Step 97: crash safety |
| 2026-12-20 06:21 | faf6573 | Register: step 97 |
| 2026-12-20 06:40 | 818a9d4 | Step 98: faster first load |
| 2026-12-20 06:40 | d9b91f4 | Register: step 98 |
| 2026-12-20 06:51 | a9fbf45 | Step 99: terms, privacy and licences pages |
| 2026-12-20 06:51 | a5efad6 | Register: step 99 |
| 2026-12-20 08:02 | 32bd70f | Step 100: full check of every step |
| 2026-12-20 08:02 | 91f9eec | Register: step 100 |
| 2026-12-20 08:14 | 6cdbaa1 | Step 101: final readiness, MVP complete in code |
| 2026-12-20 08:14 | cb63b68 | Register: step 101 |
| 2026-12-20 09:34 | f2ec820 | Live check 1: fixes from testing clipora-6ti.pages.dev |
| 2026-12-20 09:34 | 094f213 | Register: live check 1 |
| 2026-12-20 10:57 | 685e0d3 | Live check 2: clip dragged to the start of the main track goes first |
| 2026-12-20 10:57 | b3e1594 | Register: live check 2 |
| 2026-12-20 11:17 | 6373a2c | Live check 2: rechecks on the live site; legal and firstload fetch through the browser |
| 2026-12-20 11:17 | 00f2997 | Register: live check 2 rechecks |
| 2026-12-20 11:53 | eb897c8 | Step 102: 3D zoom for photos |
| 2026-12-20 11:53 | 426dd8b | Register: step 102 |
| 2026-12-20 12:36 | 26b7327 | Step 103: AI remove |
| 2026-12-20 12:36 | 2a49110 | Register: step 103 |
| 2026-12-20 17:15 | 6b0074e | Step 104: remove moving objects |
| 2026-12-20 17:15 | 05791ee | Register: step 104 |
| 2026-12-21 02:55 | 7392414 | Step 105: faster AI tools |
| 2026-12-21 02:55 | ca7c82c | Register: step 105 |
| 2026-12-21 04:03 | 55161d5 | Step 106: MOV, MP3 and FLAC export |
| 2026-12-21 04:03 | 5acbcb9 | Register: step 106 |
| 2026-12-21 04:48 | 61c55cc | Step 107: teleprompter |
| 2026-12-21 04:48 | f6ad751 | Register: step 107 |
| 2026-12-21 05:13 | b02b0ec | Step 108: velocity edit |
| 2026-12-21 05:13 | 0740c0c | Register: step 108 |
| 2026-12-21 09:15 | 1f4493a | Step 109: beat zoom and flash |
| 2026-12-21 09:15 | 9b8a458 | Register: step 109 |
| 2026-12-21 10:01 | e1a6cbc | Step 110: dub into English |
| 2026-12-21 10:01 | 5c80f51 | Register: step 110 |
| 2026-12-21 10:05 | 830ae19 | Dub check: wait for the Listening stage instead of reading it at once |
| 2026-12-21 10:05 | 03e6e04 | Register: dub check fix |
| 2026-12-21 10:40 | 95b8d27 | Step 111: full check of steps 102 to 110 |
| 2026-12-21 10:40 | 7fe89de | Register: step 111 |
| 2026-12-21 11:36 | 0dac110 | Step 112: glitch on the beat |
| 2026-12-21 11:36 | 15f0ee4 | Register: step 112 |
| 2026-12-21 12:44 | ca7a375 | Step 113: body retouch |
| 2026-12-21 12:44 | 2d66697 | Register: step 113 |
| 2026-12-21 13:19 | 9254743 | Step 114: blur the background |
| 2026-12-21 13:19 | c277085 | Register: step 114 |
| 2026-12-21 13:47 | e764732 | Step 115: text on the beat |
| 2026-12-21 13:47 | 974c661 | Register: step 115 |
| 2026-12-21 14:29 | cc8a914 | Step 116: full check of steps 112 to 115 |
| 2026-12-21 14:29 | 170e1c7 | Register: step 116 |
| 2026-12-21 18:35 | 50295f1 | Step 117: dub into more languages |
| 2026-12-21 18:35 | 1a87ea3 | Register: step 117 |
| 2026-12-21 20:20 | 950c4da | Step 118: full check of every step |
| 2026-12-21 20:20 | ea1966e | Register: step 118 |
| 2026-12-22 03:01 | da3b12b | Step 119: multi-camera editing |
| 2026-12-22 03:01 | 177f8e4 | Register: step 119 |
| 2026-12-22 04:18 | e173ee8 | Step 120: retouch several people |
| 2026-12-22 04:18 | 69b48be | Register: step 120 |
| 2026-12-22 15:58 | dfecf34 | Step 121: dub into many more languages |
| 2026-12-22 15:58 | da12712 | Register: step 121 |
| 2026-12-22 16:07 | 421f594 | Step 121: live check results; dub check prints why a dub stops |
| 2026-12-22 16:38 | 16eee90 | Step 122: work offline |
| 2026-12-22 17:16 | 7cfba28 | Step 122: pass big files on while storing them; hostready checks the service worker |
| 2026-12-22 17:16 | f0df374 | Register: step 122 |
| 2026-12-22 17:33 | 3511c36 | Step 122: keep plain copies of pages the host sends on, so legal links and offline start work on Cloudflare Pages |
| 2026-12-22 17:33 | e611d35 | Register: step 122 |
| 2026-12-22 17:39 | 80a625d | Step 122: live check results |
| 2026-12-22 18:10 | 613a88a | Step 123: dub into Japanese and Korean |
| 2026-12-22 18:10 | 20fef32 | Register: step 123 |
| 2026-12-22 18:16 | 9641816 | AI tools say when the model site is limiting downloads |
| 2026-12-22 18:21 | a6e4781 | Step 123: live check results |
| 2026-12-22 18:32 | 1c30eb8 | Step 124: dub into ten more languages |
| 2026-12-22 18:32 | c86d581 | Register: step 124 |
| 2026-12-22 18:43 | 481ea66 | Step 124: live check results |
| 2026-12-22 19:33 | 15001a2 | Step 125: full check of steps 117 to 124 on the live site |
| 2026-12-22 19:33 | 194e025 | Register: step 125 |
| 2026-12-22 19:51 | f9cd2e2 | Step 126: translate captions into more languages |
| 2026-12-22 19:52 | b09ba74 | Register: step 126 |
| 2026-12-22 19:58 | ce39aea | Step 126: live check results |
| 2026-12-22 20:23 | 5e6f25e | Step 127: captions in Chinese and Thai |
| 2026-12-22 20:23 | 3893644 | Register: step 127 |
| 2026-12-22 20:29 | 878001d | Step 127: live check results |
| 2026-12-22 21:42 | 0948974 | Step 128: phone-sized layout |
| 2026-12-22 21:42 | 2baafe8 | Register: step 128 |
| 2026-12-22 21:55 | b01ec9e | Step 128: live check results |
| 2026-12-23 02:22 | ada8eac | Step 129: full check of steps 126 to 128 on the live site |
| 2026-12-23 02:22 | afa59f1 | Register: step 129 |
| 2026-12-23 02:31 | 9a04d46 | Step 129: live check results |
| 2026-12-23 09:35 | be2db80 | Step 130: install as an app |
| 2026-12-23 09:35 | 15dcdbd | Register: step 130 |
| 2026-12-23 09:48 | 85441d4 | Step 130: live check results |
| 2026-12-23 10:36 | 21a4ee5 | Step 131: captions fit 9:16 video |
| 2026-12-23 10:36 | fb747b4 | Register: step 131 |
| 2026-12-23 10:43 | 526359a | Step 131: live check results |
| 2026-12-23 11:26 | 6a594fa | Step 132: share to phone apps |
| 2026-12-23 11:26 | 13f80c3 | Register: step 132 |
| 2026-12-23 11:37 | 0bf7411 | Step 132: live check results |
| 2026-12-24 03:55 | 344cb5f | Step 133: AI models on your own storage |
| 2026-12-24 03:55 | 8b75088 | Register: step 133 |
| 2026-12-24 04:01 | 0598abb | Step 133: live check results |
| 2026-12-24 04:23 | c9b9fcd | Step 134: Windows desktop app |
| 2026-12-24 04:23 | 5332b12 | Register: step 134 |
| 2026-12-24 04:30 | eaf5b69 | Step 134: live check results |
| 2026-12-24 04:35 | 83cb6fc | Step 134: Windows installer built on GitHub |
| 2026-12-24 04:52 | 5db71bf | Step 135: the desktop app updates itself |
| 2026-12-24 04:52 | 488b957 | Register: step 135 |
| 2026-12-24 04:58 | 391dd0c | Step 135: live check results |
| 2026-12-24 05:08 | 0ed1fd8 | Desktop workflow: Publish a release when run by hand |
| 2026-12-24 05:59 | 0c9a2dd | Step 135: v0.3.0 published; workflow makes the release tag first |
| 2026-12-24 06:13 | fd88514 | Step 136: Mac desktop app |
| 2026-12-24 06:13 | b453b7d | Register: step 136 |
| 2026-12-24 06:26 | 953d8e2 | Step 136: checked on real Windows and Mac machines |
| 2026-12-24 06:33 | 36b0483 | Step 136: live check results |
| 2026-12-24 07:38 | 5f24ba6 | Step 137: full check of steps 130 to 136 |
| 2026-12-24 07:38 | 356b508 | Register: step 137 |
| 2026-12-24 07:45 | 755c9c9 | Desktop checks: try a start once more when the app hangs on start; together5 waits for the editor |
| 2026-12-24 08:10 | 206efaf | Step 137: results |
| 2026-12-24 14:03 | 2f678a9 | Desktop: startup log of each start stage; desktopstart.mjs times starts (step 138, finding the slow Windows start) |
| 2026-12-24 14:32 | cec15e7 | Desktop: start time is a check; the checks' own start gives up after 30 s and tries again; no spell-check dictionary download at start |
| 2026-12-24 15:13 | 70140f1 | Step 138: desktop start time |
| 2026-12-24 15:13 | 4534aae | Register: step 138 |
| 2026-12-24 15:14 | 36060aa | Record register: fill in step 135's older checks |
| 2026-12-24 19:03 | 032ec9f | Step 139: publish the checked desktop files once with gh |
| 2026-12-24 19:03 | 74e646d | Register: step 139 |
| 2026-12-24 19:19 | 11508f2 | Status and register: desktop 0.4.0 published for Windows and Mac |
| 2026-12-24 19:19 | 13b27cb | Register: step 139 results |
| 2026-12-24 20:19 | 06296a7 | Step 140: Android app |
| 2026-12-24 20:25 | 71b2854 | Android check: report isolation details and the phone's log |
| 2026-12-24 20:31 | 5714291 | Android check: plain Android image, isolation after a reload |
| 2026-12-24 20:37 | 190d916 | Android check: one Back from the share sheet, file sizes by stat; isolation is a note |
| 2026-12-24 20:46 | 5a3944f | Android check: report what happens on Save project file |
| 2026-12-24 20:59 | d975fbf | Android: tell Downloads the type from the file's name, so a .clipora keeps its name |
| 2026-12-24 21:16 | b6922e7 | Step 140 docs: Android guide, status, roadmap, register |
| 2026-12-24 21:16 | abe9313 | Register: step 140 |
| 2026-12-25 03:38 | 3294310 | Step 141: Android release key |
| 2026-12-25 03:43 | 468a4f0 | Android signing check: find apksigner in any build-tools folder |
| 2026-12-25 03:53 | d5ca7e6 | Android signing check: check the release build isn't debuggable; allow the downgrade so only the key decides |
| 2026-12-25 04:03 | 7e96cad | Step 141 docs: making the release key and adding it to GitHub; status, roadmap, register |
| 2026-12-25 04:03 | ca67902 | Register: step 141 |
| 2026-12-25 08:28 | b3f8f14 | Step 142: iPhone app |
| 2026-12-25 08:40 | 241793b | iPhone app: the plugin's method list drops the optionals |
| 2026-12-25 09:20 | 812846d | Video encoding: stop waiting on an encoder that goes silent, and move on to the next codec |
| 2026-12-25 10:05 | 00f59d5 | Video encoding: raw H.264 when the usual form stalls, rewritten into the MP4 |
| 2026-12-25 10:43 | 97d7dc2 | Video encoding: a quick try of each form before a whole export |
| 2026-12-25 11:14 | 07f18f2 | iPhone app check: run on GitHub's Intel Mac, as its Apple-chip Macs were too busy |
| 2026-12-25 11:19 | 2bafe4f | iPhone app check: leave the unit tests to the other workflows (the Intel Mac misses a timing) |
| 2026-12-25 11:43 | 00a56a2 | Step 142 docs: iPhone guide, status, roadmap, register, notices |
| 2026-12-25 11:43 | 55151a6 | Register: step 142 |
| 2026-12-25 11:55 | a9cc14d | Checks in Firefox and WebKit: engine.cjs picks the browser, Other browsers workflow |
| 2026-12-25 12:02 | 0a7139b | Checks in Safari itself: webcheck.js walks the editor, safari.mjs runs it through safaridriver on a Mac |
| 2026-12-25 12:25 | 182ae19 | MP4 export works in Firefox: MP4 files are written with Mediabunny |
| 2026-12-25 12:36 | e663d5b | gpu check: WebGL 2 drawing from each kind of picture, offscreen and on the page |
| 2026-12-25 12:45 | 2c9dbfc | Looks, effects and styles draw on a page canvas where OffscreenCanvas has no WebGL |
| 2026-12-25 12:56 | 539b555 | Checks in Firefox: stand-in microphone and clipboard, permissions it lacks left out, optional slow motion |
| 2026-12-25 12:58 | add52ff | Debug script for MP4 export in other browsers; the Other browsers run takes script paths too |
| 2026-12-25 13:12 | 20f7198 | H.264 videos made in Firefox open at their real size: its set-up block is repaired |
| 2026-12-25 13:14 | 1204225 | Debug script for text fonts in other browsers |
| 2026-12-25 13:27 | 6ebf511 | Offline mark looks every few seconds too; checks steadier in Firefox |
| 2026-12-25 13:31 | 8a6cdc8 | fontdiag: how bright white text comes out |
| 2026-12-25 13:32 | b526340 | Other browsers: ready-made ffmpeg on the Macs instead of building it |
| 2026-12-25 13:46 | 2bc0bdc | Playing carries on when the sound device's clock stands still; no colour fringes on Firefox text |
| 2026-12-25 14:04 | 8588861 | Volume line: a mouse can always land on exactly 100%; checks steadier in Firefox |
| 2026-12-25 14:15 | 3ae0a53 | Other browsers: WebKit on Linux with GStreamer's video plugins, for when the Macs are busy; docs/BROWSERS.md |
| 2026-12-25 14:35 | b117e8a | Checks in Firefox: permissions granted one by one, Chromium-only checks left out, fonts from node_modules; debug scripts for sound and exported frames |
| 2026-12-25 14:46 | dd5960b | Recordings and AAC sound files are finished before they are saved |
| 2026-12-25 14:50 | 7a44aef | Other browsers: the same checks in Google Chrome too, to see a change leaves Chrome as it was |
| 2026-12-25 14:51 | 1e8f32a | Checks allow small Firefox drawing differences (each with a note); colordiag debug script |
| 2026-12-25 15:09 | 18643e0 | Videos made in Firefox keep their colours: the file names the YUV sums the encoder really used |
| 2026-12-25 15:21 | e8b4e31 | No coloured text edges in Chrome either: the frame canvases may be see-through in every browser |
| 2026-12-25 15:23 | 838fcd9 | encoderMatrix: what its test saw, for the checks |
| 2026-12-25 15:29 | 8c06e8a | encoderMatrix reads an RGB frame too (Firefox's decoder gives RGB): green above 40 means BT.601 sums |
| 2026-12-25 15:46 | 091ad67 | Firefox's videos say BT.601 in the stream too, which its own player goes by |
| 2026-12-25 15:52 | 03aedf9 | textbeat reads the export's colour from the middle of the letters; curves says what it saw |
| 2026-12-25 16:33 | ac37b40 | Step 143: Firefox and Safari, written up in STATUS.md, docs/BROWSERS.md and the roadmap |
| 2026-12-25 16:33 | 430ab57 | Register: step 143 |
| 2026-12-26 10:46 | 7ce5780 | Other browsers: the stand-in sound card plays at 48 kHz, as Clipora's preview does; curves says which control showed a curve |
| 2026-12-26 10:51 | af7a0db | installapp allows Chrome's in-incognito (the test tool's private window); iframe debug script |
| 2026-12-26 11:03 | 4a6c7e2 | Clipora starts where the browser denies it localStorage (Chrome 159 inside another site's page) |
| 2026-12-26 11:11 | f8b64bb | sessionStorage too gets a visit-only copy where the browser denies it |
| 2026-12-26 11:15 | 6720ecc | A project file holds its media where the browser couldn't keep them (Safari's private windows) |
| 2026-12-26 11:36 | 9b24ac0 | Project files open, and keep their fonts, where the browser can't store files |
| 2026-12-26 11:43 | 588b2e8 | Step 144: full check in Chrome, Firefox and Safari written up (STATUS.md, docs/BROWSERS.md, roadmap) |
| 2026-12-26 11:43 | 0dfed4e | Register: step 144 |
| 2026-12-26 12:49 | 74d66e0 | Previews wake the sound in the click itself; keyframe controls and template tiles redraw on time |
| 2026-12-26 12:56 | ac1ccce | Debug script for recording length; sound-effect check waits for the sound clock to start |
| 2026-12-26 13:05 | fb6f239 | Voice-over check times the take itself; debug script checks a track's ended event |
| 2026-12-26 13:20 | bada4e3 | A screen recording stops and keeps itself when the share ends without an ended event |
| 2026-12-26 13:49 | 1ea9584 | Step 145: the last faults in Chrome and Firefox written up (STATUS.md, docs/BROWSERS.md, roadmap) |
| 2026-12-26 13:49 | 0506020 | Register: step 145 |
| 2026-12-26 14:30 | cc7b45e | Debug script: what the player does in the first second after Play |
| 2026-12-26 14:41 | f0c947e | The first Play starts at once in Firefox |
| 2026-12-26 15:16 | c5820af | playstart debug: the frame the browser presents |
| 2026-12-26 15:22 | 31fdad5 | Step 146: Firefox's play start written up (STATUS.md, docs/BROWSERS.md, roadmap); sync check allows Firefox's next-frame drawing |
| 2026-12-26 15:22 | 8107031 | Register: step 146 |
| 2026-12-26 15:50 | c12bdeb | Collage: several photos or clips in one frame, on ready-made grids |
| 2026-12-26 16:01 | db99bb9 | Step 147: photo collage written up (STATUS.md, roadmap) |
| 2026-12-26 16:01 | 24aefc1 | Register: step 147 |
| 2026-12-26 16:50 | 5baad37 | Collage shapes: slanted, circle, heart and star cells; drag photos between cells |
| 2026-12-26 16:57 | 791c61d | Step 148: collage shapes written up (STATUS.md, roadmap) |
<!-- commits:end -->
