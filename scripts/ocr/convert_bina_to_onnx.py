#!/usr/bin/env python3
"""Export the pinned Bina line recognizer and record verifiable provenance.

This is a conversion/graph-parity utility. It does not provide page detection,
browser inference, or a claim that Bina is qualified for Civil.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import platform
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

MODEL_REPO = "Reza2kn/Bina-0.2-Rizeh"
MODEL_REVISION = "4e8cf8806c08442276dcb5ed4a112329945a9bbe"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def locate_model(snapshot: Path) -> tuple[Path, Path, Path]:
    configs = [path for path in snapshot.rglob("inference.yml") if path.is_file()]
    graphs = [path for path in snapshot.rglob("inference.json") if path.is_file()]
    pairs = [(graph, graph.with_name("inference.pdiparams")) for graph in graphs
             if graph.with_name("inference.pdiparams").is_file()]
    if len(pairs) != 1 or len(configs) != 1:
        raise RuntimeError(
            "Pinned snapshot must contain exactly one inference.yml and one "
            f"inference.json/inference.pdiparams pair; found {len(configs)} config(s), {len(pairs)} pair(s)."
        )
    return pairs[0][0], pairs[0][1], configs[0]


def extract_contract(config_path: Path) -> dict[str, Any]:
    """Read preprocessing and the recognizer tensor dimensions from upstream YAML."""
    try:
        import yaml
    except ImportError as exc:
        raise RuntimeError("PyYAML is required to read the pinned inference.yml contract.") from exc
    config = yaml.safe_load(config_path.read_text(encoding="utf-8"))
    if not isinstance(config, dict):
        raise RuntimeError("inference.yml root must be a mapping.")
    transforms = config.get("PreProcess", {}).get("transform_ops", [])
    if not isinstance(transforms, list):
        raise RuntimeError("inference.yml PreProcess.transform_ops is missing or invalid.")
    resize = next((item.get("RecResizeImg") for item in transforms
                   if isinstance(item, dict) and isinstance(item.get("RecResizeImg"), dict)), None)
    if not isinstance(resize, dict) or not isinstance(resize.get("image_shape"), list):
        raise RuntimeError("Could not extract RecResizeImg.image_shape from inference.yml; refusing to guess dimensions.")
    chw = resize["image_shape"]
    if len(chw) != 3 or any(not isinstance(dim, int) or dim <= 0 for dim in chw):
        raise RuntimeError(f"Unsupported RecResizeImg.image_shape: {chw!r}")
    # PaddleOCR's exported recognizer uses NCHW; the batch is one for the
    # deterministic parity sample. Channel/height/width come directly from YAML.
    shape = [1, *chw]
    decode = config.get("PostProcess", {})
    return {
        "input_shape_nchw_for_single_sample": shape,
        "image_shape_chw": chw,
        "preprocess": [item for item in transforms if isinstance(item, dict)],
        "postprocess": decode,
        "model_name": config.get("Global", {}).get("model_name"),
        "shape_source": "inference.yml: PreProcess.transform_ops.RecResizeImg.image_shape",
    }


def package_version(module: str) -> str | None:
    try:
        imported = __import__(module)
        return str(getattr(imported, "__version__", "unknown"))
    except ImportError:
        return None


def run_export(graph: Path, params: Path, output: Path, opset: int) -> None:
    executable = shutil.which("paddle2onnx")
    if not executable:
        raise RuntimeError("paddle2onnx CLI is missing. Install the documented conversion requirements.")
    subprocess.run([
        executable, "--model_dir", str(graph.parent), "--model_filename", graph.name,
        "--params_filename", params.name, "--save_file", str(output),
        "--opset_version", str(opset), "--enable_onnx_checker", "True",
    ], check=True)


def verify_graph(model_path: Path, paddle_graph: Path, paddle_params: Path,
                 contract: dict[str, Any], compare: bool) -> dict[str, Any]:
    import onnx
    import onnxruntime as ort

    model = onnx.load(str(model_path), load_external_data=True)
    onnx.checker.check_model(model)
    session = ort.InferenceSession(str(model_path), providers=["CPUExecutionProvider"])
    inputs, outputs = session.get_inputs(), session.get_outputs()
    if len(inputs) != 1:
        raise RuntimeError(f"Expected one recognizer input; found {len(inputs)}.")
    shape = contract["input_shape_nchw_for_single_sample"]
    actual_shape = inputs[0].shape
    if len(actual_shape) != len(shape) or any(
        isinstance(dim, int) and dim > 0 and dim != got for dim, got in zip(actual_shape, shape)
    ):
        raise RuntimeError(f"YAML input shape {shape} does not match ONNX input shape {actual_shape}.")
    report: dict[str, Any] = {
        "onnx": {"path": str(model_path), "sha256": sha256(model_path)},
        "input": {"name": inputs[0].name, "shape": actual_shape, "type": inputs[0].type},
        "outputs": [{"name": item.name, "shape": item.shape, "type": item.type} for item in outputs],
        "onnx_checker": "PASS",
        "onnxruntime_cpu_load": "PASS",
        "preprocessing_contract": contract,
    }
    if compare:
        import numpy as np
        import paddle.inference as paddle_infer

        config = paddle_infer.Config(str(paddle_graph), str(paddle_params))
        config.disable_gpu()
        config.switch_use_feed_fetch_ops(False)
        predictor = paddle_infer.create_predictor(config)
        names = predictor.get_input_names()
        if len(names) != 1:
            raise RuntimeError(f"Expected one Paddle input; found {names}.")
        # Synthetic normalized tensor is a graph parity check, not an OCR
        # accuracy benchmark or a substitute for paired real-image evaluation.
        rng = np.random.default_rng(20261228)
        sample = rng.uniform(-1.0, 1.0, size=shape).astype("float32")
        predictor.get_input_handle(names[0]).copy_from_cpu(sample)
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
                "paddle_shape": list(expected.shape),
                "onnx_shape": list(actual.shape),
                "max_absolute_error": float(delta.max(initial=0.0)),
                "mean_absolute_error": float(delta.mean()) if delta.size else 0.0,
            })
        report["paddle_onnx_parity"] = {
            "status": "PASS",
            "input_kind": "deterministic synthetic normalized tensor; not an image benchmark",
            "outputs": comparisons,
        }
    else:
        report["paddle_onnx_parity"] = {"status": "NOT RUN", "reason": "--compare-paddle was not supplied"}
    return report


def render_markdown(report: dict[str, Any]) -> str:
    parity = report["paddle_onnx_parity"]
    lines = [
        "# Bina ONNX conversion report", "",
        f"- Source: `{report['source_repo']}@{report['source_revision']}`",
        f"- ONNX SHA-256: `{report['onnx']['sha256']}`",
        f"- ONNX checker: **{report['onnx_checker']}**",
        f"- ONNX Runtime CPU load: **{report['onnxruntime_cpu_load']}**",
        f"- Paddle/ONNX parity: **{parity['status']}**", "",
        "## Input contract", "",
        f"- Shape: `{report['preprocessing_contract']['input_shape_nchw_for_single_sample']}`",
        "- Extracted from the pinned upstream `inference.yml`; see the JSON report for full preprocessing configuration.", "",
        "## Tool versions", "",
    ]
    for name, version in report["tool_versions"].items():
        lines.append(f"- {name}: `{version or 'not installed'}`")
    lines.extend(["", "## Source files", ""])
    for item in report["source_files"]:
        lines.append(f"- `{item['path']}` — SHA-256 `{item['sha256']}`")
    if parity.get("outputs"):
        lines.extend(["", "## Numeric comparison", "", "| Output | Shape | Max absolute error | Mean absolute error |", "|---:|---|---:|---:|"])
        for item in parity["outputs"]:
            lines.append(f"| {item['output_index']} | `{item['onnx_shape']}` | {item['max_absolute_error']:.8g} | {item['mean_absolute_error']:.8g} |")
    lines.extend(["", "Graph parity on a synthetic tensor does not qualify OCR accuracy, RTL decoding, detector/layout behavior, or mobile runtime compatibility.", ""])
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--work-dir", type=Path, default=Path(".cache/bina-onnx"))
    parser.add_argument("--output", type=Path, default=Path("artifacts/ocr/bina-rizeh.onnx"))
    parser.add_argument("--opset", type=int, default=17)
    parser.add_argument("--compare-paddle", action="store_true")
    args = parser.parse_args()
    try:
        from huggingface_hub import snapshot_download

        snapshot = Path(snapshot_download(
            repo_id=MODEL_REPO, revision=MODEL_REVISION,
            local_dir=str(args.work_dir / "upstream"),
            allow_patterns=["inference/**", "inference.yml", "LICENSE", "THIRD_PARTY_NOTICES.md", "RUNTIME_SHA256SUMS"],
        ))
        graph, params, yaml_path = locate_model(snapshot)
        contract = extract_contract(yaml_path)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        run_export(graph, params, args.output, args.opset)
        report = verify_graph(args.output, graph, params, contract, args.compare_paddle)
        source_files = [graph, params, yaml_path]
        notices: list[Path] = []
        for filename in ("LICENSE", "THIRD_PARTY_NOTICES.md", "RUNTIME_SHA256SUMS"):
            matches = [path for path in snapshot.rglob(filename) if path.is_file()]
            if len(matches) > 1:
                raise RuntimeError(f"Pinned snapshot contains ambiguous {filename} files.")
            if matches:
                notices.append(matches[0])
                shutil.copy2(matches[0], args.output.parent / filename)
        source_files.extend(notices)
        report.update({
            "source_repo": MODEL_REPO,
            "source_revision": MODEL_REVISION,
            "license": "Apache-2.0; preserve upstream and third-party notices",
            "source_files": [{"path": str(path.relative_to(snapshot)), "sha256": sha256(path)} for path in source_files],
            "tool_versions": {
                "python": platform.python_version(),
                "paddlepaddle": package_version("paddle"),
                "paddle2onnx": package_version("paddle2onnx"),
                "onnx": package_version("onnx"),
                "onnxruntime": package_version("onnxruntime"),
                "huggingface_hub": package_version("huggingface_hub"),
                "numpy": package_version("numpy"),
                "pyyaml": package_version("yaml"),
            },
        })
        json_path = args.output.with_suffix(".verification.json")
        markdown_path = args.output.with_suffix(".verification.md")
        json_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        markdown_path.write_text(render_markdown(report), encoding="utf-8")
        print(json.dumps(report, ensure_ascii=False, indent=2))
        print(f"Reports: {json_path} and {markdown_path}")
        return 0
    except Exception as exc:  # command-line error boundary
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
