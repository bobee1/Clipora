/**
 * The AI models Clipora downloads, by their Hugging Face names. Kept apart from the workers that load them, so the
 * settings screen can check a storage address for them without loading any AI engine, and so scripts/fetch-models.mjs
 * reads the same list (step 133).
 */
/** 3D zoom for photos. */
export const DEPTH_MODEL = 'onnx-community/depth-anything-v2-small';
/** AI remove. */
export const ERASE_REPO = 'andraniksargsyan/migan';
/** The AI remove model file. */
export const ERASE_FILE = 'migan_pipeline_v2.onnx';
/** Smart cutout: pick an object with a click. */
export const OBJECT_MODEL = 'Xenova/slimsam-77-uniform';
/** Speech to text: auto captions, lyrics, transcript. */
export const SPEECH_MODEL = 'onnx-community/whisper-base_timestamped';
/** Dubbing into the other languages. */
export const S3_MODEL = 'Supertone/supertonic-3';
/** Text to speech and Dub into English. */
export const TTS_MODEL = 'onnx-community/Supertonic-TTS-ONNX';
/** Dubbing into Spanish, French and Portuguese. */
export const TTS_MODEL_MULTI = 'onnx-community/Supertonic-TTS-2-ONNX';
/** Isolate voice and music. */
export const VOCALS_REPO = 'csukuangfj/sherpa-onnx-spleeter-2stems-int8';
