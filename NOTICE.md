# Third-party notices

Clipora bundles these open-source parts with the app. Their licences ask that the notice travels with the software.

## MediaPipe Selfie Segmentation

- Package: `@mediapipe/selfie_segmentation` (script, WebAssembly files and the selfie segmentation models)
- Used for: remove background, which runs on the user's device
- Copyright Google LLC
- Licence: Apache License 2.0, https://www.apache.org/licenses/LICENSE-2.0

The files are shipped unchanged.

## MediaPipe Face Mesh

- Package: `@mediapipe/face_mesh` (script, WebAssembly files and the face mesh model)
- Used for: finding faces for retouch, which runs on the user's device
- Copyright Google LLC
- Licence: Apache License 2.0, https://www.apache.org/licenses/LICENSE-2.0

The files are shipped unchanged.

## MediaPipe Pose

- Package: `@mediapipe/pose` (script, WebAssembly files and the full pose landmark model)
- Used for: finding a person's body for body retouch, which runs on the user's device
- Copyright Google LLC
- Licence: Apache License 2.0, https://www.apache.org/licenses/LICENSE-2.0

The files are shipped unchanged.

## Transformers.js

- Package: `@huggingface/transformers`
- Used for: auto captions, translation, text to speech and smart cutout, running the speech, translation, voice and object models on the user's device
- Copyright Hugging Face, Inc.
- Licence: Apache License 2.0, https://www.apache.org/licenses/LICENSE-2.0

## ONNX Runtime Web

- Package: `onnxruntime-web` (script and WebAssembly files), brought in by Transformers.js
- Used for: running the speech model, the vocal separation model, the smart cutout model, the depth model and the fill model
- Copyright Microsoft Corporation
- Licence: MIT License, https://github.com/microsoft/onnxruntime/blob/main/LICENSE

The files are shipped unchanged.

## Whisper model (downloaded when used; a server deploy may place it in /models)

- Model: `onnx-community/whisper-base_timestamped`, an ONNX export of OpenAI's Whisper base
- Used for: turning speech into timed words for auto captions; the files are fetched from huggingface.co the first time auto captions run
- Copyright OpenAI
- Licence: MIT License, https://github.com/openai/whisper/blob/main/LICENSE

## Opus-MT translation models (downloaded when used; a server deploy may place it in /models)

- Models: `Xenova/opus-mt-<from>-<to>`, ONNX exports of the Helsinki-NLP Opus-MT models, one for each pair of languages, and `Xenova/opus-mt-en-ROMANCE` (English into Romance languages, used for Portuguese)
- Used for: translating captions and dubbing; the files for a pair are fetched from huggingface.co the first time that pair is used
- Copyright Language Technology Research Group at the University of Helsinki (Jörg Tiedemann and the OPUS-MT project)
- Licence: CC-BY 4.0 or Apache License 2.0, depending on the pair, as given on each model's page under https://huggingface.co/Helsinki-NLP

## M2M-100 translation model (downloaded when used; a server deploy may place it in /models)

- Model: `Xenova/m2m100_418M`, an ONNX export of Facebook AI's M2M-100 (418M), https://huggingface.co/facebook/m2m100_418M
- Used for: dubbing into Japanese, Korean, Bulgarian, Croatian, Estonian, Greek, Latvian, Lithuanian, Polish, Slovak, Slovenian and Turkish (from English), and translating captions between languages that have no single-pair model; fetched from huggingface.co the first time (about 630 MB)
- Copyright (c) Facebook, Inc. and its affiliates (now Meta Platforms, Inc.)
- Licence: MIT License, as given on the model's page

## Spleeter two-stem model (downloaded when used; a server deploy may place it in /models)

- Model: `csukuangfj/sherpa-onnx-spleeter-2stems-int8`, an int8 ONNX export of Deezer's Spleeter 2-stems model (voice and accompaniment), made for the sherpa-onnx project
- Used for: vocal isolation; the two files are fetched from huggingface.co the first time vocal isolation runs, and kept in the browser's cache
- Copyright Deezer (Spleeter); export by the sherpa-onnx project (k2-fsa)
- Licence: Spleeter is under the MIT License, https://github.com/deezer/spleeter/blob/master/LICENSE; sherpa-onnx is under the Apache License 2.0, https://github.com/k2-fsa/sherpa-onnx/blob/master/LICENSE

## SlimSAM object model (downloaded when used; a server deploy may place it in /models)

