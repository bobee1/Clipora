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
- Used for: auto captions and text to speech, running the speech and voice models on the user's device
- Copyright Hugging Face, Inc.
- Licence: Apache License 2.0, https://www.apache.org/licenses/LICENSE-2.0

## ONNX Runtime Web

- Package: `onnxruntime-web` (script and WebAssembly files), brought in by Transformers.js
- Used for: running the speech model
- Copyright Microsoft Corporation
- Licence: MIT License, https://github.com/microsoft/onnxruntime/blob/main/LICENSE

The files are shipped unchanged.

## Whisper model (downloaded when used, not shipped)

- Model: `onnx-community/whisper-base_timestamped`, an ONNX export of OpenAI's Whisper base
- Used for: turning speech into timed words for auto captions; the files are fetched from huggingface.co the first time auto captions run
- Copyright OpenAI
- Licence: MIT License, https://github.com/openai/whisper/blob/main/LICENSE

## Supertonic voice model (downloaded when used, not shipped)

- Model: `onnx-community/Supertonic-TTS-ONNX`, an ONNX export of Supertone's Supertonic, with its ten voice style files
- Used for: text to speech; the files are fetched from huggingface.co the first time a voice is used
- Copyright (c) 2025 Supertone Inc.
- Licence: OpenRAIL-M, https://huggingface.co/Supertone/supertonic/blob/main/LICENSE

OpenRAIL-M allows use, including commercial use, but forbids a list of harmful uses and asks that anyone who passes the model on, or offers it as a service, includes the same use restrictions in their own terms. Clipora's terms of use must include them before the app is offered to the public.
