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

- Models: `Xenova/opus-mt-<from>-<to>`, ONNX exports of the Helsinki-NLP Opus-MT models, one for each pair of languages
- Used for: translating captions; the files for a pair are fetched from huggingface.co the first time that pair is used
- Copyright Language Technology Research Group at the University of Helsinki (Jörg Tiedemann and the OPUS-MT project)
- Licence: CC-BY 4.0 or Apache License 2.0, depending on the pair, as given on each model's page under https://huggingface.co/Helsinki-NLP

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

- Model: `onnx-community/Supertonic-TTS-ONNX`, an ONNX export of Supertone's Supertonic, with its ten voice style files
- Used for: text to speech; the files are fetched from huggingface.co the first time a voice is used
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
- Used for: reading video files frame by frame and copying sound out of a video
- Copyright Vanilagy
- Licence: Mozilla Public License 2.0, https://www.mozilla.org/MPL/2.0/

The files are shipped unchanged. Their source code is at https://github.com/Vanilagy/mediabunny

## mp4-muxer and webm-muxer

- Packages: `mp4-muxer` and `webm-muxer`
- Used for: writing exported MP4 and WebM files
- Copyright (c) 2023 Vanilagy (mp4-muxer) and Copyright (c) 2022 Vanilagy (webm-muxer)
- Licence: MIT License, https://github.com/Vanilagy/mp4-muxer/blob/main/LICENSE and https://github.com/Vanilagy/webm-muxer/blob/main/LICENSE

## Fonts

- Packages: `@fontsource/*` for Anton, Archivo Black, Bebas Neue, Caveat, Dancing Script, Inter, JetBrains Mono, Montserrat, Oswald, Pacifico, Permanent Marker, Playfair Display and Poppins
- Used for: the text tools' fonts and the editor's own text
- Copyright their project authors, as given in each font's licence file
- Licence: SIL Open Font License 1.1, https://openfontlicense.org (Permanent Marker: Apache License 2.0, https://www.apache.org/licenses/LICENSE-2.0)