- Model: `Xenova/slimsam-77-uniform`, an ONNX export of SlimSAM (a pruned Segment Anything model) for Transformers.js
- Used for: smart cutout, finding the object under a click; the files are fetched from huggingface.co the first time smart cutout runs, and kept in the browser's cache
- Copyright Zigeng Chen, Gongfan Fang, Xinyin Ma and Xinchao Wang (SlimSAM), built on Meta's Segment Anything; ONNX export by Xenova (Hugging Face)
- Licence: Apache License 2.0, as given on the model's page (https://huggingface.co/Xenova/slimsam-77-uniform) and for SlimSAM (https://github.com/czg1225/SlimSAM) and Segment Anything (https://github.com/facebookresearch/segment-anything)

## Depth Anything V2 Small depth model (downloaded when used; a server deploy may place it in /models)

- Model: `onnx-community/depth-anything-v2-small`, an ONNX export of Depth Anything V2 Small for Transformers.js
- Used for: 3D zoom for photos, finding how near each part of a photo is; the files are fetched from huggingface.co the first time 3D zoom runs, and kept in the browser's cache
- Copyright Lihe Yang, Bingyi Kang, Zilong Huang, Zhen Zhao, Xiaogang Xu, Jiashi Feng and Hengshuang Zhao (Depth Anything V2); ONNX export by the Hugging Face ONNX community
- Licence: Apache License 2.0 for the Small model, as given on the model's page (https://huggingface.co/onnx-community/depth-anything-v2-small) and at https://github.com/DepthAnything/Depth-Anything-V2 (the larger Depth Anything V2 models have a non-commercial licence and are not used)

## MI-GAN fill model (downloaded when used; a server deploy may place it in /models)

- Model: `andraniksargsyan/migan`, file `migan_pipeline_v2.onnx`, the ONNX pipeline of MI-GAN (a small image inpainting model) as published by its author
- Used for: AI remove, filling the part of a photo or video frame that was brushed over; the file is fetched from huggingface.co the first time AI remove runs, and kept in the browser's cache
- Copyright (c) 2024 Picsart AI Research (PAIR)
- Licence: MIT License, as given on the model's page (https://huggingface.co/andraniksargsyan/migan) and at https://github.com/Picsart-AI-Research/MI-GAN

## Supertonic voice model (downloaded when used; a server deploy may place it in /models)

- Models: `onnx-community/Supertonic-TTS-ONNX`, an ONNX export of Supertone's Supertonic, and `onnx-community/Supertonic-TTS-2-ONNX`, an ONNX export of Supertonic 2, each with its ten voice style files
- Used for: text to speech, and dubbing (Supertonic 2 speaks Spanish, French and Portuguese); the files are fetched from huggingface.co the first time a voice is used
- Supertonic 2's licence is the same OpenRAIL-M text: https://huggingface.co/Supertone/supertonic-2/blob/main/LICENSE
- Model: `Supertone/supertonic-3`, Supertone's own ONNX release of Supertonic 3, with its ten voice style files. Used for dubbing into Arabic, Czech, Danish, Dutch, Finnish, German, Hindi, Hungarian, Indonesian, Italian, Japanese, Korean, Romanian, Russian, Swedish, Ukrainian, Vietnamese, Bulgarian, Croatian, Estonian, Greek, Latvian, Lithuanian, Polish, Slovak, Slovenian and Turkish; fetched from huggingface.co the first time one of these is used (about 400 MB)
- Supertonic 3's licence is the same OpenRAIL-M text: https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE
- Copyright (c) 2025 Supertone Inc.
- Licence: OpenRAIL-M, https://huggingface.co/Supertone/supertonic/blob/main/LICENSE

OpenRAIL-M allows use, including commercial use, but forbids a list of harmful uses and asks that anyone who passes the model on, or offers it as a service, includes the same use restrictions in their own terms. Clipora's terms of use must include them before the app is offered to the public.

## React

- Packages: `react`, `react-dom` and `scheduler`
- Used for: the editor's screens
- Copyright (c) Facebook, Inc. and its affiliates
- Licence: MIT License, https://github.com/facebook/react/blob/main/LICENSE

## Mediabunny

- Package: `mediabunny`
- Used for: reading video files frame by frame, copying sound out of a video, and writing MOV, MP3 and FLAC files
- Copyright Vanilagy
- Licence: Mozilla Public License 2.0, https://www.mozilla.org/MPL/2.0/

The files are shipped unchanged. Their source code is at https://github.com/Vanilagy/mediabunny

