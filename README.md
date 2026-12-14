# Clipora

A browser-based video editor (working name). No install and no server: everything runs on the viewer's device.

## Layout

Media library on the left, live preview in the middle, properties on the right, multi-track timeline along the bottom.

## What works in this first version

- Import video, photos and audio (or drop files on the page); "Try sample clips" makes test footage on the device
- Main track that keeps clips back to back, plus overlay and audio tracks
- Drag to reorder or move between tracks, trim from either end, split at the playhead, duplicate, delete, freeze frame
- Snapping, timeline zoom (Ctrl + wheel), undo and redo
- Text with 8 presets, 7 fonts, outline, box, shadow and intro animations (fade, pop, rise, typewriter)
- 8 transitions between clips on the main track
- 9 filters plus brightness, contrast and saturation
- Speed, volume and audio fades, slow zoom or pan on photos
- Canvas shapes 9:16, 16:9, 1:1, 4:5, 3:4, 21:9 with blurred, black or color background
- MP4 export at 720p or 1080p, 24/30/60 fps

## Keyboard

Space play/pause · S split · Del delete · Ctrl+D duplicate · Ctrl+Z / Ctrl+Shift+Z undo/redo · ← → step a frame (Shift: 1 second)

## How it works

- Plain HTML, CSS and JavaScript in `index.html`; preview drawn on a 2D canvas
- Export uses WebCodecs (`VideoEncoder`, `AudioEncoder`) and [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) 5.2.2 (MIT, see `mp4-muxer-LICENSE.txt`); H.264 + AAC, falling back to VP9/AV1 and Opus
- Audio is mixed with an `OfflineAudioContext`

Best in Chrome or Edge. Safari ignores canvas filters, so filters and the blurred background don't show there.

## Run locally

Serve the folder with any static server, for example `npx serve .`, and open it in Chrome or Edge.

## Status and next steps

Playback and export have not been tested in a real browser yet. Projects are not saved between visits.

Planned: auto captions, background removal, keyframe animation, stickers and effects, templates, voice effects, reverse, green screen, project save.
