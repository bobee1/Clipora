# Test pictures

- `person.png`: astronaut Eileen Collins, a NASA photo in the public domain, as shipped in the
  scikit-image sample data (`skimage/data/astronaut.png`). Used by `cutout.mjs` to check remove background.

## captions/

- `three.srt`, `two.vtt`, `bad.srt`: small subtitle files written for the caption tests.
- `relu.onnx`: a 61-byte ONNX model with one Relu node (input `x`, output `y`, four floats), written byte by byte for
  the test that checks the speech engine starts without the speech model.
- `speech.wav`: 11 seconds of President Kennedy's 1961 inaugural address ("And so my fellow Americans, ask not what
  your country can do for you, ask what you can do for your country"), a US government recording in the public domain,
  as used in the transformers.js examples, made mono at 16 kHz. Used by `speechmodel.mjs` to check the real speech model.