## Mediabunny MP3 and FLAC encoders

- Packages: `@mediabunny/mp3-encoder` and `@mediabunny/flac-encoder`
- Used for: saving exported sound as MP3 or FLAC, on the user's device
- Copyright Vanilagy
- Licence: Mozilla Public License 2.0, https://www.mozilla.org/MPL/2.0/

The files are shipped unchanged. Their source code is at https://github.com/Vanilagy/mediabunny

## LAME MP3 encoder

Clipora's MP3 export uses the LAME MP3 encoder, https://lame.sourceforge.io/ (LAME 3.100, unmodified, built to
WebAssembly by `@mediabunny/mp3-encoder`).

- Licence: GNU Library General Public License, version 2 or later, https://www.gnu.org/licenses/old-licenses/lgpl-2.0.html
- LAME is kept in a file of its own (the MP3 encoder file in the assets folder), loaded only when a sound is saved as
  MP3, so it can be replaced with another build of LAME. Its source code is at
  https://sourceforge.net/projects/lame/files/lame/3.100/ and the steps to build it are in the README of
  https://github.com/Vanilagy/mediabunny/tree/main/packages/mp3-encoder

## libFLAC

Clipora's FLAC export uses libFLAC, https://github.com/xiph/flac, built to WebAssembly by `@mediabunny/flac-encoder`.

- Licence: BSD 3-Clause License, as below.

```
Copyright (C) 2000-2009  Josh Coalson
Copyright (C) 2011-2025  Xiph.Org Foundation

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

- Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.

- Redistributions in binary form must reproduce the above copyright
notice, this list of conditions and the following disclaimer in the
documentation and/or other materials provided with the distribution.

- Neither the name of the Xiph.Org Foundation nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
``AS IS'' AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL THE FOUNDATION OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## mp4-muxer and webm-muxer

- Packages: `mp4-muxer` and `webm-muxer`
- Used for: writing exported MP4 and WebM files (MOV files are written by Mediabunny)
- Copyright (c) 2023 Vanilagy (mp4-muxer) and Copyright (c) 2022 Vanilagy (webm-muxer)
- Licence: MIT License, https://github.com/Vanilagy/mp4-muxer/blob/main/LICENSE and https://github.com/Vanilagy/webm-muxer/blob/main/LICENSE

## Fonts

- Packages: `@fontsource/*` for Anton, Archivo Black, Bebas Neue, Caveat, Dancing Script, Inter, JetBrains Mono, Montserrat, Oswald, Pacifico, Permanent Marker, Playfair Display and Poppins
- Used for: the text tools' fonts and the editor's own text
- Copyright their project authors, as given in each font's licence file
- Licence: SIL Open Font License 1.1, https://openfontlicense.org (Permanent Marker: Apache License 2.0, https://www.apache.org/licenses/LICENSE-2.0)

## Desktop app (desktop/, since step 134)

- Package: `electron`
- Used for: the Windows desktop app's window and engine (Chromium and Node.js, whose own licences ship with it as LICENSE.electron.txt and LICENSES.chromium.html)
- Copyright Electron contributors and GitHub Inc.
- Licence: MIT License, https://github.com/electron/electron/blob/main/LICENSE

- Package: `electron-updater` (since step 135)
- Used for: the desktop app finding and installing new versions
- Copyright Loopline Systems and electron-builder contributors
- Licence: MIT License, https://github.com/electron-userland/electron-builder/blob/master/LICENSE

## Android and iPhone apps (mobile/, since steps 140 and 142)

- Package: `@capacitor/android`, `@capacitor/ios`, `@capacitor/core` and `@capacitor/cli` (Capacitor 8), and `capacitor-swift-pm` (the iPhone app's Capacitor, since step 142)
- Used for: the Android and iPhone apps' shell, which runs the editor in the system's web view from the app's own files
- Copyright Drifty Co. (Ionic) and Capacitor contributors
- Licence: MIT License, https://github.com/ionic-team/capacitor/blob/main/LICENSE

- Packages: AndroidX (`appcompat`, `core`, `core-splashscreen`, `activity`, `fragment`, `coordinatorlayout`, `webkit`) and Apache Cordova Android (`org.apache.cordova:framework`), which Capacitor builds with
- Used for: the Android app's window, start screen, file sharing and WebView settings
- Copyright The Android Open Source Project; The Apache Software Foundation
- Licence: Apache License 2.0, https://www.apache.org/licenses/LICENSE-2.0
