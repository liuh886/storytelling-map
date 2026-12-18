# Kokoro v1.1 Mandarin offline treatment
- Upstream: hexgrad/Kokoro-82M-v1.1-zh, commit 01e7505bd6a7a2ac4975463114c3a7650a9f7218, model-card license Apache-2.0. Upstream demo uses zf_001 and zm_010, included in the upstream voice bundle.
- Actual CPU weights, voice embeddings and tokenizer: onnx-community/Kokoro-82M-v1.1-zh-ONNX, commit 6cc0f0d2ebe369a68b0df87c2b65c1af8c0ac3e3, model-card license Apache-2.0, onnx/model_quantized.onnx saved as model.onnx. See https://huggingface.co/onnx-community/Kokoro-82M-v1.1-zh-ONNX/tree/6cc0f0d2ebe369a68b0df87c2b65c1af8c0ac3e3. These are model-repository licenses, not an independent audit of all underlying training material or local dependency assets.
- Runtime ONNX Runtime 1.32.0 and Misaki 0.9.4 Apache-2.0 G2P. Python 3.12.
- The included sample is synthesized speech; default voice zm_010, speed .96, 24 kHz int16 mono. Do not bundle the checkpoint, voice pack, or downloaded Python dependencies; synthesis is a separate CPU-only offline step.
- Install: python -m pip install --target=lib onnxruntime==1.32.0 'misaki[zh]==0.9.4'. Run: PYTHONPATH=lib python speak.py sample.txt sample.wav.
- QA: validate style and Mandarin pronunciation (especially historical names/polyphones), align captions with synthesized speech, and normalize the final mix. Sample runs 10.395s including 0.220s gap, peak -6.6dBFS.

### How to reproduce the project take

Download the three CPU inputs pinned to the converter repository above (no voice or weights are checked into git):

```sh
mkdir voice-model
repo=https://huggingface.co/onnx-community/Kokoro-82M-v1.1-zh-ONNX/resolve/6cc0f0d2ebe369a68b0df87c2b65c1af8c0ac3e3
curl -fL "$repo/onnx/model_quantized.onnx" -o voice-model/model.onnx
curl -fL "$repo/tokenizer.json" -o voice-model/tokenizer.json
curl -fL "$repo/voices/zm_010.bin" -o voice-model/zm_010.bin
python -m pip install onnxruntime==1.32.0 'misaki[zh]==0.9.4'
python scripts/build-film-narration.py --kokoro-dir voice-model --voice zm_010
```

The project ships generated guide tracks only; independent language and narration performance review remain release gates.
a39469be791eeaa3089c1ed5e58b8731d1f2462ea0e7dae2bc44388e58f973d8  model.onnx
0a89ec12bb93fb9c74077924daf02568baad64e1f869389f5aaee01a386035f8  zf_001.bin
73b088f7e0dc47adca4d6a642ee68843df90ff56ec2800c29d96609989d6de0a  zm_010.bin
5715a60b09d5e4b9074435d68c6ccd5675b9d48b220e109fdea3cda681e23d15  tokenizer.json
