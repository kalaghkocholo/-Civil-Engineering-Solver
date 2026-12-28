# Bina 0.2 Rizeh → ONNX: controlled conversion

Status: conversion utility added; **no ONNX model is qualified or shipped yet**.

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

Run in a disposable Python environment with compatible PaddlePaddle 3.2+ and PaddleOCR 3.3+ installed, plus `paddle2onnx`, `onnx`, `onnxruntime`, `huggingface_hub`, and `numpy`.

```bash
python -m pip install "paddlepaddle>=3.2,<4" "paddleocr>=3.3,<4" paddle2onnx onnx onnxruntime huggingface_hub numpy
python scripts/ocr/convert_bina_to_onnx.py --output artifacts/ocr/bina-rizeh.onnx
```

The script pins the upstream revision, downloads only inference/runtime attribution files, exports the Paddle inference graph, checks the ONNX graph and loads it with ONNX Runtime CPU. It writes a JSON verification report beside the model.

For numeric Paddle-vs-ONNX parity, supply the exact input tensor shape from the pinned upstream `inference.yml` and run:

```bash
python scripts/ocr/convert_bina_to_onnx.py \
  --output artifacts/ocr/bina-rizeh.onnx \
  --input-shape <N>,<C>,<H>,<W> \
  --compare-paddle
```

Do not guess this shape. Use the pinned `inference.yml` and its preprocessing contract. Review maximum/mean absolute error and establish tolerances before acceptance.

## Acceptance gates before app integration

1. Conversion succeeds at the pinned revision and ONNX checker passes.
2. Paddle and ONNX outputs have matching shapes and documented numeric tolerances on deterministic tensors.
3. Real Persian handwritten line crops are run through both full reference wrapper and ONNX path; text, logical RTL order, ZWNJ, Persian digits, Latin/numeric runs and confidence are compared.
4. Detector/layout and reading-order are validated independently on full pages, including multi-column and engineering drawings.
5. Peak memory, latency, WASM compatibility, model size and iOS Safari behavior are measured on supported phones.
6. Offline cache manifest includes exact byte size and cryptographic hashes; model/license notices are shipped.
7. Only then may the route registry move from `research` to `available`.

No model binary is committed by this change. Do not change ParisaOCR or route status based on conversion alone.
