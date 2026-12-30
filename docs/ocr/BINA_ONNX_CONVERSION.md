# Bina 0.2 Rizeh → ONNX: controlled conversion

Status: conversion utility implemented; **no ONNX model is qualified or shipped yet**.

## Pinned upstream

- Repository: https://huggingface.co/Reza2kn/Bina-0.2-Rizeh
- Revision: `4e8cf8806c08442276dcb5ed4a112329945a9bbe`
- License: Apache-2.0. Preserve `LICENSE` and `THIRD_PARTY_NOTICES.md`.
- Model: PP-OCRv6_medium_rec CTC, 35,578,883 parameters.
- The upstream release includes recognizer inference files, `inference.yml`, a Persian character dictionary and a separate PP-OCRv6 medium page detector.
- The recognizer expects horizontal, content-tight line crops. The upstream `inference.yml` is authoritative for resize/padding and dictionary behavior. The upstream wrapper converts visual-order Arabic output to logical Persian order while preserving Latin/numeric runs.

## Why this is not yet a browser engine

The conversion script exports only the recognizer. It does not silently substitute the ParisaOCR detector, alter preprocessing, or claim full-page OCR. Full-page handwriting needs a separately validated detector, crop rectification and reading-order reconstruction. Bina confidence scores are model scores, not calibrated probabilities.

## Reproducible conversion

Run in a disposable Python environment with compatible PaddlePaddle 3.2+ and PaddleOCR 3.3+ installed, plus `paddle2onnx`, `onnx`, `onnxruntime`, `huggingface_hub`, `numpy`, and `PyYAML`.

```bash
python -m pip install "paddlepaddle>=3.2,<4" "paddleocr>=3.3,<4" paddle2onnx onnx onnxruntime huggingface_hub numpy pyyaml
python scripts/ocr/convert_bina_to_onnx.py --output artifacts/ocr/bina-rizeh.onnx
```

The script pins the upstream revision, downloads only inference/runtime attribution files, extracts `RecResizeImg.image_shape` and preprocessing/postprocessing from the pinned `inference.yml`, exports the Paddle inference graph, checks the ONNX graph and loads it with ONNX Runtime CPU. It writes JSON and human-readable Markdown reports beside the model, including source and output SHA-256 hashes and installed tool versions. Missing or unsupported shape configuration is a hard error; dimensions are never guessed.

For numeric Paddle-vs-ONNX graph parity, add `--compare-paddle`. The script uses a deterministic synthetic tensor with the extracted shape and records output shapes plus maximum and mean absolute error. This is only a graph-level parity check; it is not an OCR accuracy benchmark and does not validate the upstream image transform or logical-order decoder. Real-image parity still requires the official wrapper and authorized test crops.

## Acceptance gates before app integration

1. Conversion succeeds at the pinned revision and ONNX checker passes.
2. Paddle and ONNX outputs have matching shapes and documented numeric tolerances on deterministic tensors.
3. Real Persian handwritten line crops are run through both full reference wrapper and ONNX path; text, logical RTL order, ZWNJ, Persian digits, Latin/numeric runs and confidence are compared.
4. Detector/layout and reading-order are validated independently on full pages, including multi-column and engineering drawings.
5. Peak memory, latency, WASM compatibility, model size and iOS Safari behavior are measured on supported phones.
6. Offline cache manifest includes exact byte size and cryptographic hashes; model/license notices are shipped.
7. Only then may the route registry move from `research` to `available`.

## Current Civil integration boundary

Civil's recognition result contract already keeps OCR text as proposed evidence, maps line polygons back to an exact image/PDF source, marks confidence as uncalibrated, and supports user review. The existing local worker and offline package are ParisaOCR-specific. Bina remains `research`; no Bina worker, model cache entry, detector route, or browser runtime is claimed until ONNX Runtime Web/WASM, memory, speed, and iOS Safari behavior have been measured. Bina is a line recognizer and must not be represented as a full-page detector.

No model binary is committed by this change. Do not change ParisaOCR or route status based on conversion alone.

## Evidence-based status

| Capability | Status | Evidence / remaining gate |
|---|---|---|
| Pinned model source and license | Validated | The [Hugging Face model card](https://huggingface.co/Reza2kn/Bina-0.2-Rizeh/tree/4e8cf8806c08442276dcb5ed4a112329945a9bbe) declares Apache-2.0 and identifies the PP-OCRv6 medium CTC recognizer. Keep the model's license and third-party notices with any converted artifact. |
| Conversion utility and contract checks | Tested | `scripts/ocr/test_convert_bina_to_onnx.py` checks YAML input shape extraction and rejects missing or invalid dimensions. |
| ONNX export, graph validation, numeric parity | Planned | The model snapshot and Paddle, Paddle2ONNX, ONNX, and ONNX Runtime packages must be available; no output from these steps is claimed yet. |
| Civil browser engine, offline package, mobile behavior | Planned | No Bina Web Worker or ONNX Runtime Web bundle is registered. The existing Bina route remains `research`. |
| Formula recognition | Planned | No formula model is selected or connected. |

The upstream release also describes a page detector and page-level Paddle pipeline. That does not establish that the pinned Civil conversion utility exports those components or that they work in Civil's browser runtime. Any integration must verify the exact pinned files, detector preprocessing, logical RTL output, layout, mobile resource use, and redistribution notices before changing route status.
