# Clipora in Firefox and Safari

Step 143 (2026-12-25). Clipora's end-to-end checks were written for Chromium (Chrome and Edge). They now run in
Firefox and in WebKit, Safari's engine, too, and a walk through the editor runs in Safari itself. All of them run
against the live site from GitHub Actions, as nothing here can download those browsers.

## Running them

Actions > **Other browsers** > Run workflow (`.github/workflows/browsers.yml`):

- **Browsers:** `all`, `firefox`, `webkit` or `safari`.
- **Only these check files:** names such as `smoke export`, or a script's path such as `tests/debug/mp4diag.mjs`
  (blank runs every check file).
- **Slow motion** (milliseconds before each step) and **Print what the page says** (`1`), to find why a check fails.

What runs where:

| Browser | Machine | Notes |
| --- | --- | --- |
| Chrome | GitHub's Linux | 8 shares, in the Google Chrome GitHub's machines have, to see that a change for the other browsers leaves Chrome as it was. |
| Firefox | GitHub's Linux | 8 shares side by side. A real Firefox window on a stand-in screen (Xvfb), as headless Firefox has no WebGL on a machine with no graphics card, and a stand-in sound card (PulseAudio), as with none Firefox's sound clock never moves. |
| WebKit | GitHub's Intel Mac | 6 shares. On a Mac WebKit plays and makes H.264 as Safari does. GitHub's Macs have no graphics card, so WebGL is lost there and the looks, effects and styles can't be checked. `webkit-linux` runs it on Linux with GStreamer's plugins, but there WebKit makes video too slowly for the checks to count. |
| Safari | GitHub's Intel Mac | `tests/e2e/safari.mjs` drives the Safari app through safaridriver and runs `tests/e2e/webcheck.js` in the page: start screen, sample project, Settings, Record, playing, an H.264 export and its download, a project file, no page errors. |

Locally a check runs in another engine with `BROWSER=firefox` or `BROWSER=webkit` (`tests/e2e/engine.cjs`), once
Playwright's Firefox or WebKit is installed. `HEADED=1`, `SLOWMO=` and `SHOW_CONSOLE=1` do what the workflow's
choices do.

## What the browsers found, and what changed (step 143)

- **MP4 export failed in Firefox.** Its H.264 encoder puts out B-frames, frames out of display order, which the MP4
  writer refused ("Timestamps must be monotonically increasing"). Every MP4 is now written by Mediabunny, which
  already wrote MOV files; mp4-muxer is gone.
- **Firefox's H.264 videos opened at the wrong size.** Its encoder doubles the first byte of the SPS and PPS in the
  set-up block it hands over, so players, Firefox included, read a 1280x720 video as 16x160. `repairAvcC` in the core
  package fixes the block before the file is written.
- **Nothing played in a project with no video in Firefox on a machine with no sound output.** The preview's clock is
  the sound device's, and there it never moved. When it stands still for half a second while playing, the wall clock
  now carries on, and the sound device leads again (with the sound restarted at the picture) once it moves.
- **Text exported from Firefox had coloured edges.** Firefox draws text on an opaque canvas with subpixel
  antialiasing; in Firefox the frame canvases are now made able to be see-through (each frame is filled first), so
  its text edges are grey as elsewhere.
- **Looks, effects and styles were skipped on older Safari.** Safari before 17 (iOS 16, which the iPhone app
  supports) has OffscreenCanvas for 2D only; WebGL now falls back to a page canvas (`engine/glCanvas.ts`).
- **The volume line couldn't land on exactly 100% with a mouse** on a short line, where a pixel spans more than the
  0.6 dB that snaps; the snap now covers at least three quarters of a pixel.
- **Videos made in Firefox had too much green in their reds and blues.** Its H.264 encoder turns pictures into YUV
  with BT.601's sums but its set-up says BT.709 (decoded as BT.601 with ffmpeg, a Firefox export matches the
  timeline). `encoderMatrix` encodes and decodes one colour once per codec string to find the sums an encoder really
  uses; where they differ from what it says, the MP4 now says BT.601 in its colour box and in every SPS
  (`setSpsColour` in the core package), which Firefox's own player goes by. Firefox's exports now match the timeline.
- **Text in exports had coloured edges in Chrome too.** On an opaque 2D canvas Chrome and Firefox draw text with
  subpixel (coloured) edges; every browser now gets a frame canvas that may be see-through (each frame is filled
  first), so text edges are grey.
- **A fault this step made, found by the Firefox run and fixed:** with MP4 written by Mediabunny, whose finish is
  asynchronous, recordings and AAC (.m4a) sound files were saved before they were finished, for about two hours on
  the live site. Both now wait for the file to be finished.
