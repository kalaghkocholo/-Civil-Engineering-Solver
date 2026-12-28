#!/usr/bin/env python3
"""Reproducibly export the pinned Bina Persian recognizer to ONNX.

This is an offline conversion/verification utility, not a browser runtime.
It deliberately does not download assets at inference time.
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

MODEL_REPO = "Reza2kn/Bina-0.2-Rizeh"
MODEL_REVISION = "4e8cf8806c08442276dcb5ed4a112329945a9bbe"


def parse_shape(value: str) -> list[int]:
    try:
        shape = [int(part.strip()) for part in value.split(",")]
    except ValueError as exc:
        raise argparse.ArgumentTypeError("Shape must be comma-separated integers.") from exc
    if not shape or any(dim <= 0 for dim in shape):
        raise argparse.ArgumentTypeError("Every input dimension must be a positive integer.")
    return shape


def locate_model(snapshot: Path) -> tuple[Path, Path]:
    graphs = list(snapshot.rglob("inference.json"))
    params = list(snapshot.rglob("inference.pdiparams"))
    pairs = [(graph, graph.with_name("inference.pdiparams")) for graph in graphs
             if graph.with_name("inference.pdiparams").is_file()]
    if len(pairs) != 1:
        raise RuntimeError(
            "Expected exactly one inference.json/inference.pdiparams pair; "
            f"found {len(pairs)} graph(s), {len(params)} parameter file(s)."
        )
    return pairs[0]


def run_export(graph: Path, params: Path, output: Path, opset: int) -> None:
    executable = shutil.which("paddle2onnx")
    if not executable:
        raise RuntimeError("paddle2onnx CLI is missing. Install the pinned conversion requirements.")
    command = [
        executable,
        "--model_dir", str(graph.parent),
        "--model_filename", graph.name,
        "--params_filename", params.name,
        "--save_file", str(output),
        "--opset_version", str(opset),
        "--enable_onnx_checker", "True",
    ]
    print("Exporting Bina recognizer with Paddle2ONNX…", flush=True)
    subprocess.run(command, check=True)


def verify_graph(model_path: Path, input_shape: list[int] | None, compare: bool) -> dict:
    import onnx
    import onnxruntime as ort

    model = onnx.load(str(model_path), load_external_data=True)
    onnx.checker.check_model(model)
    session = ort.InferenceSession(str(model_path), providers=["CPUExecutionProvider"])
    inputs = session.get_inputs()
    outputs = session.get_outputs()
    if len(inputs) != 1:
        raise RuntimeError(f"Expected one recognizer input; found {len(inputs)}.")
    report = {
        "onnx": str(model_path),
        "input": {"name": inputs[0].name, "shape": inputs[0].shape, "type": inputs[0].type},
        "outputs": [{"name": item.name, "shape": item.shape, "type": item.type} for item in outputs],
        "onnx_checker": "passed",
        "onnxruntime_cpu_load": "passed",
    }
    if not compare:
        return report
    if input_shape is None:
        raise RuntimeError("--compare-paddle requires --input-shape from the pinned inference.yml contract.")
    expected_rank = len(inputs[0].shape)
    if len(input_shape) != expected_rank:
        raise RuntimeError(f"Input rank mismatch: ONNX expects {expected_rank}, got {input_shape}.")
    for declared, actual in zip(inputs[0].shape, input_shape):
        if isinstance(declared, int) and declared > 0 and declared != actual:
            raise RuntimeError(f"Input dimension mismatch: ONNX declares {declared}, supplied {actual}.")
    import numpy as np
    import paddle.inference as paddle_infer

    graph = model_path.parent / "inference.json"
    params = model_path.parent / "inference.pdiparams"
    if not graph.is_file() or not params.is_file():
        raise RuntimeError("Keep the original Paddle inference files beside the ONNX file for parity comparison.")
    config = paddle_infer.Config(str(graph), str(params))
    config.disable_gpu()
    config.switch_use_feed_fetch_ops(False)
    predictor = paddle_infer.create_predictor(config)
    paddle_input_names = predictor.get_input_names()
    if len(paddle_input_names) != 1:
        raise RuntimeError(f"Expected one Paddle input; found {paddle_input_names}.")
    rng = np.random.default_rng(20261228)
    sample = rng.uniform(-1.0, 1.0, size=input_shape).astype("float32")
    predictor.get_input_handle(paddle_input_names[0]).copy_from_cpu(sample)
    predictor.run()
    paddle_values = [predictor.get_output_handle(name).copy_to_cpu() for name in predictor.get_output_names()]
    onnx_values = session.run(None, {inputs[0].name: sample})
    if len(paddle_values) != len(onnx_values):
        raise RuntimeError("Paddle and ONNX output counts differ.")
    comparisons = []
    for index, (expected, actual) in enumerate(zip(paddle_values, onnx_values)):
        if expected.shape != actual.shape:
            raise RuntimeError(f"Output {index} shape mismatch: Paddle {expected.shape}, ONNX {actual.shape}.")
        delta = np.abs(expected.astype("float64") - actual.astype("float64"))
        comparisons.append({
            "output_index": index,
            "shape": list(expected.shape),
            "max_absolute_error": float(delta.max(initial=0.0)),
            "mean_absolute_error": float(delta.mean()) if delta.size else 0.0,
        })
    report["paddle_onnx_parity"] = comparisons
    report["parity_note"] = "Review numeric tolerances and real-image OCR output before qualifying the model."
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--work-dir", type=Path, default=Path(".cache/bina-onnx"))
    parser.add_argument("--output", type=Path, default=Path("artifacts/ocr/bina-rizeh.onnx"))
    parser.add_argument("--opset", type=int, default=17)
    parser.add_argument("--input-shape", type=parse_shape)
    parser.add_argument("--compare-paddle", action="store_true")
    args = parser.parse_args()

    try:
        from huggingface_hub import snapshot_download
        snapshot = Path(snapshot_download(
            repo_id=MODEL_REPO,
            revision=MODEL_REVISION,
            local_dir=str(args.work_dir / "upstream"),
            allow_patterns=[
                "inference/**", "inference.json", "inference.pdiparams", "inference.yml",
                "LICENSE", "THIRD_PARTY_NOTICES.md", "RUNTIME_SHA256SUMS",
            ],
        ))
        graph, params = locate_model(snapshot)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        run_export(graph, params, args.output, args.opset)
        # Keep the original pair beside ONNX so optional parity checks can load it.
        shutil.copy2(graph, args.output.parent / "inference.json")
        shutil.copy2(params, args.output.parent / "inference.pdiparams")
        # Preserve the exact preprocessing contract and upstream legal notices
        # alongside any exported artifact that may later be reviewed or packaged.
        for relative in ("inference.yml", "LICENSE", "THIRD_PARTY_NOTICES.md", "RUNTIME_SHA256SUMS"):
            matches = list(snapshot.rglob(relative))
            if len(matches) == 1 and matches[0].is_file():
                shutil.copy2(matches[0], args.output.parent / relative)
        report = verify_graph(args.output, args.input_shape, args.compare_paddle)
        report.update({
            "source_repo": MODEL_REPO,
            "source_revision": MODEL_REVISION,
            "license": "Apache-2.0; preserve upstream and third-party notices",
        })
        report_path = args.output.with_suffix(".verification.json")
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, ensure_ascii=False, indent=2))
        print(f"Verification report: {report_path}")
        return 0
    except Exception as exc:  # noqa: BLE001 - command-line boundary
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