- **The Offline mark** also looks at the connection every 4 s, for a browser that doesn't say when it comes back.
- **Real Safari 27.2 on macOS** passed the walk through the editor: its H.264 High profile encoder gives nothing back,
  as on the iPhone simulator, and step 142's quick try moves the export on to a form that works.

The rest of the first run's faults were the test machines' (no WebGL, no sound card or one Firefox's media player
doesn't move with, no ffmpeg) or the test tools'
(Firefox's and WebKit's test tools round the pointer to whole pixels and lose it outside the window; Firefox has no
`document.featurePolicy` and writes an error as a bare "Error"). The checks were made to allow for those, each with a
note where it does.

## Results (2026-12-25, against the live site)

| Browser | Checks passing | What is left |
| --- | --- | --- |
| Chrome (GitHub's Linux) | 3,785 of 3,790, 131 files | 5: a curve button at a keyframe's time, a share check that timed out, the install check in a private window, one hover, one slow AI run |
| Firefox (GitHub's Linux) | 3,663 of 3,675, 128 files | 12, all needing real sound output: the sound meters, the music and sound-effect previews, recording's start time, playing in step with sound |
| WebKit (GitHub's Intel Mac) | 2,948 of 3,297, 131 files | most need WebGL, which is lost on GitHub's Macs; the Mac shows ⌘ shortcuts where checks look for Ctrl |
| Safari 27.2 (GitHub's Intel Mac) | the whole walk passes | |

The first Firefox run had 259 checks failing in 60 files; the first WebKit run (on Linux) 125 in 49.

## Full check (step 144, 2026-12-26, against the live site)

| Browser | Checks passing | What is left |
| --- | --- | --- |
| Chrome 159 (GitHub's Linux) | 3,786 of 3,791, 131 files | 5: a curve button at a keyframe's time, the install check in a private window, one hover, and two checks that stopped (share inside another site's page, found and fixed below; one slow AI run) |
| Firefox (GitHub's Linux) | 3,668 of 3,679, 128 files | 11, all needing real sound output; with a 48 kHz stand-in sound card the sound meters pass (24 of 24), leaving the music and sound-effect previews, recording's start time and playing in step with sound |
| WebKit (GitHub's Intel Mac) | 2,915 of 3,247, 128 files | most need WebGL, lost on GitHub's Macs; the Mac shows ⌥ and ⌘ where checks look for Alt and Ctrl; WebKit's test browser can't keep files, so checks that reload kept media fail there |
| Safari 27.2 (GitHub's Intel Mac) | the whole walk passes, export and project file included | |

What it found and fixed:

- Chrome 159 denies a page inside another site's page its localStorage and sessionStorage, and Clipora stopped
  before it drew anything. platform/storageGuard.ts runs first and gives the page a copy kept for the visit
  (blockedstorage.mjs).
- Where the browser can't keep files (Safari's private windows, and WebKit's test browser), a .clipora file held
  the project and no media, and opening one stopped at its first media file. Saving now takes what the open project
  has loaded, fonts too, and opening keeps the media for the visit with a note to save before closing the page.

## The last faults (step 145, 2026-12-26, against the live site)

| Browser | Checks passing | What is left |
| --- | --- | --- |
| Chrome 159 (GitHub's Linux) | 3,799 of 3,800, 132 files | one AI run slower than its limit on GitHub's machine |
| Firefox (GitHub's Linux) | 3,690 of 3,692, 129 files | playing starts about half a second late, and the picture runs about a frame behind the sound; cause not found yet |

Fixed: previews (music, sound effects, voices) wake the sound in the click itself (platform/previewAudio.ts); the
inspector follows a seek at once while paused; text template tiles redraw when a font arrives; a screen recording
stops when the shared screen's track ends without an ended event. tests/debug/previewdiag.mjs and recdiag.mjs print
a browser's sound clock and a recording's length.

## Firefox's play start (step 146, 2026-12-26)

tests/debug/playstart.mjs prints, frame by frame after Play, the sound card's clock, the playhead and the frame
drawn. It showed:

- The first Play opened the sound card, and Firefox took about 0.37 s to start it while the picture waited. The
  editor now opens the sound card on the first click or key press, and while a sound card is still starting the
  picture runs by the wall clock; the sound joins once the card's clock moves.
- Firefox draws a playing video's next frame, the one due at the screen's next refresh. On GitHub's machine, which
  redraws about 22 times a second, that is most of a frame ahead of the playhead; on a 60 Hz screen it is about a
  quarter of a frame. The sync check allows a frame and a half in Firefox.

Live results after the change: Chrome 3,800 of 3,800 (132 files), Firefox 3,662 of 3,664 (129 files).
